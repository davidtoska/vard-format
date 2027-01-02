// Rules checked on the reference server with documents and handlers of its own. Some are in the HTTP tests too.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadApp } from "../conformance/runner.js";
import { validate } from "../src/index.js";
import { staff } from "./reference/handlers.js";
import { withServer } from "./reference/with-server.js";

const HR = "00000000-0000-7000-8000-000000000003";
const BO = "00000000-0000-7000-8000-000000000002";
const SALES = "00000000-0000-7000-8000-000000000011";
const EMPLOYEE = "00000000-0000-7000-8000-000000000021";
const CARL = "00000000-0000-7000-8000-000000000004";
const START = "2026-01-01T00:00:00.000Z";
const NOW = "2026-02-01T00:00:00.000Z";
const COMMON = { now: NOW, actor: { id: HR, role: "hr", client: "web" } };
const system = { created_at: START, updated_at: START, version: 1 };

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
  await withServer({ ...COMMON, doc: loadApp("staff", "app"), handlers, rows }, async (post, state) => {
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
  await withServer({ ...COMMON, doc, handlers, rows }, async (post, state) => {
    const res = await post("/commands/probe.deleteUser", { user_id: BO });
    assert.equal(res.status, 200, await res.text());
    const { rows: stored } = await state();
    assert.equal(stored.User.length, 1);
    const { manager_id, version, updated_at, created_at } = stored.Department[0];
    assert.deepEqual({ manager_id, version, updated_at, created_at }, { manager_id: null, version: 4, updated_at: NOW, created_at: START });
  });
});

test("an update checks the limits of the fields it sets, and the rules about the whole row", async () => {
  const doc = loadApp("staff", "app");
  const { User } = doc.entities;
  // These rules came after the row was stored.
  User.fields.name.constraints = { max_len: 5 };
  User.fields.email.constraints = { max_len: 20 };
  User.fields.level = { type: "int" };
  User.invariants = { level_is_positive: { op: "gt", left: { var: "row.level" }, right: { lit: 0 } } };
  const command = (input) => ({
    access: { permit: [{ lit: true }], forbid: [] },
    clients: ["web"],
    idempotency: "none",
    input: { user_id: { type: "uuid" }, ...input },
    output: {},
    errors: {},
    target: { entity: "User", by: "user_id" },
    reads: [],
    writes: { User: { update: Object.keys(input) } },
    emits: [],
  });
  doc.commands["probe.setEmail"] = command({ email: { type: "email" } });
  doc.commands["probe.setName"] = command({ name: { type: "string" } });
  assert.deepEqual(validate(doc).errors, []);
  const handlers = {
    "probe.setEmail": ({ tx, input, target }) => void tx.User.update(target.id, { email: input.email }),
    "probe.setName": ({ tx, input, target }) => void tx.User.update(target.id, { name: input.name }),
  };
  const row = { ...system, id: BO, email: "bo@example.com", name: "Bo with a long name", level: 1 };
  const other = { ...system, id: HR, email: "hanne@example.com", name: "Hanne", level: 1 };
  const run = (changed, steps) => withServer({ ...COMMON, doc, handlers, rows: { User: [other, { ...row, ...changed }] } }, steps);
  const code = async (res) => (await res.json()).code;

  await run({}, async (post, state) => {
    // The name is too long now, and this command does not set it.
    const res = await post("/commands/probe.setEmail", { user_id: BO, email: "b@example.com" });
    assert.equal(res.status, 200, await res.text());
    const stored = (await state()).rows.User.find((u) => u.id === BO);
    assert.deepEqual([stored.email, stored.name, stored.version], ["b@example.com", row.name, 2]);
    // To set it is to check it, also when nothing changes.
    assert.equal(await code(await post("/commands/probe.setName", { user_id: BO, name: row.name })), "ConstraintViolation");
  });
  for (const [changed, expected] of [
    [{ level: 0 }, "InvariantViolation"],
    [{ email: other.email }, "UniqueConflict"],
  ]) {
    await run(changed, async (post) => {
      assert.equal(await code(await post("/commands/probe.setName", { user_id: BO, name: "Bo" })), expected);
    });
  }
});

test("names that every object has work everywhere, and are not there when nobody gave them", async () => {
  const doc = loadApp("staff", "app");
  const text = { type: "string", nullable: true };
  doc.entities.User.fields.constructor = text;
  doc.entities.User.visibility.fields = { ...doc.entities.User.visibility.fields, constructor: { permit: [{ lit: true }], forbid: [] } };
  const set = {
    access: { permit: [{ op: "is_null", arg: { var: "input.constructor" } }], forbid: [] },
    clients: ["web"],
    idempotency: "none",
    input: { constructor: { type: "uuid", optional: true, choice_set: "constructor" } },
    output: { constructor: { type: "string", optional: true } },
    errors: {},
    reads: [],
    writes: { User: { create: ["email", "name", "constructor"] } },
    emits: [],
  };
  doc.choice_sets = { ...doc.choice_sets, constructor: { clients: ["web"], managed_by_roles: [] } };
  // No handler is given for toString, and the object of handlers has one of its own.
  doc.commands.toString = { ...set, input: {}, access: { permit: [{ lit: true }], forbid: [] } };
  doc.commands.constructor = set;
  doc.commands.valueOf = set;
  doc.views.toString = {
    from: "User",
    clients: ["web"],
    fields: ["name", "constructor"],
    sort_by: ["constructor"],
  };
  assert.deepEqual(validate(doc).errors, []);
  const handlers = {
    constructor: ({ tx, input }) => {
      assert.equal(input.constructor, undefined);
      tx.User.create({ email: "new@example.com", name: "New" });
    },
    valueOf: ({ fail }) => fail("constructor"),
  };
  await withServer({ ...COMMON, doc, handlers, rows: { User: users } }, async (post, state) => {
    const made = await post("/commands/constructor", {});
    assert.equal(made.status, 200, await made.clone().text());
    assert.deepEqual((await made.json()).data, {});
    assert.equal((await state()).rows.User.at(-1).constructor, null);
    assert.deepEqual((await (await post("/commands/toString", {})).json()).data, {});
    assert.equal((await post("/commands/valueOf", {})).status, 500);

    const sort_by = [{ field: "constructor", dir: "asc" }];
    const first = await (await post("/views/toString", { sort_by, limit: 2 })).json();
    assert.deepEqual(first.items, [{ name: "Bo", constructor: null }, { name: "Hanne", constructor: null }]);
    const second = await post("/views/toString", { sort_by, limit: 2, cursor: first.page_info.next_cursor });
    assert.equal(second.status, 200);

    const { checks } = await (await post("/caller", { checks: [{ command: "constructor" }, { command: "hasOwnProperty" }] })).json();
    assert.deepEqual(checks, [true, false]);
    const nobody = await post("/views/toString", {}, { id: HR, role: "hr", client: "constructor" });
    assert.equal(nobody.status, 401);
  });
});

test("a forbid that is unknown forbids: the row is hidden", async () => {
  const doc = loadApp("staff", "app");
  // "forbid.unknown-hides-the-row" in planner tests the same over HTTP.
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
  await withServer({ ...COMMON, doc, handlers: staff, rows }, async (post) => {
    // Hanne is HR, and a permit is true for all three rows. Only the forbid decides.
    const res = await post("/views/employee.list", { sort_by: [{ field: "name", dir: "asc" }] });
    assert.equal(res.status, 200, await res.clone().text());
    const { items } = await res.json();
    // "manager" is forbidden, "hr" is not, and for the title that is null nobody can tell: forbidden.
    assert.deepEqual(items.map((i) => i.name), ["hanne"]);
  });
});
