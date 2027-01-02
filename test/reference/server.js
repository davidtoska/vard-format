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
  totalFields,
} from "../../src/index.js";
import { compareValues, createEvaluator } from "./conditions.js";

class Problem extends Error {
  constructor(status, code, detail, errors) {
    super(detail ?? code);
    Object.assign(this, { status, code, detail, errors });
  }
}
const invalid = (errors) => new Problem(422, "ValidationError", "The request has invalid values.", errors);
/** An error about one field of the request. `rule` is from the table in spec/4-http.md. */
const wrong = (field, rule, message, more) => ({ field, message, rule, ...more });
const unknownKey = (field) => wrong(field, "unknown", "Is not known.");
const byCodePoint = (a, b) => compareValues("string", a, b);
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
  /** A value that was given under this name. Every object has a `constructor`, and that is a valid name. */
  const own = (o, name) => (fault.has("names-from-the-prototype") || Object.hasOwn(o ?? {}, name) ? o?.[name] : undefined);
  let state;
  const reset = (seed = {}) => {
    state = { now: seed.now ?? "2026-01-01T00:00:00.000Z", rows: {}, options: {}, files: {}, events: [], replies: {} };
    for (const entity of Object.keys(doc.entities)) {
      state.rows[entity] = new Map();
      for (const given of seed.rows?.[entity] ?? []) {
        const row = {};
        for (const [name, { type }] of Object.entries(entityFields(doc, entity))) {
          const v = own(given, name) ?? null;
          row[name] = type === "file" && v !== null ? seedFile(v) : v;
        }
        state.rows[entity].set(row.id, row);
      }
    }
    for (const o of seed.options ?? []) state.options[o.id] = { ...o };
    addStartOptions();
  };
  /** The options each set starts with, where the key is missing. One that is there is never changed. */
  function addStartOptions() {
    if (fault.has("no-start-options")) return;
    for (const [set, { options: given = [] }] of Object.entries(doc.choice_sets ?? {})) {
      for (const [i, { key, label, color = null }] of given.entries()) {
        const old = Object.values(state.options).find((o) => o.set === set && o.key === key);
        if (old && !fault.has("start-options-overwrite")) continue;
        const id = old?.id ?? randomUUID();
        state.options[id] = { id, set, key, label, color, sort_order: i, active: true };
      }
    }
  }
  function seedFile({ filename, content_type, content_base64 }) {
    const bytes = Buffer.from(content_base64, "base64");
    const id = randomUUID();
    state.files[id] = { bytes, filename, content_type, attached: true };
    return { id, filename, content_type, size: bytes.length };
  }

  const store = { rows: (entity) => state.rows[entity] };
  const { evaluate, allows, canEverAllow, outcomes, scopeFor, rowEntry, today } = createEvaluator(doc, store, fault);
  reset();

  // --- What a caller may read -------------------------------------------------------------------

  const canSeeRow = (caller, entity, row) =>
    allows(doc.entities[entity].visibility.row, scopeFor(caller, { row: rowEntry(entity, row) }));

  function canSeeField(caller, entity, row, field) {
    const v = doc.entities[entity].visibility;
    if (field === "id" || v.open.includes(field)) return true;
    const policy = own(v.fields, field);
    return Boolean(policy) && allows(policy, scopeFor(caller, { row: rowEntry(entity, row) }));
  }

  /**
   * The names that the caller cannot read, for each row that is made for a caller. They are kept beside
   * the row and not on it, where every name can be that of a field or a total.
   */
  const unread = new WeakMap();
  const withUnread = (row, names) => {
    unread.set(row, names);
    return row;
  };
  const isHidden = (row, name) => unread.get(row).has(name);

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
    return withUnread(out, hidden);
  }

  const showFile = (f) => f && { filename: f.filename, content_type: f.content_type, size: f.size };
  const present = (entity, name, value) =>
    entityFields(doc, entity)[name].type === "file" ? showFile(value) : value;

  function project(caller, entity, row, node, params) {
    const item = {};
    for (const f of node.fields) {
      if (!isHidden(row, f) || fault.has("null-instead-of-omitted")) item[f] = present(entity, f, row[f]);
      if (fault.has("show-hidden-fields") && isHidden(row, f)) item[f] = store.rows(entity).get(row.id)[f];
    }
    for (const name of Object.keys(node.totals ?? {})) if (!isHidden(row, name)) item[name] = row[name];
    const relations = entityRelations(doc, entity);
    for (const [name, inc] of Object.entries(node.include ?? {})) {
      const { kind, target, foreign_key: key } = relations[name];
      if (kind !== "many" && isHidden(row, key)) continue;
      if (kind === "choice") {
        if (node.totals && fault.has("groups-lose-their-option")) continue;
        const o = state.options[row[key]];
        item[name] = o ? Object.fromEntries(inc.fields.map((f) => [f, o[f] ?? null])) : null;
        continue;
      }
      const candidates = kind === "one" ? [store.rows(target).get(row[key])] : [...store.rows(target).values()];
      const rows = candidates
        .filter(Boolean)
        .map((r) => (countsAll(inc) || (node.totals && fault.has("groups-show-hidden-rows")) ? asStored(r) : readable(caller, target, r)))
        .filter((r) => r && (kind === "one" || reference(inc, target, r, key) === row.id))
        .filter((r) => (inc.totals && fault.has("include-counts-before-where")) || passes(inc.where, caller, target, r, params));
      if (kind === "one") item[name] = rows[0] ? project(caller, target, rows[0], inc, params) : null;
      else if (inc.totals && inc.fields.length === 0) {
        item[name] = project(caller, target, groups(caller, target, rows, inc)[0], inc, params);
      } else {
        if (inc.totals) rows.splice(0, rows.length, ...groups(caller, target, rows, inc));
        const by = (inc.sort_by ?? []).filter((s) => !fault.has("include-sorts-by-fields-only") || !own(inc.totals, s.field));
        rows.sort(order(target, by, inc));
        item[name] = rows.slice(0, inc.limit ?? 50).map((r) => project(caller, target, r, inc, params));
      }
    }
    return item;
  }

  // Three faults: counting rows the caller cannot see, and counting or listing rows whose reference they cannot read.
  const countsAll = (node) => node.totals !== undefined && fault.has("count-before-visibility");
  const asStored = (row) => withUnread({ ...row }, new Set());
  const reference = (node, entity, row, key) =>
    fault.has(node.totals ? "count-hidden-reference" : "list-hidden-reference") ? store.rows(entity).get(row.id)[key] : row[key];

  /** One row for each combination of values in `fields`, with the totals of the rows behind it. */
  function groups(caller, entity, rows, node) {
    const { row: rowPolicy, fields: policies } = doc.entities[entity].visibility;
    const never = (policy) => Boolean(policy) && !canEverAllow(policy, scopeFor(caller));
    // A field without a policy is open. Two faults: zero for who can never read it, and nothing for who can never see a row.
    const neverReads = (field) =>
      (never(own(policies, field)) && !fault.has("sum-of-nothing-for-everyone")) || (fault.has("sum-of-rows-never-seen") && never(rowPolicy));
    const found = new Map(node.fields.length === 0 && !fault.has("no-rows-no-totals") ? [["[]", []]] : []);
    for (const r of rows) {
      const key = JSON.stringify(node.fields.map((f) => r[f]));
      if (!found.has(key)) found.set(key, []);
      found.get(key).push(r);
    }
    if (fault.has("skip-null-groups")) for (const key of found.keys()) if (key.includes("null")) found.delete(key);
    const types = totalFields(doc, entity, node);
    return [...found].map(([key, members]) => {
      const values = JSON.parse(key);
      const row = Object.fromEntries(node.fields.map((f, i) => [f, values[i]]));
      const hidden = new Set();
      for (const [name, { op, field }] of Object.entries(node.totals)) {
        if (op === "count") row[name] = members.length;
        else if (neverReads(field) || (members.some((r) => isHidden(r, field)) && !fault.has("partial-sum"))) {
          // A sum of some of the values would look like the whole sum, and zero like the value.
          row[name] = null;
          hidden.add(name);
        } else row[name] = sum(types[name], members.map((r) => r[field]).filter((v) => v !== null));
      }
      return withUnread(row, hidden);
    });
  }

  function sum({ type, scale = 0 }, values) {
    if (fault.has("sum-through-float")) {
      const n = values.reduce((a, b) => a + Number(b), 0);
      return type === "int" ? n : n.toFixed(scale);
    }
    const units = values.reduce((n, v) => n + BigInt(String(v).replace(".", "")), 0n);
    if (type === "int") {
      if (!Number.isSafeInteger(Number(units))) throw new Error("The sum is not an int.");
      return Number(units);
    }
    const digits = String(units < 0n ? -units : units).padStart(scale + 1, "0");
    return `${units < 0n ? "-" : ""}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  }

  function passes(where, caller, entity, row, params) {
    if (!where) return true;
    const raw = fault.has("filter-sees-hidden");
    const seen = raw ? store.rows(entity).get(row.id) : row;
    const scope = scopeFor(caller, { row: rowEntry(entity, seen), param: params });
    return evaluate(where, scope, raw ? undefined : (e, r) => readable(caller, e, r)) === true;
  }

  /** Rows end with their id, and groups with their fields, so that the order is always complete. */
  const order = (entity, sort, node) => {
    const fields = { ...entityFields(doc, entity), ...totalFields(doc, entity, node) };
    const types = fault.has("enum-sorts-as-text") ? {} : doc.types;
    const loose = node.totals !== undefined && fault.has("groups-tie-without-case");
    const last = (node.totals ? node.fields : ["id"]).map((field) => ({ field, dir: "asc" }));
    return (a, b) => {
      for (const { field, dir } of [...sort, ...last]) {
        const x = a[field];
        const y = b[field];
        if (x === null && y === null) continue;
        if (x === null) return 1;
        if (y === null) return -1;
        const text = loose && typeof x === "string" && fields[field].type === "string";
        const c = text ? byCodePoint(x.toLowerCase(), y.toLowerCase()) : compareValues(fields[field].type, x, y, types);
        if (c !== 0) return dir === "desc" ? -c : c;
      }
      return 0;
    };
  };

  // --- Callers and input ------------------------------------------------------------------------

  /** `clients` are those the operation lists. Without it, every client may ask. */
  function authenticate(req, clients = Object.keys(doc.clients)) {
    const header = req.headers["vard-conformance-actor"];
    if (header === undefined) {
      const anonymous = Object.keys(doc.clients).find((c) => doc.clients[c].auth === "none" && clients.includes(c));
      if (!anonymous && !fault.has("caller-never-asks-to-sign-in")) throw new Problem(401, "Unauthorized", "Sign in first.");
      return { actor: { id: null, role: null, kind: "anonymous" }, client: anonymous, now: state.now };
    }
    const { id, role, client } = JSON.parse(header);
    const def = own(doc.clients, client);
    const area = req.url.split("/")[1];
    const stored = store.rows("User").has(id) || fault.has("accept-unknown-user") || fault.has(`accept-unknown-user-at-${area}`);
    // Who signs in is not anonymous, so no credentials can name such a client.
    const signsIn = def?.auth !== "none" || fault.has("accept-credentials-for-an-anonymous-client");
    if (!def || !signsIn || !doc.roles.includes(role) || !stored) throw new Problem(401, "Unauthorized", "Unknown caller.");
    if (!clients.includes(client)) throw new Problem(403, "ClientNotAllowed", "This client cannot use this.");
    return { actor: { id, role, kind: def.actor_kind }, client, now: state.now };
  }

  const isVariable = (def) => isObject(def.default);

  /** The value of a default: as it is written, or the day or the time of the request. */
  function defaultOf(def) {
    if (fault.has("params-have-no-variable-default") && isVariable(def)) return def.type === "date" ? "2000-01-01" : "2000-01-01T00:00:00.000Z";
    if (!isVariable(def)) return def.default;
    return def.default.var === "request.now" ? state.now : today(state.now, def.default.days);
  }

  function parseFields(fields, given, prefix = "") {
    if (!isObject(given)) throw invalid([wrong(prefix.slice(0, -1) || "body", "type", "Must be an object.")]);
    const errors = Object.keys(given)
      .filter((k) => !Object.hasOwn(fields, k))
      .map((k) => unknownKey(prefix + k));
    // Without a prototype, also for the handler: an input that was left out is then not there.
    const values = Object.create(null);
    for (const [name, def] of Object.entries(fields)) {
      let v = own(given, name);
      if (v === undefined) v = defaultOf(def);
      if (v === undefined && def.optional) continue;
      const r = parseValue(def, v, doc.types);
      if (r.ok) values[name] = r.value;
      else errors.push(broken(prefix + name, r));
    }
    if (errors.length) throw invalid(errors);
    for (const [name, { references }] of Object.entries(fields)) {
      if (!fault.has("input-references-are-looked-up") || !references || values[name] === undefined) continue;
      if (!store.rows(references).has(values[name])) throw new Problem(422, "ReferenceViolation", "There is no such row.");
    }
    return values;
  }

  /** What `parseValue` found wrong, as an entry of `errors`. */
  const broken = (field, { message, rule, limit, item }) => {
    if (fault.has("no-rules")) return { field, message };
    return wrong(field, rule, message, { ...(limit === undefined ? {} : { limit }), ...(item === undefined ? {} : { item }) });
  };

  function jsonBody(req, body) {
    const type = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") throw new Problem(415, "UnsupportedMediaType", "Send application/json.");
    return () => {
      try {
        const text = new TextDecoder("utf-8", { fatal: !fault.has("accept-bad-utf8"), ignoreBOM: true }).decode(body);
        if (fault.has("same-key-twice-is-bad") && text.split('"limit":').length > 2) throw new Error("Twice.");
        const v = JSON.parse(text);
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
    if (unknown.length) throw invalid(unknown.map(unknownKey));
    const params = { value: parseFields(view.params ?? {}, given, "params."), fields: view.params ?? {} };
    const size = parseValue({ type: "int", constraints: { min: 1, max: view.max_limit ?? 100 } }, limit);
    if (!size.ok) throw invalid([broken("limit", size)]);
    if (typeof count !== "boolean") throw invalid([wrong("count", "type", "Must be true or false.")]);
    if (count && !view.count) throw invalid([wrong("count", "value", "This view cannot count.")]);
    if (Array.isArray(sort) && sort.some((s) => isObject(s) && s.field !== undefined && s.dir === undefined)) {
      if (!fault.has("dir-is-optional")) throw invalid([wrong("sort_by", "required", "dir is missing. Use asc or desc.")]);
      for (const s of sort) s.dir ??= "asc";
    }
    const sortOk =
      Array.isArray(sort) &&
      sort.every((s) => isObject(s) && (view.sort_by ?? []).includes(s.field) && ["asc", "desc"].includes(s.dir)) &&
      new Set(sort.map((s) => s.field)).size === sort.length;
    if (!sortOk) throw invalid([wrong("sort_by", "value", "Not a sort order this view offers.")]);

    const { row } = doc.entities[view.from].visibility;
    const never = !canEverAllow(row, scopeFor(caller));
    if (never && !fault.has("empty-instead-of-forbidden")) {
      throw new Problem(403, "Forbidden", "You cannot read this.");
    }
    const compare = order(view.from, sort, view);
    let rows = [...store.rows(view.from).values()]
      .map((r) => (countsAll(view) ? asStored(r) : readable(caller, view.from, r)))
      .filter((r) => r && passes(view.where, caller, view.from, r, params));
    const listed = rows.length;
    if (view.totals) rows = groups(caller, view.from, rows, view);
    rows.sort(compare);
    const total = fault.has("count-rows-not-groups") ? listed : rows.length;
    const last = view.totals ? view.fields : ["id"];
    if (cursor !== undefined) {
      const after = readCursor(cursor, name, sort, last);
      rows = rows.filter((r) => compare(r, after) > 0 && !losesNull(r, after, [...sort.map((s) => s.field), ...last]));
    }
    const page = rows.slice(0, limit);
    const more = rows.length > limit;
    const end = page.at(-1);
    const next = more
      ? Buffer.from(JSON.stringify({ name, sort, after: Object.fromEntries([...last, ...sort.map((s) => s.field)].map((f) => [f, end[f]])) })).toString("base64url")
      : null;
    return {
      status: 200,
      json: {
        items: page.map((r) => project(caller, view.from, r, view, params)),
        page_info: { has_more: more, next_cursor: next, ...(count ? { total } : {}) },
      },
    };
  }

  // Two faults: as in SQL, comparing with null is unknown, and the row is then not on the next page.
  function losesNull(row, after, fields) {
    const field = fields.find((f) => row[f] !== after[f]);
    return (
      (fault.has("cursor-loses-rows-after-null") && fields.some((f) => after[f] === null)) ||
      (fault.has("cursor-never-reaches-null") && row[field] === null)
    );
  }

  function readCursor(cursor, name, sort, last) {
    try {
      const c = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (c.name === name && JSON.stringify(c.sort) === JSON.stringify(sort) && last.every((f) => own(c.after, f) !== undefined)) return c.after;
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
    const given = parse();
    const fields = commandInput(doc, name);
    const input = parseFields(fields, given);
    const sent = new Set(Object.keys(given));
    const remember = key !== undefined && command.idempotency !== "none" && !fault.has("no-replay");
    const slot = JSON.stringify([caller.client, caller.actor.id, name, key]);
    // A default that is the day or the time counts as left out. A retry after midnight is still the same.
    const same = Object.entries(input).filter(
      ([f]) => (sent.has(f) && !fault.has("hash-without-variable-defaults")) || !isVariable(fields[f]) || fault.has("hash-after-defaults"),
    );
    const hash = createHash("sha256").update(canonicalJson(Object.fromEntries(same))).digest("hex");
    const known = () => {
      const target = loadTarget(caller, command, input);
      const scope = scopeFor(caller, { input: { value: input, fields } });
      if (target) scope.target = rowEntry(command.target.entity, target);
      return { target, scope };
    };
    const checkAccess = (scope) => {
      if (!allows(command.access, scope)) throw new Problem(403, "Forbidden", "You cannot do this.");
    };
    if (fault.has("access-before-replay")) checkAccess(known().scope);
    if (fault.has("when-before-replay")) checkErrors(command, known().scope);
    if (remember && state.replies[slot]) {
      if (state.replies[slot].hash !== hash) {
        throw new Problem(422, "IdempotencyKeyReused", "This key was used with other input.");
      }
      const { failed, json } = state.replies[slot];
      if (failed) throw failed;
      return { status: 200, json, headers: { "Idempotent-Replayed": "true" } };
    }

    const before = structuredClone(state);
    try {
      const { target, scope } = known();
      const checkVersion = () => {
        if (command.target?.check_version && target.version !== input.expected_version) {
          throw new Problem(409, "VersionConflict", "Someone else changed this first.");
        }
      };
      if (fault.has("version-before-access")) checkVersion();
      if (fault.has("when-before-access")) checkErrors(command, scope);
      checkAccess(scope);
      if (fault.has("when-before-version")) checkErrors(command, scope);
      checkVersion();
      if (!fault.has("when-after-options") && !fault.has("when-after-handler")) checkErrors(command, scope);
      checkOptions(command.input, input);
      if (fault.has("when-after-options")) checkErrors(command, scope);
      checkFiles(caller, name, command.input, input);
      const result = (await own(handlers, name)?.(handlerContext(caller, name, input, sent, target))) ?? {};
      if (fault.has("when-after-handler")) checkErrors(command, scope);
      const data = {};
      for (const [f, def] of Object.entries(command.output)) {
        const v = own(result, f);
        if (v === undefined && def.optional) continue;
        const r = parseValue(def, v, doc.types);
        if (!r.ok) throw new Error(`Output ${f}: ${r.message}`);
        data[f] = r.value;
      }
      const json = { data, invalidates: invalidatedViews(doc, name).filter((v) => !fault.has("totals-are-not-invalidated") || !doc.views[v].totals) };
      if (remember) state.replies[slot] = { hash, json };
      return { status: 200, json };
    } catch (err) {
      if (!fault.has("no-rollback") && !fault.has("when-after-handler")) state = before;
      if (fault.has("remember-outside-errors") && remember && err.status > 500) state.replies[slot] = { hash, failed: err };
      throw err;
    }
  }

  /** Step 8: the errors that say when they apply. Unknown stops too. */
  function checkErrors(command, scope) {
    const stops = (v) => fault.has("when-always-stops") || v === true || (v === null && !fault.has("unknown-when-passes"));
    const found = Object.entries(command.errors)
      .filter(([, e]) => isObject(e))
      .map(([code, e]) => ({ code, outcome: seesAll(e.when, scope) }))
      .filter(({ outcome }) => stops(outcome));
    if (!fault.has("when-in-written-order")) found.sort((a, b) => byCodePoint(a.code, b.code));
    // A fault: one that is known to be true goes before one that is unknown.
    if (fault.has("when-true-before-unknown")) found.sort((a, b) => Number(b.outcome === true) - Number(a.outcome === true));
    const codes = found.map(({ code }) => code);
    if (fault.has("when-ignored") || codes.length === 0) return;
    const { status, when } = command.errors[codes[0]];
    const compared = JSON.stringify(when);
    const tells = fault.has("when-tells-the-condition") || (fault.has("when-tells-what-exists") && when.op === "exists");
    const inputs = Object.keys(scope.input.value).filter((f) => compared.includes(`"input.${f}"`));
    throw new Problem(
      status,
      codes[0],
      tells ? compared : "This cannot be done now.",
      fault.has("when-names-the-inputs") && inputs.length > 0 ? inputs.map((f) => wrong(f, "value", "Is not possible now.")) : undefined,
    );
  }
  // A fault: an exists that only sees the rows the caller can read.
  const seesAll = (when, scope) => evaluate(when, scope, fault.has("when-sees-visible-rows") ? visibleTo(scope) : undefined);
  const visibleTo = (scope) => (e, r) => readable({ actor: scope.actor.value, now: state.now }, e, r);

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
      const sameClient = file?.client === caller.client || fault.has("files-across-clients");
      const mine = file && ((file.owner === caller.actor.id && sameClient) || fault.has("steal-files"));
      if (!mine || file.attached || file.command !== command || file.input !== f) {
        throw new Problem(422, "InvalidFile", `${f} is not a file you have uploaded for this.`);
      }
    }
  }

  function handlerContext(caller, name, input, sent, target) {
    const command = doc.commands[name];
    // Only what the caller sent is named when a stored row breaks a rule.
    const mine = new Set([...sent].filter((f) => Object.hasOwn(command.input, f)));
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
            if (own(row, f) !== undefined) continue;
            if (f === "created_by_id") row[f] = caller.actor.id;
            else row[f] = storable(f, def, own(values, f) === undefined ? startOf(def) : values[f], mine);
          }
          save(entity, row, mine);
          return row.id;
        },
        update(id, patch) {
          mayWrite("update", Object.keys(patch));
          const row = { ...store.rows(entity).get(id) };
          const fields = entityFields(doc, entity);
          for (const [f, v] of Object.entries(patch)) {
            row[f] = storable(f, fields[f], fields[f].array && fault.has("lists-grow") ? [...row[f], ...v] : v, mine);
          }
          row.updated_at = state.now;
          row.version += 1;
          save(entity, row, mine);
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
        const error = own(command.errors, code);
        const status = isObject(error) && !fault.has("handler-cannot-use-a-when-code") ? error.status : error;
        if (isObject(status)) throw new Error(`${code} has no status.`);
        if (status === undefined) throw new Error(`${name} has no error ${code}.`);
        if (fault.has("outside-errors-are-internal") && status > 499) throw new Error(code);
        throw new Problem(status, code, "The command stopped.");
      },
    };
  }

  /** What a field of a new row has when the handler does not set it. */
  const startOf = (def) => {
    if (def.array && !fault.has("lists-start-as-null")) return [];
    return fault.has("no-variable-default-when-stored") && isVariable(def) ? "2000-01-01" : (defaultOf(def) ?? null);
  };

  /** A rule on stored data that a row breaks. Only the inputs in `mine` are named, anywhere in the answer. */
  function refused(status, code, detail, errors, mine) {
    if (fault.has("conflict-names-nothing")) return new Problem(status, code, detail);
    const named = fault.has("conflict-names-every-field") ? errors : errors.filter((e) => mine.has(e.field));
    return new Problem(status, code, detail, named.length > 0 ? named : undefined);
  }

  /** The limits on a field hold for everything that is stored, not only for input. */
  function storable(name, def, value, mine) {
    if (def.type === "file" && value !== null) {
      const f = state.files[value];
      const ok = f && acceptable(def.file, f.content_type) && f.bytes.length <= def.file.max_bytes;
      if (!ok) {
        const errors = [wrong(name, "value", "Is not a file that is accepted here.")];
        throw refused(422, "ConstraintViolation", "A file is not accepted.", errors, mine);
      }
      f.attached = true;
      return { id: value, filename: f.filename, content_type: f.content_type, size: f.bytes.length };
    }
    if (fault.has("limits-only-on-input")) return value;
    const r = parseValue(def, value, doc.types);
    if (!r.ok) throw refused(422, "ConstraintViolation", "A value breaks the limits of what can be stored.", [broken(name, r)], mine);
    if (def.array && fault.has("lists-are-sets")) return [...new Set(r.value)].sort();
    return r.value;
  }

  function save(entity, row, mine = new Set()) {
    const def = doc.entities[entity];
    const others = [...store.rows(entity).values()].filter((r) => r.id !== row.id);
    const unique = [
      ...Object.keys(def.fields).filter((f) => def.fields[f].unique).map((f) => [f]),
      ...(def.indexes ?? []).filter((i) => i.unique).map((i) => i.fields),
    ];
    const taken = unique.filter(
      (fields) => fields.every((f) => row[f] !== null) && others.some((o) => fields.every((f) => o[f] === row[f])),
    );
    if (taken.length > 0) {
      const errors = [...new Set(taken.flat())].map((f) => wrong(f, "unique", "Is already in use."));
      throw refused(409, "UniqueConflict", "A value that must be unique is already in use.", errors, mine);
    }
    const loose = Object.entries(entityFields(doc, entity)).filter(
      ([f, d]) =>
        row[f] !== null && ((d.references && !store.rows(d.references).has(row[f])) || (d.choice_set && !state.options[row[f]])),
    );
    if (loose.length > 0) {
      const errors = loose.map(([f]) => wrong(f, "reference", "Refers to something that does not exist."));
      throw refused(422, "ReferenceViolation", "Something refers to what does not exist.", errors, mine);
    }
    for (const [i, c] of Object.entries(def.invariants ?? {})) {
      if (evaluate(c, { row: rowEntry(entity, row) }) === false) {
        // The rule can be about a field that the caller cannot read, so its name goes no further.
        throw new Problem(422, "InvariantViolation", fault.has("invariant-is-named") ? `${i} is false.` : "A rule about the row does not hold.");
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
        if (rule("restrict")) {
          const errors = fault.has("deletion-names-the-reference") ? hits.map(([f]) => wrong(f, "reference", "Is in use.")) : undefined;
          throw new Problem(422, "ReferenceViolation", "Something still refers to this.", errors);
        }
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
      throw invalid([wrong("Vard-Filename", filename ? "value" : "required", "Must be a file name.")]);
    }
    const id = randomUUID();
    state.files[id] = { bytes, filename, content_type: declared, owner: caller.actor.id, client: caller.client, command: commandName, input: inputName, attached: false };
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
    const changes = { id: { type: "uuid" }, label: { ...label, optional: true }, color, sort_order, active: { type: "bool", optional: true } };
    const v = parseFields(changes, parse());
    if (state.options[v.id]?.set !== setName) throw new Problem(404, "NotFound", "There is no such option.");
    Object.assign(state.options[v.id], v);
    return { status: 200, json: { data: show(state.options[v.id]) } };
  }

  // --- What the caller can use -------------------------------------------------------------------

  /** True when every error with a condition can be false, with what is known. */
  const canPass = (command, scope) =>
    Object.values(command.errors).every((e) => !isObject(e) || outcomes(e.when, scope, fault.has("caller-when-sees-visible-rows") ? visibleTo(scope) : undefined).has(false));

  function checkOne(caller, clients, { command: name, input: given = {} }) {
    const command = Object.hasOwn(doc.commands, name) ? doc.commands[name] : null;
    if (!command) return fault.has("caller-takes-unknown-commands");
    if (!fault.has("caller-ignores-clients") && !command.clients.some((c) => clients.includes(c))) return false;
    const fields = commandInput(doc, name);
    const value = Object.create(null);
    for (const [f, v] of Object.entries(given)) {
      const r = Object.hasOwn(fields, f) ? parseValue(fields[f], v, doc.types) : { ok: false };
      if (!r.ok && !fault.has("caller-skips-wrong-input")) return false;
      if (r.ok) value[f] = r.value;
    }
    if (fault.has("caller-looks-at-options") && Object.entries(fields).some(([f, d]) => d.choice_set && value[f] && !state.options[value[f]]?.active)) return false;
    if (fault.has("caller-looks-at-files") && Object.entries(fields).some(([f, d]) => d.type === "file" && value[f] && !state.files[value[f]])) return false;
    if (fault.has("caller-fills-defaults")) {
      for (const [f, def] of Object.entries(fields)) value[f] ??= defaultOf(def);
      for (const f of Object.keys(value)) if (value[f] === undefined) delete value[f];
    }
    const unsent = new Set(fault.has("caller-takes-missing-as-null") ? [] : Object.keys(fields).filter((f) => !Object.hasOwn(value, f)));
    const scope = scopeFor(caller, { input: { value, fields, unsent } });
    if (command.target && value[command.target.by] !== undefined) {
      const { entity, by, field = "id", allow_hidden } = command.target;
      const row = [...store.rows(entity).values()].find((r) => r[field] === value[by]);
      const seen = row && (canSeeRow(caller, entity, row) || (allow_hidden && fault.has("caller-reads-hidden-row")));
      // With allow_hidden, a row that is hidden and one that is missing are the same: nothing is known.
      if (seen) scope.target = rowEntry(entity, row);
      else if (!allow_hidden && !fault.has("caller-takes-missing-row-as-unknown")) return false;
    }
    if (fault.has("caller-changes-rows") && scope.target) scope.target.value.version += 1;
    return (canEverAllow(command.access, scope) || fault.has("caller-ignores-access")) && (fault.has("caller-ignores-when") || canPass(command, scope));
  }

  const MAX_CHECKS = 1000;
  function callerCanUse(req, body) {
    const parse = jsonBody(req, body);
    const caller = authenticate(req);
    const { checks = [], ...rest } = parse();
    const unknown = Object.keys(rest);
    if (unknown.length) throw invalid(unknown.map(unknownKey));
    const well = (c) =>
      isObject(c) &&
      typeof c.command === "string" &&
      (c.input === undefined || isObject(c.input)) &&
      Object.keys(c).every((k) => ["command", "input"].includes(k));
    // The number comes first, so that a list of any length is never read.
    const first = () => !fault.has("caller-reads-checks-before-the-limit") || checks.every(well);
    if (Array.isArray(checks) && checks.length > MAX_CHECKS && first() && !fault.has("caller-without-limit")) {
      throw invalid([wrong("checks", "max_items", `Must have at most ${MAX_CHECKS} checks.`, { limit: MAX_CHECKS })]);
    }
    if (!Array.isArray(checks) || !checks.every(well)) {
      if (!fault.has("caller-takes-any-form")) throw invalid([wrong("checks", "type", "Must be a list of { command, input }.")]);
      return { status: 200, json: {} };
    }
    // Without credentials, a caller is from any client that is anonymous.
    const anonymous = caller.actor.kind === "anonymous";
    const clients = anonymous ? Object.keys(doc.clients).filter((c) => doc.clients[c].auth === "none") : [caller.client];
    const scope = scopeFor(caller);
    const names = (items, can) =>
      Object.keys(items ?? {})
        .filter((n) => (fault.has("caller-ignores-clients") || items[n].clients.some((c) => clients.includes(c)) || (items === doc.choice_sets && fault.has("caller-lists-sets-of-other-clients"))) && can(items[n]))
        .sort(byCodePoint);
    const canRead = (v) =>
      canEverAllow(doc.entities[v.from].visibility.row, scope) &&
      (!v.where || fault.has("caller-ignores-where") || outcomes(v.where, scope).has(true));
    return {
      status: 200,
      json: {
        actor: { id: caller.actor.id, ...(fault.has("caller-tells-the-role") ? { role: caller.actor.role } : {}) },
        now: state.now,
        views: names(doc.views, canRead),
        commands: names(doc.commands, (c) => canEverAllow(c.access, scope) && canPass(c, scope)),
        choice_sets: names(doc.choice_sets, (s) => s.managed_by_roles.includes(caller.actor.role) || fault.has("caller-lists-every-set")),
        checks: checks.map((c) => checkOne(caller, clients, c)),
      },
      headers: fault.has("caller-can-be-stored") ? { "Cache-Control": "private" } : {},
    };
  }

  // --- HTTP -------------------------------------------------------------------------------------

  function conformance(action, body) {
    if (action === "reset") {
      reset(JSON.parse(body.toString("utf8")));
      return { status: 204 };
    }
    if (action === "now") {
      state.now = JSON.parse(body.toString("utf8")).now;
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
    if (area === "caller" && rest.length === 0) return post(() => callerCanUse(req, body));
    if (area === "views" && one && Object.hasOwn(doc.views, rest[0])) return post(() => runView(req, body, rest[0]));
    if (area === "commands" && one && Object.hasOwn(doc.commands, rest[0])) {
      return post(() => runCommand(req, body, rest[0]));
    }
    if (area === "options" && Object.hasOwn(doc.choice_sets ?? {}, rest[0] ?? "")) {
      if (one || (rest.length === 2 && ["create", "update"].includes(rest[1]))) return post(() => options(req, body, ...rest));
    }
    if (area === "files" && rest.length === 2 && own(own(doc.commands, rest[0])?.input, rest[1])?.type === "file") {
      return post(() => upload(req, body, ...rest));
    }
    if (area === "files" && rest.length === 3 && own(own(doc.entities, rest[0])?.fields, rest[2])?.type === "file") {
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
