// Rules that the HTTP tests do not cover, checked on the reference server with handlers of its own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadApp } from "../conformance/runner.js";
import { validate } from "../src/index.js";
import { staff } from "./reference/handlers.js";
import { createReference } from "./reference/server.js";

const HR = "00000000-0000-7000-8000-000000000003";
const BO = "00000000-0000-7000-8000-000000000002";
const SALES = "00000000-0000-7000-8000-000000000011";
const EMPLOYEE = "00000000-0000-7000-8000-000000000021";
const CARL = "00000000-0000-7000-8000-000000000004";
const START = "2026-01-01T00:00:00.000Z";
const NOW = "2026-02-01T00:00:00.000Z";
const system = { created_at: START, updated_at: START, version: 1 };

async function withServer({ doc, handlers, rows }, run) {
  const server = createReference({ doc, handlers });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, json) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "key-1",
        "Vard-Conformance-Actor": JSON.stringify({ id: HR, role: "hr", client: "web" }),
      },
      body: JSON.stringify(json),
    });
  try {
    assert.equal((await post("/_conformance/reset", { now: NOW, rows })).status, 204);
    await run(post, async () => (await fetch(`${base}/_conformance/state`)).json());
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

const users = [
  { ...system, id: HR, email: "hanne@example.com", name: "Hanne" },
  { ...system, id: BO, email: "bo@example.com", name: "Bo" },
];
const department = { ...system, id: SALES, name: "sales", code: "SAL", manager_id: BO };

test("an event with a wrong payload is the handler's mistake: 500, and nothing is stored", async () => {
  const handlers = {
    ...staff,
    "employee.changeSalary": ({ tx, input, target, emit }) => {
      const version = tx.Employee.update(target.id, { salary: input.salary });
      emit("SalaryChanged", { employee_id: target.id, salary: 12 });
      return { version, salary: input.salary };
    },
  };
  const employee = {
    ...system,
    id: EMPLOYEE,
    created_by_id: HR,
    user_id: BO,
    department_id: SALES,
    name: "bo",
    title: null,
    phone: null,
    salary: "100.00",
    hired_on: "2020-01-15",
    active: true,
    confidential: false,
    national_id: null,
  };
  const rows = { User: users, Department: [department], Employee: [employee] };
  await withServer({ doc: loadApp("staff", "app"), handlers, rows }, async (post, state) => {
    const res = await post("/commands/employee.changeSalary", { employee_id: EMPLOYEE, salary: "200.00" });
    const body = await res.json();
    assert.equal(res.status, 500);
    assert.equal(body.code, "InternalError");
    assert.equal(body.errors, undefined);
    assert.doesNotMatch(JSON.stringify(body), /salary|payload|SalaryChanged/);
    const { rows: stored, events } = await state();
    assert.equal(stored.Employee[0].salary, "100.00");
    assert.deepEqual(events, []);
  });
});

test("set_null is a change of the row that loses its reference", async () => {
  const doc = loadApp("staff", "app");
  doc.commands["probe.deleteUser"] = {
    access: { permit: [{ op: "eq", left: { var: "actor.role" }, right: { lit: "hr" } }], forbid: [] },
    clients: ["web"],
    idempotency: "none",
    input: { user_id: { type: "uuid" } },
    output: {},
    errors: {},
    target: { entity: "User", by: "user_id" },
    reads: [],
    writes: { User: { delete: true } },
    emits: [],
  };
  assert.deepEqual(validate(doc).errors, []);
  const handlers = { "probe.deleteUser": ({ tx, target }) => tx.User.delete(target.id) };
  const rows = { User: users, Department: [{ ...department, version: 3 }] };
  await withServer({ doc, handlers, rows }, async (post, state) => {
    const res = await post("/commands/probe.deleteUser", { user_id: BO });
    assert.equal(res.status, 200, await res.text());
    const { rows: stored } = await state();
    assert.equal(stored.User.length, 1);
    const { manager_id, version, updated_at, created_at } = stored.Department[0];
    assert.deepEqual({ manager_id, version, updated_at, created_at }, { manager_id: null, version: 4, updated_at: NOW, created_at: START });
  });
});

test("a forbid that is unknown forbids: the row is hidden", async () => {
  const doc = loadApp("staff", "app");
  // No forbid in the two apps can be unknown for a stored row, so the HTTP tests cannot see this.
  doc.entities.Employee.visibility.row.forbid = [{ op: "eq", left: { var: "row.title" }, right: { lit: "manager" } }];
  const { errors, warnings } = validate(doc);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings.map((w) => w.code), ["NULLABLE_IN_FORBID"]);
  const employee = (id, user_id, name, title) => ({
    ...system,
    id,
    created_by_id: HR,
    user_id,
    department_id: SALES,
    name,
    title,
    phone: null,
    salary: "100.00",
    hired_on: "2020-01-15",
    active: true,
    confidential: false,
    national_id: null,
  });
  const rows = {
    User: [...users, { ...system, id: CARL, email: "carl@example.com", name: "Carl" }],
    Department: [department],
    Employee: [
      employee(EMPLOYEE, HR, "hanne", "hr"),
      employee("00000000-0000-7000-8000-000000000022", BO, "bo", "manager"),
      employee("00000000-0000-7000-8000-000000000024", CARL, "carl", null),
    ],
  };
  await withServer({ doc, handlers: staff, rows }, async (post) => {
    // Hanne is HR, and a permit is true for all three rows. Only the forbid decides.
    const res = await post("/views/employee.list", { sort_by: [{ field: "name", dir: "asc" }] });
    assert.equal(res.status, 200, await res.clone().text());
    const { items } = await res.json();
    // "manager" is forbidden, "hr" is not, and for the title that is null nobody can tell: forbidden.
    assert.deepEqual(items.map((i) => i.name), ["hanne"]);
  });
});
