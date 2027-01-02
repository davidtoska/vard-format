// The documents in docs/patterns.md are valid, and do what the page says.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { validate } from "../src/index.js";
import { withServer } from "./reference/with-server.js";

const page = readFileSync(new URL("../docs/patterns.md", import.meta.url), "utf8");
const [support, setStatus, rooms] = [...page.matchAll(/```json\n([\s\S]*?)```/g)].map((m) =>
  JSON.parse(m[1].startsWith("{") ? m[1] : `{${m[1]}}`),
);
const oneCommand = { ...support, commands: setStatus };

const uuid = (n) => `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const NOW = "2026-06-15T10:00:00.000Z";
const system = { created_at: NOW, updated_at: NOW, version: 1 };
const [ANNA, BO] = [uuid(1), uuid(2)];
const users = [
  { ...system, id: ANNA, name: "Anna" },
  { ...system, id: BO, name: "Bo" },
];
/** "ok", or the status and code of the answer. */
const outcome = async (res) => (res.status === 200 ? "ok" : `${res.status} ${(await res.json()).code}`);
const checks = async (post, list, actor) => (await (await post("/caller", { checks: list }, actor)).json()).checks;

test("the documents on the page have no errors and no warnings", () => {
  for (const doc of [support, oneCommand, rooms]) assert.deepEqual(validate(doc), { valid: true, errors: [], warnings: [] });
});

const STATUSES = support.types.TicketStatus.values;
const ticket = (status, i) => ({ ...system, id: uuid(10 + i), created_by_id: ANNA, title: status, status });
const tickets = { User: users, Ticket: STATUSES.map(ticket) };
const agent = { id: ANNA, role: "agent", client: "web" };
const lead = { id: BO, role: "lead", client: "web" };
const idOf = (status) => uuid(10 + STATUSES.indexOf(status));

/** The table on the page: the command, from where, to where, and its error. */
const MOVES = [...page.matchAll(/^\| `(ticket\.\w+)`.*?\| (.+?) \| `(\w+)` \|$/gm)].map(([, command, from, to]) => ({
  command,
  from: [...from.matchAll(/\w+/g)].map(String),
  to,
  code: Object.keys(support.commands[command].errors)[0],
}));

test("one command for each move: the table on the page is what the service does", async () => {
  assert.deepEqual(MOVES.map((m) => m.command), Object.keys(support.commands));
  const handlers = Object.fromEntries(
    MOVES.map(({ command, to }) => [command, ({ tx, target }) => void tx.Ticket.update(target.id, { status: to })]),
  );
  for (const { command, from, to, code } of MOVES) {
    await withServer({ doc: support, handlers, rows: tickets, now: NOW, actor: lead }, async (post, state) => {
      const asked = await checks(post, STATUSES.map((s) => ({ command, input: { ticket_id: idOf(s) } })));
      assert.deepEqual(asked, STATUSES.map((s) => from.includes(s)), command);
      for (const s of STATUSES) {
        const expected = from.includes(s) ? "ok" : `409 ${code}`;
        assert.equal(await outcome(await post(`/commands/${command}`, { ticket_id: idOf(s) })), expected, `${command} from ${s}`);
      }
      const stored = Object.fromEntries((await state()).rows.Ticket.map((t) => [t.title, t.status]));
      assert.deepEqual(stored, Object.fromEntries(STATUSES.map((s) => [s, from.includes(s) ? to : s])));
    });
  }
  await withServer({ doc: support, handlers, rows: tickets, now: NOW, actor: agent }, async (post) => {
    assert.equal(await outcome(await post("/commands/ticket.reopen", { ticket_id: idOf("solved") })), "403 Forbidden");
    assert.equal(await outcome(await post("/commands/ticket.start", { ticket_id: idOf("new") })), "ok");
    assert.equal(await outcome(await post("/commands/ticket.start", { ticket_id: idOf("new") })), "409 CannotStart");
  });
});

test("one command for every move: it allows the same moves", async () => {
  const handlers = {
    "ticket.setStatus": ({ tx, input, target }) => void tx.Ticket.update(target.id, { status: input.status }),
  };
  for (const actor of [agent, lead]) {
    for (const from of STATUSES) {
      await withServer({ doc: oneCommand, handlers, rows: tickets, now: NOW, actor }, async (post) => {
        const allowed = (to) =>
          MOVES.some((m) => m.from.includes(from) && m.to === to && (m.command !== "ticket.reopen" || actor === lead));
        const input = (status) => ({ ticket_id: idOf(from), status });
        const asked = await checks(post, STATUSES.map((s) => ({ command: "ticket.setStatus", input: input(s) })));
        assert.deepEqual(asked, STATUSES.map(allowed), `${actor.role} from ${from}`);
        // The refused ones first, since the first that is allowed changes the ticket.
        for (const to of STATUSES.filter((s) => !allowed(s))) {
          assert.equal(await outcome(await post("/commands/ticket.setStatus", input(to))), "409 MoveNotAllowed");
        }
        const to = STATUSES.find(allowed);
        if (to) assert.equal(await outcome(await post("/commands/ticket.setStatus", input(to))), "ok");
      });
    }
  }
});

test("two bookings of a room do not overlap", async () => {
  const [ROOM, OTHER_ROOM, NINE, NOON] = [uuid(20), uuid(21), uuid(30), uuid(31)];
  const at = (time) => `2026-07-01T${time}:00.000Z`;
  const room = (id, name) => ({ ...system, id, created_by_id: ANNA, name, booked_at: null });
  const booking = (id, owner_id, from, to) => ({
    ...system,
    id,
    created_by_id: owner_id,
    room_id: ROOM,
    owner_id,
    starts_at: at(from),
    ends_at: at(to),
  });
  const rows = {
    User: users,
    Room: [room(ROOM, "Large"), room(OTHER_ROOM, "Small")],
    Booking: [booking(NINE, ANNA, "09:00", "10:00"), booking(NOON, BO, "12:00", "13:00")],
  };
  const handlers = {
    "booking.create": ({ tx, input, actor, now }) => {
      tx.Room.update(input.room_id, { booked_at: now });
      return { booking_id: tx.Booking.create({ ...input, owner_id: actor.id }) };
    },
    "booking.move": ({ tx, input, now }) => {
      tx.Room.update(input.room_id, { booked_at: now });
      tx.Booking.update(input.booking_id, { starts_at: input.starts_at, ends_at: input.ends_at });
    },
  };
  const anna = { id: ANNA, role: "member", client: "web" };
  await withServer({ doc: rooms, handlers, rows, now: NOW, actor: anna }, async (post, state) => {
    const create = (from, to, room_id = ROOM) => ["booking.create", { room_id, starts_at: at(from), ends_at: at(to) }];
    const move = (booking_id, from, to) => ["booking.move", { room_id: ROOM, booking_id, starts_at: at(from), ends_at: at(to) }];
    const steps = [
      // Bo's booking from 12 to 13, which Anna cannot see: over its start, its end, inside, around and the same.
      [create("11:30", "12:30"), "409 RoomTaken"],
      [create("12:30", "13:30"), "409 RoomTaken"],
      [create("12:15", "12:45"), "409 RoomTaken"],
      [create("11:00", "14:00"), "409 RoomTaken"],
      [create("12:00", "13:00"), "409 RoomTaken"],
      // Ends before it starts, inside the booking: both conditions are true, and the first by name is given.
      [create("12:45", "12:15"), "422 BadPeriod"],
      [create("12:30", "12:30"), "422 BadPeriod"],
      // From the end of one to the start of the other, and at the same time in another room.
      [create("10:00", "12:00"), "ok"],
      [create("12:00", "13:00", OTHER_ROOM), "ok"],
      // Anna's own from 9 to 10: over itself is fine, and over the next one is not.
      [move(NINE, "08:30", "09:30"), "ok"],
      [move(NINE, "09:30", "10:30"), "409 RoomTaken"],
      [move(NOON, "15:00", "16:00"), "403 Forbidden"],
    ];
    for (const [[command, input], expected] of steps) {
      const what = `${command} ${input.starts_at} to ${input.ends_at}`;
      assert.deepEqual(await checks(post, [{ command, input }]), [expected === "ok"], what);
      assert.equal(await outcome(await post(`/commands/${command}`, input)), expected, what);
    }
    const stored = (await state()).rows;
    assert.equal(stored.Booking.length, 4);
    // Every command that stored a booking has changed its room, which is what keeps two at once apart.
    assert.deepEqual(stored.Room.map((r) => [r.name, r.version, r.booked_at]).sort(), [["Large", 3, NOW], ["Small", 2, NOW]]);
  });
});
