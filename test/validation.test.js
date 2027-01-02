import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { invalidatedViews, parseValue, suggestName, totalFields, validate } from "../src/index.js";
import { applyPatch } from "./json-patch.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../conformance/validation/${p}`, import.meta.url), "utf8"));
const base = read("base.json");

for (const { name, expect, more, patch } of read("cases.json")) {
  test(expect ? `${expect.code}: ${name}` : `valid: ${name}`, () => {
    const { valid, errors, warnings } = validate(applyPatch(base, patch));
    const found = [...errors, ...warnings].map(({ severity, code, path }) => ({ severity, code, path }));
    // "more" marks a mistake that rightly breaks other rules too. Otherwise there is exactly one finding.
    if (more) assert.ok(found.some((f) => isDeepStrictEqual(f, expect)));
    else assert.deepEqual(found, expect ? [expect] : []);
    assert.equal(valid, expect?.severity !== "error");
  });
}

test("anything that is not a document gives an error, never an exception", () => {
  for (const doc of [null, undefined, [], "x", 1, {}, { format: null }, { ...base, entities: { User: null } }]) {
    assert.equal(validate(doc).valid, false);
  }
});

test("any value at any place of a document gives an answer, never an exception", () => {
  const values = [null, true, 0, -1, 503, 1.5, "", "x", "503", [], ["x"], [503], {}, { x: 1 }, { status: "503" }, { op: "eq" }, { var: "row.id" }, { lit: null }];
  const places = (node, path = "") =>
    node === null || typeof node !== "object"
      ? [path]
      : [path, ...Object.keys(node).flatMap((k) => places(node[k], `${path}/${k.replaceAll("~", "~0").replaceAll("/", "~1")}`))];
  for (const path of places(base).slice(1)) {
    for (const value of values) {
      assert.doesNotThrow(() => validate(applyPatch(base, [{ op: "replace", path, value }])), `${path} = ${JSON.stringify(value)}`);
    }
  }
});

test("a text as the status of an error is an error at its place", () => {
  const at = "/commands/task.finish/errors";
  for (const status of ["503", "404", "down", ""]) {
    const { valid, errors } = validate(applyPatch(base, [{ op: "add", path: at, value: { Down: status } }]));
    assert.equal(valid, false);
    assert.deepEqual(errors.map(({ code, path }) => ({ code, path })), [{ code: "SCHEMA", path: `${at}/Down` }]);
    assert.doesNotMatch(errors[0].message, /Did you mean/);
  }
});

test("names from Object.prototype are not mistaken for known names", () => {
  const patched = applyPatch(base, [
    { op: "replace", path: "/views/task.list/from", value: "User" },
    { op: "replace", path: "/views/task.list/where", value: { op: "is_null", arg: { var: "row.constructor" } } },
  ]);
  assert.ok(validate(patched).errors.some((e) => e.code === "SCHEMA" || e.code === "UNKNOWN_VARIABLE"));
});

test("a bad name comes with a suggestion", () => {
  assert.equal(suggestName("SnakeName", "Forfallsdato på sak"), "forfallsdato_pa_sak");
  assert.equal(suggestName("OperationName", "Task.create new"), "task.createNew");
  assert.equal(suggestName("PascalName", "order-line"), "OrderLine");
  assert.equal(suggestName("SnakeName", "!!"), null);
  const { errors } = validate(applyPatch(base, [{ op: "add", path: "/roles/-", value: "my name" }]));
  assert.match(errors[0].message, /has a space in it.*Did you mean "my_name"\?/);
});

const messages = (patch) => {
  const { errors, warnings } = validate(applyPatch(base, patch));
  return Object.fromEntries([...errors, ...warnings].map((d) => [`${d.code} ${d.path}`, d.message]));
};

test("a name that does not exist comes with the closest one and those that do", () => {
  const found = messages([
    { op: "replace", path: "/views/task.list/fields/1", value: "due" },
    { op: "replace", path: "/views/task.list/from", value: "Task" },
    { op: "replace", path: "/views/task.list/clients/0", value: "webb" },
    { op: "replace", path: "/views/task.list/include/kind/fields/0", value: "name" },
    { op: "replace", path: "/commands/task.create/emits/0", value: "Created" },
    { op: "replace", path: "/commands/task.finish/target/by", value: "task" },
    { op: "replace", path: "/commands/task.finish/access/permit/0/left/var", value: "target.owner" },
    { op: "replace", path: "/choice_sets/task_kind/managed_by_roles/0", value: "administrator" },
  ]);
  assert.equal(
    found["UNKNOWN_FIELD /views/task.list/fields/1"],
    'There is no field on Task named "due". Did you mean "due_on"? The fields of Task are: title, status, kind_id, owner_id, parent_id, hours, due_on, extra, scan, secret, id, created_at, updated_at, version, created_by_id.',
  );
  assert.equal(
    found["UNKNOWN_CLIENT /views/task.list/clients/0"],
    'There is no client named "webb". Did you mean "web"? The clients are: web, public.',
  );
  assert.equal(
    found["UNKNOWN_FIELD /views/task.list/include/kind/fields/0"],
    'There is no field on an option named "name". The fields of an option are: key, label, color, sort_order, active.',
  );
  assert.match(found["UNKNOWN_EVENT /commands/task.create/emits/0"], /Did you mean "TaskCreated"\? The events are: TaskCreated\.$/);
  assert.match(found["INVALID_TARGET /commands/task.finish/target/by"], /Did you mean "task_id"\? It has: task_id, note\.$/);
  assert.match(found["UNKNOWN_VARIABLE /commands/task.finish/access/permit/0/left/var"], /Did you mean "owner_id"\? It has: title, /);
  assert.equal(
    found["UNKNOWN_ROLE /choice_sets/task_kind/managed_by_roles/0"],
    'There is no role named "administrator". The roles are: member, admin.',
  );
  // Two fields have the word, so neither is suggested. The list is still there.
  const two = messages([
    { op: "add", path: "/entities/Task/fields/due_at", value: { type: "timestamp", nullable: true } },
    { op: "replace", path: "/views/task.list/fields/1", value: "due" },
  ]);
  assert.doesNotMatch(two["UNKNOWN_FIELD /views/task.list/fields/1"], /Did you mean/);
  const none = messages([{ op: "remove", path: "/ports" }]);
  assert.equal(none["UNKNOWN_PORT /commands/task.create/uses_ports/0"], 'There is no port named "Mailer". There are none.');
});

test("a path where a field belongs is explained, without a suggestion that does not exist", () => {
  const sort = messages([{ op: "replace", path: "/views/task.list/sort_by/0", value: "owner.name" }]);
  assert.match(sort["INVALID_NAME /views/task.list/sort_by/0"], /^"owner\.name" is a path to a related row\. Rows are sorted by fields of their own entity only/);
  const inner = messages([{ op: "replace", path: "/views/task.list/include/subtasks/sort_by/0/field", value: "owner.name" }]);
  assert.match(inner["INVALID_NAME /views/task.list/include/subtasks/sort_by/0/field"], /sorted by fields of their own entity only/);
  const fields = messages([{ op: "replace", path: "/views/task.list/fields/1", value: "owner.name" }]);
  assert.match(fields["INVALID_NAME /views/task.list/fields/1"], /listed in an "include"/);
  for (const found of [sort, inner, fields]) assert.doesNotMatch(Object.values(found).join(), /owner_name|Did you mean/);
  // A declared name with a dot still gets its suggestion.
  const declared = messages([{ op: "add", path: "/entities/Task/fields/due.date", value: { type: "date" } }]);
  assert.match(declared["INVALID_NAME /entities/Task/fields/due.date"], /Did you mean "due_date"\?/);
});

test("a limit that was not written is named as the default it is", () => {
  const limit = (view) => messages(Object.entries(view).map(([k, value]) => ({ op: "add", path: `/views/task.list/${k}`, value })));
  assert.equal(
    limit({ max_limit: 1 })["INVALID_LIMIT /views/task.list"],
    "default_limit is 25 when it is not given, which is larger than max_limit (1). Set default_limit to 1 or less.",
  );
  assert.equal(
    limit({ default_limit: 200 })["INVALID_LIMIT /views/task.list"],
    "default_limit (200) is larger than max_limit, which is 100 when it is not given. Set max_limit to 200 or more.",
  );
  assert.equal(limit({ default_limit: 9, max_limit: 5 })["INVALID_LIMIT /views/task.list"], "default_limit (9) is larger than max_limit (5).");
  assert.deepEqual(limit({ max_limit: 25 }), {});
});

test("a limit on a decimal field says what is wrong with it", () => {
  const min = (value) => messages([{ op: "add", path: "/entities/Task/fields/hours/constraints", value: { min: value } }])["INVALID_CONSTRAINT /entities/Task/fields/hours/constraints/min"];
  assert.equal(min("0.001"), '"min" has more decimals than the field: "0.001" has 3, and "scale" is 2.');
  assert.equal(min(1), '"min" on a decimal field must be a decimal in a text, such as "0.50". It is 1.');
  assert.match(min("1e3"), /must be a decimal in a text/);
  assert.match(min("12345678901234567.0"), /has too many digits/);
  assert.equal(min("0.5"), undefined);
});

test("a list where one value belongs says what is there, whoever wrote the operator", () => {
  const at = "/commands/task.finish/access/permit/0";
  const role = (lit) => messages([{ op: "replace", path: at, value: { op: "eq", left: { var: "actor.role" }, right: { lit } } }])[`INVALID_OPERATOR ${at}/right`];
  assert.equal(role(["admin"]), '"eq" compares with one value, and the right side is a list. Write "admin" without the list, or use "in" to compare with a list.');
  assert.equal(role(["admin", "member"]), '"eq" compares with one value, and the right side is a list. Write one value, or use "in" to compare with a list.');
});

test("a path to a related row that was written as a value is named as one", () => {
  const at = "/commands/task.finish/access/permit/0";
  const compare = (left, right) => messages([{ op: "replace", path: at, value: { op: "eq", left, right } }]);
  const related = /looks like a path to a related row\. A variable names one field of one row\. A field of a related row is read with "exists"\.$/;
  // Two fixed values: the advice to write a fixed answer would make the rule always yes or always no.
  for (const path of ["target.owner.name", "owner.name"]) {
    const found = compare({ lit: path }, { lit: "x" })[`CONSTANT_COMPARISON ${at}`];
    assert.match(found, related);
    assert.doesNotMatch(found, /"lit": true/);
  }
  assert.match(compare({ lit: "target.title" }, { lit: "x" })[`CONSTANT_COMPARISON ${at}`], /looks like a variable\. A variable is written \{ "var": "target\.title" \}\.$/);
  // A text with a dot that names nothing here is only a text.
  assert.equal(compare({ lit: "a.b" }, { lit: "x" })[`CONSTANT_COMPARISON ${at}`], 'Both sides are fixed values. Use { "lit": true } or { "lit": false }.');
  assert.match(compare({ var: "actor.id" }, { lit: "target.owner.id" })[`INVALID_LITERAL ${at}/right/lit`], related);
  assert.equal(
    compare({ var: "target.owner.name" }, { lit: "x" })[`SCHEMA ${at}/left/var`],
    '"target.owner.name" is a path to a related row. A variable names one field of one row, such as row.owner_id. A field of a related row is read with "exists".',
  );
  // A variable that is only misspelt still gets the form it must have.
  assert.match(compare({ var: "Target.title" }, { lit: "x" })[`SCHEMA ${at}/left/var`], /does not have the right form/);
});

test("a fixed text is only called a variable where that variable can be used", () => {
  const plain = 'Both sides are fixed values. Use { "lit": true } or { "lit": false }.';
  const compare = (at, lit, op = "replace") => messages([{ op, path: at, value: { op: "eq", left: { lit }, right: { lit: "x" } } }])[`CONSTANT_COMPARISON ${at}`];
  // A command has no "row", so the advice to write it would only give the next error.
  const access = "/commands/task.finish/access/permit/0";
  assert.equal(compare(access, "row.title"), plain);
  assert.equal(compare(access, "row.owner.name"), plain);
  // An invariant has only "row".
  const invariant = "/entities/Task/invariants/probe";
  for (const text of ["actor.id", "param.status", "input.title", "target.title"]) assert.equal(compare(invariant, text, "add"), plain);
  assert.match(compare(invariant, "row.title", "add"), /looks like a variable\. A variable is written \{ "var": "row\.title" \}\.$/);
});

test("a wrong value in a list is named by its place", () => {
  assert.deepEqual(parseValue({ type: "email", array: true }, ["a@example.com", "bad"]), {
    ok: false,
    message: "Value 2 in the list: Must be an email address.",
    rule: "type",
    item: 2,
  });
  assert.deepEqual(parseValue({ type: "int", array: true }, [1, 2]), { ok: true, value: [1, 2] });
});

test("the warnings say what happens and what to write", () => {
  const denied = messages([{ op: "add", path: "/views/task.list/clients/-", value: "public" }]);
  assert.equal(
    denied["CLIENT_ALWAYS_DENIED /views/task.list/clients/1"],
    'A caller from "public" is anonymous: actor.id and actor.role are null, and actor.kind is "anonymous". visibility.row of Task can never say yes to such a caller, whatever is stored or sent, so the view never gives a row there. Remove the client here, or change the rule.',
  );
  const where = { op: "eq", left: { var: "row.status" }, right: { var: "param.status" } };
  const param = messages([{ op: "replace", path: "/views/task.list/where", value: where }]);
  assert.equal(
    param["OPTIONAL_PARAM_IN_FILTER /views/task.list/where/right"],
    '"param.status" can be left out. The comparison is then unknown, and matches no rows. To skip the filter instead, put the comparison in an "or" with an is_null of "param.status".',
  );
  // Nothing here knows the language a document was written in.
  const all = JSON.stringify([denied, param]) + readFileSync(new URL("../src/rules.js", import.meta.url), "utf8");
  assert.doesNotMatch(all, /vard-spec/);
});

test("the text of the standard has the defaults that the messages name", () => {
  const text = readFileSync(new URL("../spec/1-format.md", import.meta.url), "utf8");
  assert.ok(text.includes("| `default_limit`, `max_limit` | Rows per page. Default 25 and 100 |"));
});

test("a view or a command with a broken structure does not hide the errors of the rest", () => {
  const brokenView = { op: "replace", path: "/views/task.list/sort_by/0", value: "owner.name" };
  const elsewhere = [
    { op: "replace", path: "/commands/task.create/emits/0", value: "Created" },
    { op: "replace", path: "/entities/Task/visibility/row/permit/1/right/lit", value: "boss" },
    { op: "add", path: "/entities/Task/visibility/row/forbid/-", value: { op: "lt", left: { var: "row.due_on" }, right: { lit: "2020-01-01" } } },
  ];
  const codes = (patch) => {
    const { valid, errors, warnings } = validate(applyPatch(base, patch));
    assert.equal(valid, errors.length === 0);
    return [...errors, ...warnings].map((d) => `${d.code} ${d.path}`);
  };
  const rest = codes(elsewhere);
  assert.equal(rest.length, 3);
  // The view is left out, with the rule it also breaks, and everything else is reported as without it.
  const hidden = { op: "replace", path: "/views/task.list/fields/1", value: "secret" };
  assert.deepEqual(codes([hidden]), ["HIDDEN_FIELD /views/task.list/fields/1"]);
  assert.deepEqual(codes([brokenView, hidden, ...elsewhere]), ["INVALID_NAME /views/task.list/sort_by/0", ...rest]);
  // The same for a command, also one whose name is the error, and for both at once.
  const brokenCommand = { op: "add", path: "/commands/task.finish/acess", value: {} };
  assert.deepEqual(codes([brokenCommand, ...elsewhere]), ["UNKNOWN_KEY /commands/task.finish/acess", ...rest]);
  const named = { op: "add", path: "/commands/a~1b", value: {} };
  const both = codes([brokenView, named, ...elsewhere]);
  assert.deepEqual(both.filter((c) => !c.startsWith("SCHEMA /commands/a~1b") && !c.startsWith("INVALID_NAME /commands/a~1b")), [
    "INVALID_NAME /views/task.list/sort_by/0",
    ...rest,
  ]);
  // Other parts are referred to, so an error in their structure still stops the rules: leaving out
  // the entity would make every reference to it an error of its own.
  const brokenEntity = { op: "add", path: "/entities/Task/fields/my-field", value: { type: "string" } };
  assert.deepEqual(codes([brokenEntity, ...elsewhere]), ["INVALID_NAME /entities/Task/fields/my-field"]);
  assert.deepEqual(codes([{ op: "remove", path: "/views" }, ...elsewhere]), ["SCHEMA "]);
  assert.deepEqual(codes([{ op: "replace", path: "/views", value: [] }, ...elsewhere]), ["SCHEMA /views"]);
});

test("a deletion that cascades also invalidates the views of the other rows", () => {
  const doc = JSON.parse(readFileSync(new URL("../conformance/apps/casework/app.json", import.meta.url), "utf8"));
  assert.deepEqual(invalidatedViews(doc, "case.delete"), ["case.list", "photo.list"]);
  assert.deepEqual(invalidatedViews(doc, "case.addNote"), []);
});

test("a date does not depend on the time zone of the machine", () => {
  const before = process.env.TZ;
  try {
    for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "Europe/Oslo"]) {
      process.env.TZ = zone;
      assert.deepEqual(parseValue({ type: "date" }, "2026-03-29"), { ok: true, value: "2026-03-29" });
      assert.deepEqual(parseValue({ type: "timestamp" }, "2026-03-29T00:30:00Z").value, "2026-03-29T00:30:00.000Z");
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("a param that no condition reads is named, with what to do", () => {
  const found = messages([{ op: "add", path: "/views/task.list/params/q", value: { type: "string", optional: true } }]);
  assert.deepEqual(found, {
    "UNUSED_PARAM /views/task.list/params/q":
      'No condition of the view reads "param.q", so its value changes no answer as long as it is valid. Read it in a "where", of the view or of an include, or remove it.',
  });
  // The param is still input: the text must not say that every value gives the same answer.
  const text = readFileSync(new URL("../spec/5-rules.md", import.meta.url), "utf8").split("\n").find((l) => l.startsWith("| `UNUSED_PARAM`"));
  assert.match(text, /A value of the wrong type is still refused/);
});

test("a wrong value says which rule it broke, with the limit and the place in a list", () => {
  const rule = (field, value) => {
    const { ok, message, ...rest } = parseValue(field, value);
    assert.equal(ok, false);
    assert.ok(message.length > 0);
    return rest;
  };
  assert.deepEqual(rule({ type: "string" }, undefined), { rule: "required" });
  assert.deepEqual(rule({ type: "string" }, null), { rule: "required" });
  assert.deepEqual(rule({ type: "string" }, 1), { rule: "type" });
  assert.deepEqual(rule({ type: "string", array: true }, "a"), { rule: "type" });
  assert.deepEqual(rule({ type: "decimal", scale: 2 }, "0.001"), { rule: "type" });
  assert.deepEqual(rule({ type: "string", constraints: { min_len: 2 } }, "a"), { rule: "min_len", limit: 2 });
  assert.deepEqual(rule({ type: "string", constraints: { max_len: 2 } }, "abc"), { rule: "max_len", limit: 2 });
  assert.deepEqual(rule({ type: "string", constraints: { pattern: "[a-z]" } }, "A"), { rule: "pattern" });
  assert.deepEqual(rule({ type: "int", constraints: { min: 0 } }, -1), { rule: "min", limit: 0 });
  assert.deepEqual(rule({ type: "decimal", scale: 1, constraints: { max: "9.5" } }, "9.6"), { rule: "max", limit: "9.5" });
  assert.deepEqual(rule({ type: "int", array: true }, Array(1001).fill(1)), { rule: "max_items", limit: 1000 });
  assert.deepEqual(rule({ type: "int", array: true, constraints: { min: 1 } }, [1, 0]), { rule: "min", limit: 1, item: 2 });
});

test("a word from another language is answered with the key that does it", () => {
  const unknown = (path, value) => messages([{ op: "add", path, value }])[`UNKNOWN_KEY ${path}`];
  for (const key of ["group_by", "groupBy", "aggregate"]) assert.match(unknown(`/views/task.list/${key}`, []), /Use "totals"\.$/);
  for (const key of ["timezone", "timeZone"]) assert.match(unknown(`/service/${key}`, "UTC"), /Use "time_zone"\.$/);
  assert.match(unknown("/choice_sets/task_kind/seed", []), /Use "options"\.$/);
  // Only where that key can be used.
  assert.doesNotMatch(unknown("/commands/task.create/group_by", []), /totals/);
});

test("the messages about today say what to add or to write", () => {
  const where = (right, more = []) => messages([
    { op: "remove", path: "/views/task.list/params" },
    { op: "replace", path: "/views/task.list/where", value: { op: "lt", left: { var: "row.due_on" }, right } },
    ...more,
  ]);
  assert.match(where({ var: "request.today" })["UNKNOWN_VARIABLE /views/task.list/where/right/var"], /Add "time_zone" to "service", such as "Europe\/Oslo"\.$/);
  assert.match(where({ var: "request.now" })["TYPE_MISMATCH /views/task.list/where"], /The day of the request is "request\.today"\.$/);
  assert.equal(where({ var: "row.due_on", days: 2 })["SCHEMA /views/task.list/where/right/var"], 'Only "request.today" can have "days".');
  const zone = (value) => messages([{ op: "add", path: "/service/time_zone", value }])["SCHEMA /service/time_zone"];
  assert.match(zone("europe/oslo"), /Use a name from the IANA time zone database/);
});

test("the warning about an error with a condition says what happens and what to write", () => {
  const when = { op: "not", arg: { op: "eq", left: { var: "input.note" }, right: { lit: "x" } } };
  const found = messages([{ op: "add", path: "/commands/task.finish/errors/BadNote", value: { status: 422, when } }]);
  assert.match(
    found["NULLABLE_IN_FORBID /commands/task.finish/errors/BadNote/when/arg/left"],
    /^"input\.note" can be null\. The comparison is then unknown, and the command stops with BadNote\. .*"is_null", "arg": \{ "var": "input\.note" \}/,
  );
});

test("the totals of a view are fields of their own", () => {
  const node = { fields: [], totals: { tasks: { op: "count" }, all_hours: { op: "sum", field: "hours" }, versions: { op: "sum", field: "version" } } };
  assert.deepEqual(totalFields(base, "Task", node), { tasks: { type: "int" }, all_hours: { type: "decimal", scale: 2 }, versions: { type: "int" } });
  assert.deepEqual(totalFields(base, "Task", { fields: ["title"] }), {});
});

test("null in an empty list is unknown, so a rule on it denies an anonymous client for certain", () => {
  const permit = [{ op: "not", arg: { op: "in", left: { var: "actor.id" }, right: { var: "input.ids" } } }];
  const found = messages([
    { op: "add", path: "/commands/task.create/clients/-", value: "public" },
    { op: "add", path: "/commands/task.create/input/ids", value: { type: "uuid", array: true } },
    { op: "replace", path: "/commands/task.create/access/permit", value: permit },
  ]);
  assert.deepEqual(Object.keys(found), ["CLIENT_ALWAYS_DENIED /commands/task.create/clients/1"]);
});

test("the messages about a unit say where it can be, and what it can have", () => {
  const unit = (field, value) => messages([{ op: "add", path: `/entities/Task/fields/${field}/unit`, value }])[`INVALID_TYPE_OPTIONS /entities/Task/fields/${field}/unit`];
  assert.equal(unit("title", "NOK"), 'Only a number can have "unit": an int, a float or a decimal.');
  const bad = "A unit is a short text on one line, with no space at its ends and no characters that are not seen.";
  for (const value of [" kr", "kr ", "\u00a0kr", "kr\n", "\n", "k\nr", "k\u0000r", "N\u202eOK", "k\u200br", "k\u2028r", "k\u2029r", "\ud800"]) assert.equal(unit("hours", value), bad, JSON.stringify(value));
  for (const value of ["NOK", "%", "km/h", "m²", "per day", "per\u00a0day"]) assert.equal(unit("hours", value), undefined, value);
});

test("check_version on a command that does not write to the entity says why it cannot be there", () => {
  const found = messages([{ op: "replace", path: "/commands/task.finish/writes", value: {} }]);
  assert.deepEqual(found, {
    "INVALID_TARGET /commands/task.finish/target/check_version":
      "The command does not write to Task, so there is no version to check. Leave check_version out, or let the command write to Task.",
  });
});

test("two enums are never the same type, and the message says so", () => {
  const at = "/commands/task.finish/access/permit/0";
  const compare = (type) => messages([
    { op: "add", path: "/types/FinalStatus", value: { values: ["done"] } },
    { op: "add", path: "/commands/task.finish/input/status", value: { type } },
    { op: "replace", path: at, value: { op: "eq", left: { var: "input.status" }, right: { var: "target.status" } } },
  ]);
  assert.deepEqual(compare("FinalStatus"), {
    [`TYPE_MISMATCH ${at}`]: "Compares FinalStatus with TaskStatus. Both sides must have the same type, and two enums are never the same, also with values in common.",
  });
  // One enum and something else gets no word about enums.
  assert.deepEqual(compare("string"), { [`TYPE_MISMATCH ${at}`]: "Compares string with TaskStatus. Both sides must have the same type." });
  assert.deepEqual(compare("TaskStatus"), {});
});
