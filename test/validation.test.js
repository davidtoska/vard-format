import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { invalidatedViews, parseValue, suggestName, validate } from "../src/index.js";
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
