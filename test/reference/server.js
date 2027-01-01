// A small in-memory implementation of vard/1. It exists to prove that the conformance suite can be
// passed, and, with a fault switched on, that the suite notices. It is not made for production.
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import {
  commandInput,
  entityFields,
  entityRelations,
  invalidatedViews,
  parseValue,
} from "../../src/index.js";
import { compareValues, createEvaluator } from "./conditions.js";

class Problem extends Error {
  constructor(status, code, detail, errors) {
    super(detail ?? code);
    Object.assign(this, { status, code, detail, errors });
  }
}
const invalid = (errors) => new Problem(422, "ValidationError", "The request has invalid values.", errors);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

const SIGNATURES = [
  ["image/jpeg", (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))],
  ["image/png", (b) => b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))],
  ["image/gif", (b) => /^GIF8[79]a/.test(b.subarray(0, 6).toString("latin1"))],
  ["image/webp", (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP"],
  ["application/pdf", (b) => b.subarray(0, 5).toString("latin1") === "%PDF-"],
];

export function createReference({ doc, handlers, faults = [] }) {
  const fault = new Set(faults);
  let state;
  const reset = (seed = {}) => {
    state = { now: seed.now ?? "2026-01-01T00:00:00.000Z", rows: {}, options: {}, files: {}, events: [], replies: {} };
    for (const entity of Object.keys(doc.entities)) {
      state.rows[entity] = new Map();
      for (const given of seed.rows?.[entity] ?? []) {
        const row = {};
        for (const name of Object.keys(entityFields(doc, entity))) {
          const v = given[name] ?? null;
          row[name] = isObject(v) && v.content_base64 !== undefined ? seedFile(v) : v;
        }
        state.rows[entity].set(row.id, row);
      }
    }
    for (const o of seed.options ?? []) state.options[o.id] = { ...o };
  };
  function seedFile({ filename, content_type, content_base64 }) {
    const bytes = Buffer.from(content_base64, "base64");
    const id = randomUUID();
    state.files[id] = { bytes, filename, content_type, attached: true };
    return { id, filename, content_type, size: bytes.length };
  }

  const store = { rows: (entity) => state.rows[entity] };
  const { evaluate, allows, canEverAllow, scopeFor, rowEntry } = createEvaluator(doc, store, fault);
  reset();

  // --- What a caller may read -------------------------------------------------------------------

  const canSeeRow = (caller, entity, row) =>
    allows(doc.entities[entity].visibility.row, scopeFor(caller, { row: rowEntry(entity, row) }));

  function canSeeField(caller, entity, row, field) {
    const v = doc.entities[entity].visibility;
    if (field === "id" || v.open.includes(field)) return true;
    const policy = v.fields?.[field];
    return Boolean(policy) && allows(policy, scopeFor(caller, { row: rowEntry(entity, row) }));
  }

  /** The row as the caller sees it: null when hidden, and hidden fields are null and listed. */
  function readable(caller, entity, row) {
    if (!canSeeRow(caller, entity, row)) return null;
    const out = { ...row };
    const hidden = new Set();
    for (const f of Object.keys(entityFields(doc, entity))) {
      if (canSeeField(caller, entity, row, f)) continue;
      hidden.add(f);
      out[f] = null;
    }
    Object.defineProperty(out, "hidden", { value: hidden });
    return out;
  }

  const showFile = (f) => f && { filename: f.filename, content_type: f.content_type, size: f.size };
  const present = (entity, name, value) =>
    entityFields(doc, entity)[name].type === "file" ? showFile(value) : value;

  function project(caller, entity, row, node, params) {
    const item = {};
    for (const f of node.fields) {
      if (!row.hidden.has(f) || fault.has("null-instead-of-omitted")) item[f] = present(entity, f, row[f]);
      if (fault.has("show-hidden-fields") && row.hidden.has(f)) item[f] = store.rows(entity).get(row.id)[f];
    }
    const relations = entityRelations(doc, entity);
    for (const [name, inc] of Object.entries(node.include ?? {})) {
      const { kind, target, foreign_key: key } = relations[name];
      if (kind !== "many" && row.hidden.has(key)) continue;
      if (kind === "choice") {
        const o = state.options[row[key]];
        item[name] = o ? Object.fromEntries(inc.fields.map((f) => [f, o[f] ?? null])) : null;
        continue;
      }
      const candidates = kind === "one" ? [store.rows(target).get(row[key])] : [...store.rows(target).values()];
      const rows = candidates
        .filter(Boolean)
        .map((r) => readable(caller, target, r))
        .filter((r) => r && (kind === "one" || r[key] === row.id))
        .filter((r) => passes(inc.where, caller, target, r, params));
      if (kind === "one") item[name] = rows[0] ? project(caller, target, rows[0], inc, params) : null;
      else {
        rows.sort(order(target, inc.sort_by ?? []));
        item[name] = rows.slice(0, inc.limit ?? 50).map((r) => project(caller, target, r, inc, params));
      }
    }
    return item;
  }

  function passes(where, caller, entity, row, params) {
    if (!where) return true;
    const raw = fault.has("filter-sees-hidden");
    const seen = raw ? store.rows(entity).get(row.id) : row;
    const scope = scopeFor(caller, { row: rowEntry(entity, seen), param: params });
    return evaluate(where, scope, raw ? undefined : (e, r) => readable(caller, e, r)) === true;
  }

  const order = (entity, sort) => {
    const fields = entityFields(doc, entity);
    return (a, b) => {
      for (const { field, dir } of sort) {
        const x = a[field];
        const y = b[field];
        if (x === null && y === null) continue;
        if (x === null) return 1;
        if (y === null) return -1;
        const c = compareValues(fields[field].type, x, y);
        if (c !== 0) return dir === "desc" ? -c : c;
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    };
  };

  // --- Callers and input ------------------------------------------------------------------------

  function authenticate(req, clients) {
    const header = req.headers["vard-conformance-actor"];
    if (header === undefined) {
      const anonymous = Object.keys(doc.clients).find((c) => doc.clients[c].auth === "none" && clients.includes(c));
      if (!anonymous) throw new Problem(401, "Unauthorized", "Sign in first.");
      return { actor: { id: null, role: null, kind: "anonymous" }, client: anonymous, now: state.now };
    }
    const { id, role, client } = JSON.parse(header);
    const def = doc.clients[client];
    if (!def || !doc.roles.includes(role)) throw new Problem(401, "Unauthorized", "Unknown caller.");
    if (!clients.includes(client)) throw new Problem(403, "ClientNotAllowed", "This client cannot use this.");
    return { actor: { id, role, kind: def.actor_kind }, client, now: state.now };
  }

  function parseFields(fields, given, prefix = "") {
    if (!isObject(given)) throw invalid([{ field: prefix || "body", message: "Must be an object." }]);
    const errors = Object.keys(given)
      .filter((k) => !Object.hasOwn(fields, k))
      .map((k) => ({ field: prefix + k, message: "Is not known." }));
    const values = {};
    for (const [name, def] of Object.entries(fields)) {
      let v = given[name];
      if (v === undefined && def.default !== undefined) v = def.default;
      if (v === undefined && def.optional) continue;
      const r = parseValue(def, v, doc.types);
      if (r.ok) values[name] = r.value;
      else errors.push({ field: prefix + name, message: r.message });
    }
    if (errors.length) throw invalid(errors);
    return values;
  }

  function jsonBody(req, body) {
    const type = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") throw new Problem(415, "UnsupportedMediaType", "Send application/json.");
    return () => {
      try {
        const v = JSON.parse(body.toString("utf8"));
        if (isObject(v)) return v;
      } catch {}
      throw new Problem(400, "BadRequest", "The body must be a JSON object.");
    };
  }

  // --- Views ------------------------------------------------------------------------------------

  function runView(req, body, name) {
    const view = doc.views[name];
    const parse = jsonBody(req, body);
    const caller = authenticate(req, view.clients);
    const { params: given = {}, sort_by: sort = [], limit = view.default_limit ?? 25, cursor, count = false, ...rest } = parse();
    const unknown = Object.keys(rest);
    if (unknown.length) throw invalid(unknown.map((field) => ({ field, message: "Is not known." })));
    const params = { value: parseFields(view.params ?? {}, given, "params."), fields: view.params ?? {} };
    if (!Number.isInteger(limit) || limit < 1 || limit > (view.max_limit ?? 100)) {
      throw invalid([{ field: "limit", message: `Must be from 1 to ${view.max_limit ?? 100}.` }]);
    }
    if (typeof count !== "boolean" || (count && !view.count)) {
      throw invalid([{ field: "count", message: "This view cannot count." }]);
    }
    const sortOk =
      Array.isArray(sort) &&
      sort.every((s) => isObject(s) && (view.sort_by ?? []).includes(s.field) && ["asc", "desc"].includes(s.dir)) &&
      new Set(sort.map((s) => s.field)).size === sort.length;
    if (!sortOk) throw invalid([{ field: "sort_by", message: "Not a sort order this view offers." }]);

    const { row } = doc.entities[view.from].visibility;
    if (!canEverAllow(row, scopeFor(caller)) && !fault.has("empty-instead-of-forbidden")) {
      throw new Problem(403, "Forbidden", "You cannot read this.");
    }
    const compare = order(view.from, sort);
    let rows = [...store.rows(view.from).values()]
      .map((r) => readable(caller, view.from, r))
      .filter((r) => r && passes(view.where, caller, view.from, r, params))
      .sort(compare);
    const total = rows.length;
    if (cursor !== undefined) {
      const after = readCursor(cursor, name, sort);
      rows = rows.filter((r) => compare(r, after) > 0);
    }
    const page = rows.slice(0, limit);
    const more = rows.length > limit;
    const last = page.at(-1);
    const next = more
      ? Buffer.from(JSON.stringify({ name, sort, after: Object.fromEntries(["id", ...sort.map((s) => s.field)].map((f) => [f, last[f]])) })).toString("base64url")
      : null;
    return {
      status: 200,
      json: {
        items: page.map((r) => project(caller, view.from, r, view, params)),
        page_info: { has_more: more, next_cursor: next, ...(count ? { total } : {}) },
      },
    };
  }

  function readCursor(cursor, name, sort) {
    try {
      const c = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (c.name === name && JSON.stringify(c.sort) === JSON.stringify(sort) && typeof c.after.id === "string") return c.after;
    } catch {}
    throw new Problem(422, "InvalidCursor", "The cursor does not belong to this view and sort order.");
  }

  // --- Commands ---------------------------------------------------------------------------------

  async function runCommand(req, body, name) {
    const command = doc.commands[name];
    const parse = jsonBody(req, body);
    const caller = authenticate(req, command.clients);
    const key = req.headers["idempotency-key"];
    if (command.idempotency === "required" && key === undefined) {
      throw new Problem(400, "MissingIdempotencyKey", "Send an Idempotency-Key.");
    }
    if (key !== undefined && !/^[A-Za-z0-9._:-]{1,128}$/.test(key)) {
      throw new Problem(400, "InvalidIdempotencyKey", "The Idempotency-Key has the wrong form.");
    }
    const input = parseFields(commandInput(doc, name), parse());
    const remember = key !== undefined && command.idempotency !== "none" && !fault.has("no-replay");
    const slot = JSON.stringify([caller.client, caller.actor.id, name, key]);
    const hash = createHash("sha256").update(canonicalJson(input)).digest("hex");
    if (remember && state.replies[slot]) {
      if (state.replies[slot].hash !== hash) {
        throw new Problem(422, "IdempotencyKeyReused", "This key was used with other input.");
      }
      return { status: 200, json: state.replies[slot].json, headers: { "Idempotent-Replayed": "true" } };
    }

    const before = structuredClone(state);
    try {
      const target = loadTarget(caller, command, input);
      const scope = scopeFor(caller, { input: { value: input, fields: commandInput(doc, name) } });
      if (target) scope.target = rowEntry(command.target.entity, target);
      const checkVersion = () => {
        if (command.target?.check_version && target.version !== input.expected_version) {
          throw new Problem(409, "VersionConflict", "Someone else changed this first.");
        }
      };
      if (fault.has("version-before-access")) checkVersion();
      if (!allows(command.access, scope)) throw new Problem(403, "Forbidden", "You cannot do this.");
      checkVersion();
      checkOptions(command.input, input);
      checkFiles(caller, name, command.input, input);
      const result = (await handlers[name]?.(handlerContext(caller, name, input, target))) ?? {};
      const data = {};
      for (const [f, def] of Object.entries(command.output)) {
        if (result[f] === undefined && def.optional) continue;
        const r = parseValue(def, result[f], doc.types);
        if (!r.ok) throw new Error(`Output ${f}: ${r.message}`);
        data[f] = r.value;
      }
      const json = { data, invalidates: invalidatedViews(doc, name) };
      if (remember) state.replies[slot] = { hash, json };
      return { status: 200, json };
    } catch (err) {
      if (!fault.has("no-rollback")) state = before;
      throw err;
    }
  }

  function loadTarget(caller, command, input) {
    if (!command.target) return null;
    const { entity, by, field = "id", allow_hidden } = command.target;
    const row = [...store.rows(entity).values()].find((r) => r[field] === input[by]);
    if (!row) throw new Problem(404, "NotFound", "There is no such row.");
    if (!allow_hidden && !canSeeRow(caller, entity, row)) {
      if (fault.has("reveal-hidden-target")) throw new Problem(403, "Forbidden", "You cannot see this.");
      throw new Problem(404, "NotFound", "There is no such row.");
    }
    return { ...row };
  }

  function checkOptions(fields, input) {
    for (const [f, def] of Object.entries(fields)) {
      if (!def.choice_set || input[f] === undefined || input[f] === null) continue;
      for (const id of [input[f]].flat()) {
        const o = state.options[id];
        if (o?.set !== def.choice_set) throw new Problem(422, "InvalidOption", `${f} is not a valid choice.`);
        if (!o.active) throw new Problem(422, "OptionArchived", `${f} can no longer be chosen.`);
      }
    }
  }

  function checkFiles(caller, command, fields, input) {
    for (const [f, def] of Object.entries(fields)) {
      if (def.type !== "file" || input[f] === undefined || input[f] === null) continue;
      const file = state.files[input[f]];
      const mine = file && (file.owner === caller.actor.id || fault.has("steal-files"));
      if (!mine || file.attached || file.command !== command || file.input !== f) {
        throw new Problem(422, "InvalidFile", `${f} is not a file you have uploaded for this.`);
      }
    }
  }

  function handlerContext(caller, name, input, target) {
    const command = doc.commands[name];
    const tx = {};
    for (const entity of Object.keys(doc.entities)) {
      const write = command.writes[entity] ?? {};
      const canRead = command.writes[entity] || command.reads.includes(entity) || command.target?.entity === entity;
      const mayWrite = (part, fields) => {
        const allowed = write[part];
        if (fault.has("ignore-writes")) return;
        if (!allowed) throw new Error(`${name} cannot ${part} ${entity}.`);
        const extra = fields.filter((f) => !allowed.includes(f));
        if (extra.length) throw new Error(`${name} cannot ${part} ${entity}.${extra.join(", ")}.`);
      };
      tx[entity] = {
        find(match) {
          if (!canRead) throw new Error(`${name} cannot read ${entity}.`);
          return [...store.rows(entity).values()].filter(match).map((r) => ({ ...r }));
        },
        create(values) {
          mayWrite("create", Object.keys(values));
          const row = { id: randomUUID(), created_at: state.now, updated_at: state.now, version: 1 };
          for (const [f, def] of Object.entries(entityFields(doc, entity))) {
            if (f in row) continue;
            if (f === "created_by_id") row[f] = caller.actor.id;
            else row[f] = storable(f, def, values[f] === undefined ? (def.default ?? null) : values[f]);
          }
          save(entity, row);
          return row.id;
        },
        update(id, patch) {
          mayWrite("update", Object.keys(patch));
          const row = { ...store.rows(entity).get(id) };
          const fields = entityFields(doc, entity);
          for (const [f, v] of Object.entries(patch)) row[f] = storable(f, fields[f], v);
          row.updated_at = state.now;
          row.version += 1;
          save(entity, row);
          return row.version;
        },
        delete(id) {
          if (!write.delete) throw new Error(`${name} cannot delete ${entity}.`);
          remove(entity, id);
        },
      };
    }
    return {
      actor: caller.actor,
      input,
      target,
      tx,
      now: state.now,
      emit(event, payload) {
        if (!command.emits.includes(event)) throw new Error(`${name} cannot emit ${event}.`);
        let checked;
        try {
          checked = parseFields(doc.events[event].payload, payload);
        } catch (err) {
          if (fault.has("payload-error-is-the-callers")) throw err;
          // The handler wrote the payload, so a wrong one is a mistake in the service: 500, not 422.
          throw new Error(`${name} emits ${event} with a wrong payload.`);
        }
        state.events.push({ name: event, payload: checked });
      },
      fail(code) {
        const status = command.errors[code];
        if (status === undefined) throw new Error(`${name} has no error ${code}.`);
        throw new Problem(status, code, "The command stopped.");
      },
    };
  }

  /** The limits on a field hold for everything that is stored, not only for input. */
  function storable(name, def, value) {
    if (def.type === "file" && value !== null) {
      const f = state.files[value];
      const ok = f && acceptable(def.file, f.content_type) && f.bytes.length <= def.file.max_bytes;
      if (!ok) throw new Problem(422, "ConstraintViolation", `${name} does not accept this file.`);
      f.attached = true;
      return { id: value, filename: f.filename, content_type: f.content_type, size: f.bytes.length };
    }
    if (fault.has("limits-only-on-input")) return value;
    const r = parseValue(def, value, doc.types);
    if (!r.ok) throw new Problem(422, "ConstraintViolation", `${name}: ${r.message}`);
    return r.value;
  }

  function save(entity, row) {
    const def = doc.entities[entity];
    const others = [...store.rows(entity).values()].filter((r) => r.id !== row.id);
    const unique = [
      ...Object.keys(def.fields).filter((f) => def.fields[f].unique).map((f) => [f]),
      ...(def.indexes ?? []).filter((i) => i.unique).map((i) => i.fields),
    ];
    for (const fields of unique) {
      if (fields.every((f) => row[f] !== null) && others.some((o) => fields.every((f) => o[f] === row[f]))) {
        throw new Problem(409, "UniqueConflict", `${fields.join(", ")} is already in use.`);
      }
    }
    for (const [f, d] of Object.entries(entityFields(doc, entity))) {
      if (row[f] === null) continue;
      if ((d.references && !store.rows(d.references).has(row[f])) || (d.choice_set && !state.options[row[f]])) {
        throw new Problem(422, "ReferenceViolation", `${f} refers to something that does not exist.`);
      }
    }
    for (const [i, c] of Object.entries(def.invariants ?? {})) {
      if (evaluate(c, { row: rowEntry(entity, row) }) === false) {
        throw new Problem(422, "InvariantViolation", `The rule ${i} does not hold.`);
      }
    }
    store.rows(entity).set(row.id, row);
  }

  function remove(entity, id) {
    store.rows(entity).delete(id);
    for (const other of Object.keys(doc.entities)) {
      const references = Object.entries(entityFields(doc, other)).filter(([, d]) => d.references === entity);
      for (const { id: otherId } of [...store.rows(other).values()]) {
        // An earlier cascade may have deleted or changed the row, so it is read again.
        const r = store.rows(other).get(otherId);
        const hits = r ? references.filter(([f]) => r[f] === id) : [];
        if (hits.length === 0) continue;
        const rule = (name) => hits.some(([, d]) => (d.on_delete ?? "restrict") === name);
        if (rule("restrict")) throw new Problem(422, "ReferenceViolation", `${other} still refers to this.`);
        if (rule("cascade")) remove(other, r.id);
        else {
          // set_null is one change of the row, so it gets a new version and updated_at.
          const cleared = Object.fromEntries(hits.map(([f]) => [f, null]));
          const change = fault.has("set-null-keeps-version") ? {} : { updated_at: state.now, version: r.version + 1 };
          save(other, { ...r, ...cleared, ...change });
        }
      }
    }
  }

  // --- Files ------------------------------------------------------------------------------------

  const acceptable = (rule, type) => rule.accept.includes("*/*") || rule.accept.includes(type);

  function upload(req, bytes, commandName, inputName) {
    const command = doc.commands[commandName];
    const def = command.input[inputName];
    const caller = authenticate(req, command.clients);
    if (caller.actor.kind === "anonymous") throw new Problem(401, "Unauthorized", "Sign in first.");
    if (!canEverAllow(command.access, scopeFor(caller))) throw new Problem(403, "Forbidden", "You cannot do this.");
    if (bytes.length > def.file.max_bytes) throw new Problem(413, "FileTooLarge", `At most ${def.file.max_bytes} bytes.`);
    const declared = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    const detected = SIGNATURES.find(([, test]) => test(bytes))?.[0];
    const checked = SIGNATURES.some(([t]) => t === declared) || detected;
    const honest = !checked || detected === declared || fault.has("trust-content-type");
    if (bytes.length === 0 || !honest || !acceptable(def.file, declared)) {
      throw new Problem(422, "InvalidFile", `Accepts ${def.file.accept.join(", ")}.`);
    }
    let filename;
    try {
      filename = decodeURIComponent(req.headers["vard-filename"] ?? "");
    } catch {
      filename = "";
    }
    if (!filename || filename.length > 255 || /[/\\\p{Cc}]/u.test(filename)) {
      throw invalid([{ field: "Vard-Filename", message: "Must be a file name." }]);
    }
    const id = randomUUID();
    state.files[id] = { bytes, filename, content_type: declared, owner: caller.actor.id, command: commandName, input: inputName, attached: false };
    return { status: 201, json: { file: id, filename, content_type: declared, size: bytes.length } };
  }

  function download(req, entity, id, field) {
    const clients = Object.values(doc.views)
      .filter((v) => showsField(v, v.from, entity, field))
      .flatMap((v) => v.clients);
    const caller = authenticate(req, clients);
    const row = store.rows(entity).get(id);
    const visible = row && canSeeRow(caller, entity, row) && (fault.has("download-ignores-field-policy") || canSeeField(caller, entity, row, field));
    if (!visible || !row[field]) throw new Problem(404, "NotFound", "There is no such file.");
    const file = state.files[row[field].id];
    return {
      status: 200,
      bytes: file.bytes,
      headers: {
        "Content-Type": file.content_type,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    };
  }

  const showsField = (node, from, entity, field) =>
    (from === entity && node.fields.includes(field)) ||
    Object.entries(node.include ?? {}).some(([name, inc]) => {
      const { target } = entityRelations(doc, from)[name];
      return target !== undefined && showsField(inc, target, entity, field);
    });

  // --- Options ----------------------------------------------------------------------------------

  function options(req, body, setName, action) {
    const set = doc.choice_sets[setName];
    const parse = jsonBody(req, body);
    const caller = authenticate(req, set.clients);
    const manages = set.managed_by_roles.includes(caller.actor.role);
    const show = ({ id, key, label, color = null, sort_order = 0, active }) => ({ id, key, label, color, sort_order, active });
    if (action === undefined) {
      const { include_archived } = parseFields({ include_archived: { type: "bool", default: false } }, parse());
      if (include_archived && !manages) throw new Problem(403, "Forbidden", "You cannot see archived options.");
      const items = Object.values(state.options)
        .filter((o) => o.set === setName && (o.active || include_archived))
        .map(show)
        .sort((a, b) => a.sort_order - b.sort_order || compareValues("string", a.key, b.key));
      return { status: 200, json: { items } };
    }
    if (!manages) throw new Problem(403, "Forbidden", "You cannot change these options.");
    const label = { type: "string", constraints: { min_len: 1, max_len: 200 } };
    const color = { type: "string", nullable: true, optional: true };
    const sort_order = { type: "int", optional: true };
    if (action === "create") {
      const key = { type: "string", constraints: { pattern: "[a-z][a-z0-9_]*", max_len: 60 } };
      const v = parseFields({ key, label, color, sort_order }, parse());
      if (Object.values(state.options).some((o) => o.set === setName && o.key === v.key)) {
        throw new Problem(409, "UniqueConflict", "The key is already in use.");
      }
      const id = randomUUID();
      state.options[id] = { id, set: setName, active: true, ...v };
      return { status: 200, json: { data: show(state.options[id]) } };
    }
    const fields = { id: { type: "uuid" }, label: { ...label, optional: true }, color, sort_order, active: { type: "bool", optional: true } };
    const v = parseFields(fields, parse());
    if (state.options[v.id]?.set !== setName) throw new Problem(404, "NotFound", "There is no such option.");
    Object.assign(state.options[v.id], v);
    return { status: 200, json: { data: show(state.options[v.id]) } };
  }

  // --- HTTP -------------------------------------------------------------------------------------

  function conformance(action, body) {
    if (action === "reset") {
      reset(JSON.parse(body.toString("utf8")));
      return { status: 204 };
    }
    const rows = {};
    for (const [entity, map] of Object.entries(state.rows)) {
      rows[entity] = [...map.values()].map((r) =>
        Object.fromEntries(Object.entries(r).map(([f, v]) => [f, present(entity, f, v)])),
      );
    }
    return { status: 200, json: { rows, events: state.events } };
  }

  function route(req, body) {
    const [area, ...rest] = req.url.split("?")[0].split("/").slice(1).map(decodeURIComponent);
    const post = (run) => {
      if (req.method !== "POST") throw new Problem(405, "MethodNotAllowed", "Use POST.");
      return run();
    };
    const one = rest.length === 1;
    if (area === "_conformance" && one) return conformance(rest[0], body);
    if (area === "views" && one && Object.hasOwn(doc.views, rest[0])) return post(() => runView(req, body, rest[0]));
    if (area === "commands" && one && Object.hasOwn(doc.commands, rest[0])) {
      return post(() => runCommand(req, body, rest[0]));
    }
    if (area === "options" && Object.hasOwn(doc.choice_sets ?? {}, rest[0] ?? "")) {
      if (one || (rest.length === 2 && ["create", "update"].includes(rest[1]))) return post(() => options(req, body, ...rest));
    }
    if (area === "files" && rest.length === 2 && doc.commands[rest[0]]?.input[rest[1]]?.type === "file") {
      return post(() => upload(req, body, ...rest));
    }
    if (area === "files" && rest.length === 3 && doc.entities[rest[0]]?.fields[rest[2]]?.type === "file") {
      if (req.method !== "GET") throw new Problem(405, "MethodNotAllowed", "Use GET.");
      return download(req, ...rest);
    }
    throw new Problem(404, "UnknownOperation", "There is nothing at this address.");
  }

  let queue = Promise.resolve();
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    queue = queue.then(async () => {
      let reply;
      try {
        reply = await route(req, Buffer.concat(chunks));
      } catch (err) {
        const p = err instanceof Problem ? err : new Problem(500, "InternalError", "Something went wrong.");
        reply = {
          status: p.status,
          json: { type: "about:blank", title: p.code, status: p.status, code: p.code, detail: p.detail, errors: p.errors },
          headers: { "Content-Type": "application/problem+json" },
        };
      }
      const headers = { ...(reply.json ? { "Content-Type": "application/json", "Cache-Control": "no-store" } : {}), ...reply.headers };
      res.writeHead(reply.status, headers).end(reply.bytes ?? (reply.json ? JSON.stringify(reply.json) : undefined));
    });
  });
  return server;
}

function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (!isObject(v)) return JSON.stringify(v);
  return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
}
