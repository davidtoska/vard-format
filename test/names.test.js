// A name means the same whatever it is. One document has a made-up name in every place where a name can
// stand. It is then given names that every JavaScript object has, and nothing else may change.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  commandChanges,
  commandInput,
  entityFields,
  entityRelations,
  invalidatedViews,
  totalFields,
  validate,
  viewDependencies,
} from "../src/index.js";
import { withServer } from "./reference/with-server.js";

const schema = JSON.parse(readFileSync(new URL("../schema/vard-1.schema.json", import.meta.url), "utf8"));

const v = (name) => ({ var: name });
const op = (name, left, right) => ({ op: name, left, right });
const isNull = (name) => ({ op: "is_null", arg: v(name) });
const or = (...args) => ({ op: "or", args });
const and = (...args) => ({ op: "and", args });
const signedIn = { op: "not", arg: isNull("actor.id") };
const rule = (permit, ...forbid) => ({ permit: [permit], forbid });
const entity = (fields, open, more, hidden) => ({
  track_creator: false,
  fields,
  ...more,
  visibility: { row: rule(signedIn), open, ...(hidden ? { fields: hidden } : {}) },
});
const command = (more) => ({
  access: rule({ lit: true }),
  clients: ["zeta"],
  idempotency: "none",
  input: {},
  output: {},
  errors: {},
  reads: [],
  writes: {},
  emits: [],
  ...more,
});
const view = (from, more) => ({ from, clients: ["zeta"], ...more });
const file = { type: "file", file: { accept: ["text/plain"], max_bytes: 100 } };

// A copy, so that no two places have the same object.
const PLAIN = JSON.parse(JSON.stringify({
  format: "vard/1",
  service: { id: "zeta", name: "Names", version: "1.0.0" },
  clients: { zeta: { label: "Zeta", auth: "bearer", actor_kind: "user" } },
  roles: ["zeta", "member"],
  types: { Kind: { values: ["zetaList", "zeta", "usual"] } },
  choice_sets: {
    zeta: { clients: ["zeta"], managed_by_roles: ["zeta"], options: [{ key: "zeta", label: "Zeta" }] },
  },
  entities: {
    User: entity(
      { zeta: { type: "int" }, group_id: { type: "uuid", references: "Group" } },
      ["group_id"],
      {
        indexes: [{ fields: ["zeta"] }],
        invariants: { zeta: op("gte", v("row.zeta"), { lit: 0 }) },
      },
      { zeta: rule(op("eq", v("row.id"), v("actor.id")), op("eq", v("row.zeta"), { lit: 13 })) },
    ),
    Group: entity({ name: { type: "string" } }, ["name"], {
      relations: {
        zeta: { target: "Task", foreign_key: "zeta_id" },
        users: { target: "User", foreign_key: "group_id" },
      },
    }),
    Task: entity(
      { zeta_id: { type: "uuid", references: "Group", on_delete: "cascade" }, size: { type: "int" } },
      ["zeta_id"],
      {},
      { size: rule(op("lt", v("row.size"), { lit: 100 })) },
    ),
    Item: entity({ zeta_id: { type: "uuid", nullable: true, choice_set: "zeta" } }, ["zeta_id"]),
    Box: entity({ zeta: { type: "Kind", unique: true } }, ["zeta"]),
    Paper: entity({ zeta: file }, ["zeta"]),
  },
  views: {
    "zeta.zeta": view("Group", {
      params: { zeta: { type: "int", optional: true } },
      where: or(isNull("param.zeta"), {
        op: "exists",
        root: "row",
        relation: "zeta",
        alias: "zeta",
        where: and(op("gte", v("zeta.size"), v("param.zeta")), {
          op: "exists",
          root: "zeta",
          relation: "zeta.users",
          alias: "user",
          where: op("gte", v("user.zeta"), { lit: 0 }),
        }),
      }),
      fields: ["name"],
      include: {
        zeta: { fields: [], totals: { zeta: { op: "sum", field: "size" } } },
        users: {
          fields: ["zeta"],
          where: or(isNull("row.zeta"), op("gte", v("row.zeta"), { lit: 0 })),
          sort_by: [{ field: "zeta", dir: "asc" }],
        },
      },
      sort_by: ["name"],
    }),
    zetaList: view("User", { fields: ["zeta"], sort_by: ["zeta"] }),
    zetaSums: view("Task", {
      fields: ["zeta_id"],
      totals: { zeta: { op: "sum", field: "size" }, tasks: { op: "count" } },
      sort_by: ["zeta"],
    }),
    itemsByOption: view("Item", {
      fields: ["zeta_id"],
      totals: { items: { op: "count" } },
      include: { zeta: { fields: ["key"] } },
    }),
    groups: view("Group", {
      fields: ["name"],
      include: { users: { fields: [], totals: { sum: { op: "sum", field: "zeta" } } } },
    }),
    users: view("User", {
      fields: ["id"],
      include: { group: { fields: ["name"], include: { zeta: { fields: ["size"] } } } },
    }),
    usersByGroup: view("User", { fields: ["group_id"], totals: { sum: { op: "sum", field: "zeta" } } }),
    items: view("Item", { fields: ["id"], include: { zeta: { fields: ["key", "label"] } } }),
    boxes: view("Box", { fields: ["zeta"], totals: { boxes: { op: "count" } } }),
    papers: view("Paper", { fields: ["id", "zeta"] }),
  },
  commands: {
    zeta: command({
      access: rule(op("eq", v("input.zeta"), v("target.zeta")), op("eq", v("actor.role"), { lit: "member" })),
      input: { zeta: { type: "Kind" } },
      output: { zeta: { type: "Kind" } },
      errors: { Stopped: { status: 409, when: op("eq", v("target.zeta"), { lit: "zetaList" }) } },
      target: { entity: "Box", by: "zeta", field: "zeta" },
      writes: { Box: { update: ["zeta"] } },
      emits: ["Happened"],
      uses_ports: ["Mailer"],
    }),
    zetaDrop: command({
      input: { zeta: { type: "int", optional: true }, option: { type: "uuid", optional: true, choice_set: "zeta" } },
      writes: { User: { create: ["zeta", "group_id"] }, Item: { create: ["zeta_id"] } },
      reads: ["Group"],
    }),
    zetaList: command({ input: { zeta: file }, writes: { Paper: { create: ["zeta"] } } }),
    // No handler is given for this one, and the object of handlers has a valueOf of its own.
    zetaSums: command({ output: { zeta: { type: "string", optional: true } } }),
    "zeta.zeta": command({ input: { zeta: { type: "json" } }, output: { zeta: { type: "json" } } }),
  },
  events: { Happened: { payload: { zeta: { type: "Kind" } } } },
  ports: {
    Mailer: { methods: { zeta: { input: { zeta: { type: "string" } }, output: { zeta: { type: "string" } } } } },
  },
  extensions: { zeta: { zeta: { zeta: 1 } } },
}));

/** Gives the names in a value other names. */
const renamer = (names) => (value) =>
  value === undefined ? value : JSON.parse(JSON.stringify(value).replace(/zeta(Drop|List|Sums)?/g, (name) => names[name]));
const OF_EVERY_OBJECT = { zeta: "constructor", zetaDrop: "hasOwnProperty", zetaList: "toString", zetaSums: "valueOf" };
const rename = renamer(OF_EVERY_OBJECT);

// --- The document has such a name everywhere -----------------------------------------------------

const everyObject = Object.getOwnPropertyNames(Object.prototype);
/** True when the pattern lets a name of every object through, also as a part of a path. */
const fits = (pattern) => everyObject.some((n) => [n, `${n}.${n}`].some((s) => new RegExp(pattern, "u").test(s)));
const isSuch = (text) => text.split(".").some((part) => everyObject.includes(part.replace(/_id$/, "")));

/** These are used in many places, and some in themselves, so what is inside them is one set of places. */
const SHARED = ["Condition", "ValueField", "Include"];

/** Calls `found(place, value)` for each place of a name in the schema, or only for those in `value`. */
function eachName(node, place, found, value, seen = new Set()) {
  const all = value === undefined;
  const isMap = value !== null && typeof value === "object" && !Array.isArray(value);
  const go = (next, at, inner) => eachName(next, at, found, inner, seen);
  if (node.$ref) {
    const name = node.$ref.slice("#/$defs/".length);
    if (!SHARED.includes(name)) return go(schema.$defs[name], place, value);
    if (all && seen.has(name)) return;
    seen.add(name);
    return go(schema.$defs[name], name, value);
  }
  if (node.pattern && fits(node.pattern) && (all || typeof value === "string")) found(place, value);
  for (const part of [...(node.oneOf ?? []), ...(node.anyOf ?? []), ...(node.allOf ?? [])]) go(part, place, value);
  for (const [key, inner] of Object.entries(node.properties ?? {})) {
    if (all || (isMap && Object.hasOwn(value, key))) go(inner, `${place}/${key}`, value?.[key]);
  }
  if (node.items) for (const item of all ? [undefined] : Array.isArray(value) ? value : []) go(node.items, `${place}/[]`, item);
  if (!all && !isMap) return;
  const rest = all ? [[undefined, undefined]] : Object.entries(value).filter(([k]) => !Object.hasOwn(node.properties ?? {}, k));
  for (const [key, inner] of rest) {
    if (node.propertyNames) go(node.propertyNames, `${place}/(key)`, key);
    if (typeof node.additionalProperties === "object") go(node.additionalProperties, `${place}/*`, inner);
  }
}

test("the document has a name of every object in every place where the schema allows one", () => {
  const places = new Set();
  eachName(schema, "", (place) => places.add(place));
  const used = new Set();
  eachName(schema, "", (place, value) => isSuch(value) && used.add(place), rename(PLAIN));
  assert.ok(places.has("/roles/[]") && places.has("Condition/left/var") && places.has("/commands/*/input/(key)"));
  assert.deepEqual([...places].filter((p) => !used.has(p)), []);
});

// --- The validator and what is derived -----------------------------------------------------------

const findings = (doc) => {
  const { errors, warnings } = validate(doc);
  return [...errors, ...warnings].map(({ severity, code, path }) => `${severity} ${code} ${path}`).sort();
};

test("the document is valid with either names", () => {
  assert.deepEqual(validate(PLAIN), { valid: true, errors: [], warnings: [] });
  assert.deepEqual(validate(rename(PLAIN)), { valid: true, errors: [], warnings: [] });
});

/** The path of every key and every text that has the made-up name in it. */
function named(node, path = []) {
  if (typeof node === "string") return node.includes("zeta") ? [path] : [];
  if (node === null || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, inner]) => [
    ...(key.includes("zeta") ? [[...path, key]] : []),
    ...named(inner, [...path, key]),
  ]);
}

test("a name that is not there is missed, also when every object has it", () => {
  let broken = 0;
  for (const path of named(PLAIN)) {
    const doc = structuredClone(PLAIN);
    const parent = path.slice(0, -1).reduce((o, k) => o[k], doc);
    if (Array.isArray(parent)) parent.splice(Number(path.at(-1)), 1);
    else delete parent[path.at(-1)];
    const expected = findings(doc);
    if (expected.length > 0) broken++;
    assert.deepEqual(findings(rename(doc)), rename(expected).sort(), `without ${path.join("/")}`);
  }
  assert.ok(broken > 50, `only ${broken} are errors`);
});

test("what is derived from a document does not depend on the names", () => {
  const derive = (doc) => ({
    fields: Object.keys(doc.entities).map((e) => [e, entityFields(doc, e), entityRelations(doc, e)]),
    views: Object.entries(doc.views).map(([name, node]) => [
      name,
      [...viewDependencies(doc, name)],
      totalFields(doc, node.from, node),
    ]),
    commands: Object.keys(doc.commands).map((c) => [
      c,
      commandInput(doc, c),
      [...commandChanges(doc, c)],
      invalidatedViews(doc, c).sort(),
    ]),
  });
  const sorted = (d) => ({ ...d, commands: d.commands.map(([c, i, e, views]) => [c, i, e, views.sort()]) });
  assert.deepEqual(derive(rename(PLAIN)), sorted(rename(derive(PLAIN))));
});

test("nothing is derived for a name that the document does not have", () => {
  for (const derive of [entityFields, entityRelations, commandInput, commandChanges, viewDependencies, invalidatedViews]) {
    for (const name of ["missing", "isPrototypeOf", "__proto__"]) {
      assert.throws(() => derive(PLAIN, name), TypeError, `${derive.name} of ${name}`);
    }
  }
});

test("__proto__ is never a name, and as a key it is refused where it stands", () => {
  const objects = (node, path = "") =>
    node === null || typeof node !== "object"
      ? []
      : [
          ...(Array.isArray(node) ? [] : [path]),
          ...Object.keys(node).flatMap((k) => objects(node[k], `${path}/${k}`)),
        ];
  for (const path of objects(PLAIN)) {
    const doc = structuredClone(PLAIN);
    const node = path.split("/").slice(1).reduce((o, k) => o[k], doc);
    // As JSON.parse does it: a key of its own, and not another prototype.
    Object.defineProperty(node, "__proto__", { value: {}, enumerable: true, configurable: true, writable: true });
    const { errors } = validate(doc);
    if (path.startsWith("/extensions/")) {
      assert.deepEqual(errors, [], path);
      continue;
    }
    const at = `${path}/__proto__`;
    assert.ok(errors.some((e) => e.path === at && ["INVALID_NAME", "UNKNOWN_KEY"].includes(e.code)), at);
    assert.deepEqual(errors.filter((e) => !e.path.startsWith(at)), [], at);
  }
});

// --- The reference server ------------------------------------------------------------------------

const id = (n) => `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const NOW = "2026-02-01T00:00:00.000Z";
const row = (n, more) => ({ id: id(n), created_at: NOW, updated_at: NOW, version: 1, ...more });
const text = { filename: "a.txt", content_type: "text/plain", content_base64: "aGk=" };
const ROWS = {
  Group: [row(1, { name: "One" }), row(2, { name: "Two" })],
  User: [row(11, { zeta: 5, group_id: id(1) }), row(12, { zeta: 7, group_id: id(1) }), row(13, { zeta: 9, group_id: id(2) })],
  // The caller cannot read the size of the last one, so the sum of its group is left out.
  Task: [row(21, { zeta_id: id(1), size: 3 }), row(22, { zeta_id: id(1), size: 4 }), row(23, { zeta_id: id(2), size: 500 })],
  Item: [row(31, { zeta_id: id(41) }), row(32, { zeta_id: null })],
  Box: [row(51, { zeta: "zeta" }), row(52, { zeta: "zetaList" })],
  Paper: [row(61, { zeta: text })],
};
const handlers = {
  zeta: (z) => ({ tx, input, target, emit }) => {
    tx.Box.update(target.id, { [z]: input[z] });
    emit("Happened", { [z]: input[z] });
    return { [z]: target[z] };
  },
  zetaDrop: (z) => ({ tx, input }) => {
    const [group] = tx.Group.find((g) => g.name === "One");
    tx.User.create({ [z]: input[z] ?? 1, group_id: group.id });
    tx.Item.create(input.option === undefined ? {} : { [`${z}_id`]: input.option });
  },
  zetaList: (z) => ({ tx, input }) => void tx.Paper.create({ [z]: input[z] }),
  "zeta.zeta": (z) => ({ input }) => ({ [z]: input[z] }),
};

/** Every answer to the same requests, with the names that are given. */
async function answers(names) {
  const to = renamer(names);
  const answered = [];
  /** An id that the server makes is different each time, and a cursor has names in it that nobody reads. */
  const known = (json) =>
    JSON.parse(
      JSON.stringify(json)
        .replace(/"(?!00000000-)[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}"/g, '"new"')
        .replace(/"next_cursor":"[^"]+"/g, '"next_cursor":"more"'),
    );
  const own = Object.fromEntries(Object.entries(handlers).map(([name, make]) => [to(name), make(names.zeta)]));
  const setup = { doc: to(PLAIN), handlers: own, rows: to(ROWS), now: NOW, actor: { id: id(11), role: names.zeta, client: names.zeta } };
  assert.deepEqual(validate(setup.doc).errors, []);
  await withServer(setup, async (post, state, send) => {
    const ask = async (path, json, actor) => {
      const res = await post(to(path), to(json), to(actor));
      const body = await res.json();
      answered.push([path, res.status, known(body)]);
      return body;
    };
    for (const json of [{}, { params: { zeta: 4 } }, { params: { zeta: 99 } }, { params: { zeta: "x" } }]) {
      await ask("/views/zeta.zeta", json);
    }
    for (const name of ["zetaList", "zetaSums"]) {
      for (const dir of ["asc", "desc"]) {
        const sort_by = [{ field: "zeta", dir }];
        const { page_info } = await ask(`/views/${name}`, { sort_by, limit: 1 });
        const next = await post(to(`/views/${name}`), { ...to({ sort_by }), cursor: page_info.next_cursor });
        answered.push([name, next.status, known(await next.json())]);
      }
    }
    for (const name of ["usersByGroup", "itemsByOption", "groups", "users", "items", "boxes", "papers", "zetaDrop"]) await ask(`/views/${name}`, {});
    await ask("/commands/zeta", { zeta: "zeta" });
    await ask("/commands/zeta", { zeta: "zetaList" });
    await ask("/commands/zeta", { zeta: "usual" });
    await ask("/commands/zeta", {});
    await ask("/commands/zeta", { zeta: "zeta" }, { id: id(11), role: "member", client: "zeta" });
    await ask("/commands/zeta", { zeta: "zeta" }, { id: id(11), role: "zeta", client: "zetaDrop" });
    await ask("/commands/zetaDrop", {});
    await ask("/commands/zetaDrop", { zeta: -1 });
    await ask("/commands/zetaSums", {});
    await ask("/commands/zeta.zeta", { zeta: { zeta: [{ zeta: null }] } });

    const options = await ask("/options/zeta", {});
    await ask("/commands/zetaDrop", { zeta: 2, option: options.items[0].id });
    await ask("/options/zeta/create", { key: "zeta", label: "Again" });
    await ask("/options/zetaDrop", {});

    const upload = await send(to("/files/zetaList/zeta"), { method: "POST", headers: { "Content-Type": "text/plain", "Vard-Filename": "b.txt" }, body: "hello" });
    assert.equal(upload.status, 201);
    await ask("/commands/zetaList", { zeta: (await upload.json()).file });
    assert.equal(await (await send(to(`/files/Paper/${id(61)}/zeta`))).text(), "hi");
    assert.equal((await send(to(`/files/Paper/${id(61)}/zetaDrop`))).status, 404);

    const checks = ["zeta", "zetaDrop", "zetaList", "missing"].flatMap((name) => [{ command: name }, { command: name, input: { zeta: "zeta" } }]);
    await ask("/caller", { checks });
    answered.push(["state", 200, known(await state())]);
  });
  return answered;
}

/** Some lists of names come in the order of the names, and other names have another order. */
const inOrder = (all) =>
  all.map(([path, status, body]) => {
    const lists = ["views", "commands", "choice_sets", "invalidates"].filter((k) => Object.hasOwn(body, k));
    return [path, status, { ...body, ...Object.fromEntries(lists.map((k) => [k, [...body[k]].sort()])) }];
  });

test("the reference server answers the same whatever the names are", async () => {
  const made = { zeta: "zeta", zetaDrop: "zetaDrop", zetaList: "zetaList", zetaSums: "zetaSums" };
  const plain = await answers(made);
  const get = (path, n = 0) => plain.filter(([p]) => p === path)[n];
  // What is compared has to be right to begin with.
  const [one, two] = get("/views/zeta.zeta")[2].items;
  assert.deepEqual(one, { name: "One", zeta: { zeta: 7 }, users: [{ zeta: 5 }, {}] });
  assert.deepEqual(two, { name: "Two", zeta: {}, users: [{}] });
  assert.deepEqual(get("/views/zeta.zeta", 1)[2].items, [one]);
  assert.deepEqual(get("/commands/zeta")[2].data, { zeta: "zeta" });
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => get("/commands/zeta", n)[1]), [200, 409, 404, 422, 403, 401]);
  assert.deepEqual([0, 1, 2].map((n) => get("/commands/zetaDrop", n)[1]), [200, 422, 200]);
  assert.deepEqual(get("/commands/zetaSums")[2].data, {});

  // "hidden" and the rest are words that a server may keep something of its own under.
  for (const zeta of ["constructor", "hidden", "unread", "value", "fields", "entity", "unsent", "rows", "totals", "count"]) {
    const names = { ...OF_EVERY_OBJECT, zeta };
    const expected = plain.map(([path, status, body]) => [path, status, renamer(names)(body)]);
    assert.deepEqual(inOrder(await answers(names)), inOrder(expected), zeta);
  }
});

test("__proto__ in a request is a key like any other", async () => {
  const doc = rename(PLAIN);
  const own = { "constructor.constructor": handlers["zeta.zeta"]("constructor") };
  const actor = { id: id(11), role: "constructor", client: "constructor" };
  await withServer({ doc, handlers: own, rows: rename(ROWS), now: NOW, actor }, async (post) => {
    const value = JSON.parse('{"constructor":{"__proto__":{"a":1},"toString":2}}');
    const same = await post("/commands/constructor.constructor", value);
    assert.equal(JSON.stringify((await same.json()).data), JSON.stringify(value));
    const key = JSON.parse('{"__proto__":{"constructor":1}}');
    for (const [path, body, field] of [
      ["/commands/hasOwnProperty", key, "__proto__"],
      ["/views/toString", { params: key }, "params.__proto__"],
      ["/views/toString", key, "__proto__"],
      ["/caller", key, "__proto__"],
    ]) {
      const res = await post(path, body);
      assert.equal(res.status, 422, path);
      assert.deepEqual((await res.json()).errors.map((e) => [e.field, e.rule]), [[field, "unknown"]]);
    }
    const res = await post("/caller", { checks: [{ command: "hasOwnProperty", input: key }, { command: "__proto__" }] });
    assert.deepEqual((await res.json()).checks, [false, false]);
    for (const path of ["/views/__proto__", "/commands/__proto__", "/options/__proto__", "/files/__proto__/__proto__"]) {
      assert.equal((await post(path, {})).status, 404, path);
    }
  });
});
