// What the package works out from a document that says it only once.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { totalFields, validate } from "../src/index.js";

const base = JSON.parse(readFileSync(new URL("../conformance/validation/base.json", import.meta.url), "utf8"));

test("a sum has the unit of its field, and a count has none", () => {
  const doc = structuredClone(base);
  doc.entities.Task.fields.hours.unit = "h";
  assert.equal(validate(doc).valid, true);
  const node = { fields: [], totals: { tasks: { op: "count" }, all_hours: { op: "sum", field: "hours" }, versions: { op: "sum", field: "version" } } };
  assert.deepEqual(totalFields(doc, "Task", node), {
    tasks: { type: "int" },
    all_hours: { type: "decimal", scale: 2, unit: "h" },
    versions: { type: "int" },
  });
});
