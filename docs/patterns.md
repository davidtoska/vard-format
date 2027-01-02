# Rules about status and time

Two rules that many applications need, each as a full document: which status may follow which, and that two bookings may not overlap. Both are written as an [error with a condition](../spec/3-execution.md#errors-with-a-condition), so the service checks them before the handler, whoever wrote the handler. `npm test` validates the documents on this page and runs them.

## Which status may follow which

A ticket is `new`, then `in_progress`, and then `solved`. It can wait for the customer on the way, and a solved ticket can be opened again by a lead.

| Command | From | To |
|---|---|---|
| `ticket.start` | `new`, `waiting` | `in_progress` |
| `ticket.wait` | `in_progress` | `waiting` |
| `ticket.solve` | `in_progress`, `waiting` | `solved` |
| `ticket.reopen`, only for a lead | `solved` | `in_progress` |

Each move is a command, and its error says from where it cannot be made:

```json
{
  "format": "vard/1",
  "service": { "id": "support", "name": "Support", "version": "1.0.0" },
  "clients": { "web": { "label": "Web", "auth": "session", "actor_kind": "user" } },
  "roles": ["agent", "lead"],
  "types": { "TicketStatus": { "values": ["new", "in_progress", "waiting", "solved"] } },
  "entities": {
    "User": {
      "track_creator": false,
      "fields": { "name": { "type": "string" } },
      "visibility": {
        "row": { "permit": [{ "op": "in", "left": { "var": "actor.role" }, "right": { "lit": ["agent", "lead"] } }], "forbid": [] },
        "open": ["name"]
      }
    },
    "Ticket": {
      "fields": {
        "title": { "type": "string", "constraints": { "min_len": 1, "max_len": 100 } },
        "status": { "type": "TicketStatus", "default": "new" }
      },
      "visibility": {
        "row": { "permit": [{ "op": "in", "left": { "var": "actor.role" }, "right": { "lit": ["agent", "lead"] } }], "forbid": [] },
        "open": ["title", "status"]
      }
    }
  },
  "views": {
    "ticket.list": { "from": "Ticket", "clients": ["web"], "fields": ["id", "title", "status"], "sort_by": ["status"] }
  },
  "commands": {
    "ticket.start": {
      "access": { "permit": [{ "op": "in", "left": { "var": "actor.role" }, "right": { "lit": ["agent", "lead"] } }], "forbid": [] },
      "clients": ["web"],
      "idempotency": "optional",
      "input": { "ticket_id": { "type": "uuid", "references": "Ticket" } },
      "output": {},
      "errors": {
        "CannotStart": {
          "status": 409,
          "when": { "op": "not", "arg": { "op": "in", "left": { "var": "target.status" }, "right": { "lit": ["new", "waiting"] } } }
        }
      },
      "target": { "entity": "Ticket", "by": "ticket_id" },
      "reads": [],
      "writes": { "Ticket": { "update": ["status"] } },
      "emits": []
    },
    "ticket.wait": {
      "access": { "permit": [{ "op": "in", "left": { "var": "actor.role" }, "right": { "lit": ["agent", "lead"] } }], "forbid": [] },
      "clients": ["web"],
      "idempotency": "optional",
      "input": { "ticket_id": { "type": "uuid", "references": "Ticket" } },
      "output": {},
      "errors": {
        "CannotWait": {
          "status": 409,
          "when": { "op": "neq", "left": { "var": "target.status" }, "right": { "lit": "in_progress" } }
        }
      },
      "target": { "entity": "Ticket", "by": "ticket_id" },
      "reads": [],
      "writes": { "Ticket": { "update": ["status"] } },
      "emits": []
    },
    "ticket.solve": {
      "access": { "permit": [{ "op": "in", "left": { "var": "actor.role" }, "right": { "lit": ["agent", "lead"] } }], "forbid": [] },
      "clients": ["web"],
      "idempotency": "optional",
      "input": { "ticket_id": { "type": "uuid", "references": "Ticket" } },
      "output": {},
      "errors": {
        "CannotSolve": {
          "status": 409,
          "when": { "op": "not", "arg": { "op": "in", "left": { "var": "target.status" }, "right": { "lit": ["in_progress", "waiting"] } } }
        }
      },
      "target": { "entity": "Ticket", "by": "ticket_id" },
      "reads": [],
      "writes": { "Ticket": { "update": ["status"] } },
      "emits": []
    },
    "ticket.reopen": {
      "access": { "permit": [{ "op": "eq", "left": { "var": "actor.role" }, "right": { "lit": "lead" } }], "forbid": [] },
      "clients": ["web"],
      "idempotency": "optional",
      "input": { "ticket_id": { "type": "uuid", "references": "Ticket" } },
      "output": {},
      "errors": {
        "NotSolved": {
          "status": 409,
          "when": { "op": "neq", "left": { "var": "target.status" }, "right": { "lit": "solved" } }
        }
      },
      "target": { "entity": "Ticket", "by": "ticket_id" },
      "reads": [],
      "writes": { "Ticket": { "update": ["status"] } },
      "emits": []
    }
  }
}
```

- **The handler only sets the new status.** It has nothing to check.
- **Write from where the move can be made**, with `not` around it. A status that is added later then stops the move until somebody has decided otherwise.
- **Who may move is in `access`**, and from where is in the error. The user is then told `NotSolved`, and not that they lack access.
- **Two people who press Start at once:** the second one gets `CannotStart`, since the [target](../spec/3-execution.md#target) is protected until the first is done. `check_version` is not needed for this.
- **Buttons:** a client asks [`/caller`](../spec/4-http.md#what-the-caller-can-use) with the ticket, and leaves out the moves that answer `false`.

### One command for every move

When the screen has one field for the status, the command can take the new status as input. The condition then lists the pairs:

```json
"ticket.setStatus": {
  "access": { "permit": [{ "op": "in", "left": { "var": "actor.role" }, "right": { "lit": ["agent", "lead"] } }], "forbid": [] },
  "clients": ["web"],
  "idempotency": "optional",
  "input": { "ticket_id": { "type": "uuid", "references": "Ticket" }, "status": { "type": "TicketStatus" } },
  "output": {},
  "errors": {
    "MoveNotAllowed": {
      "status": 409,
      "when": {
        "op": "not",
        "arg": {
          "op": "or",
          "args": [
            { "op": "and", "args": [
              { "op": "in", "left": { "var": "target.status" }, "right": { "lit": ["new", "waiting"] } },
              { "op": "eq", "left": { "var": "input.status" }, "right": { "lit": "in_progress" } }
            ] },
            { "op": "and", "args": [
              { "op": "eq", "left": { "var": "target.status" }, "right": { "lit": "in_progress" } },
              { "op": "in", "left": { "var": "input.status" }, "right": { "lit": ["waiting", "solved"] } }
            ] },
            { "op": "and", "args": [
              { "op": "eq", "left": { "var": "target.status" }, "right": { "lit": "waiting" } },
              { "op": "eq", "left": { "var": "input.status" }, "right": { "lit": "solved" } }
            ] },
            { "op": "and", "args": [
              { "op": "eq", "left": { "var": "target.status" }, "right": { "lit": "solved" } },
              { "op": "eq", "left": { "var": "input.status" }, "right": { "lit": "in_progress" } },
              { "op": "eq", "left": { "var": "actor.role" }, "right": { "lit": "lead" } }
            ] }
          ]
        }
      }
    }
  },
  "target": { "entity": "Ticket", "by": "ticket_id" },
  "reads": [],
  "writes": { "Ticket": { "update": ["status"] } },
  "emits": []
}
```

A client can send one check to `/caller` for each status, and offer only those that answer `true`. Have either this command or one for each move, and not both: the same rule in two places will differ one day.

**What the format cannot say:** the rule belongs to the commands and not to the entity. Another command that has `status` in its `writes` is not held back by it. Look for the field in every `writes` when you review the document.

## Two bookings may not overlap

Two periods overlap when each starts before the other ends. With `lt` and `gt`, a booking can start at the moment another one ends.

The command must find the other bookings of the room, and `exists` can only start from the target. So the target is **the room**, and not the booking:

```json
{
  "format": "vard/1",
  "service": { "id": "rooms", "name": "Rooms", "version": "1.0.0" },
  "clients": { "web": { "label": "Web", "auth": "session", "actor_kind": "user" } },
  "roles": ["member"],
  "entities": {
    "User": {
      "track_creator": false,
      "fields": { "name": { "type": "string" } },
      "visibility": {
        "row": { "permit": [{ "op": "eq", "left": { "var": "actor.role" }, "right": { "lit": "member" } }], "forbid": [] },
        "open": ["name"]
      }
    },
    "Room": {
      "fields": {
        "name": { "type": "string", "unique": true, "constraints": { "min_len": 1, "max_len": 60 } },
        "booked_at": { "type": "timestamp", "nullable": true }
      },
      "relations": { "bookings": { "target": "Booking", "foreign_key": "room_id" } },
      "visibility": {
        "row": { "permit": [{ "op": "eq", "left": { "var": "actor.role" }, "right": { "lit": "member" } }], "forbid": [] },
        "open": ["name"]
      }
    },
    "Booking": {
      "fields": {
        "room_id": { "type": "uuid", "references": "Room", "on_delete": "restrict" },
        "owner_id": { "type": "uuid", "references": "User", "on_delete": "restrict" },
        "starts_at": { "type": "timestamp" },
        "ends_at": { "type": "timestamp" }
      },
      "invariants": {
        "ends_after_start": { "op": "gt", "left": { "var": "row.ends_at" }, "right": { "var": "row.starts_at" } }
      },
      "visibility": {
        "row": { "permit": [{ "op": "eq", "left": { "var": "row.owner_id" }, "right": { "var": "actor.id" } }], "forbid": [] },
        "open": ["room_id", "starts_at", "ends_at"]
      }
    }
  },
  "views": {
    "booking.mine": { "from": "Booking", "clients": ["web"], "fields": ["id", "room_id", "starts_at", "ends_at"], "sort_by": ["starts_at"] }
  },
  "commands": {
    "booking.create": {
      "access": { "permit": [{ "op": "eq", "left": { "var": "actor.role" }, "right": { "lit": "member" } }], "forbid": [] },
      "clients": ["web"],
      "idempotency": "optional",
      "input": {
        "room_id": { "type": "uuid", "references": "Room" },
        "starts_at": { "type": "timestamp" },
        "ends_at": { "type": "timestamp" }
      },
      "output": { "booking_id": { "type": "uuid", "references": "Booking" } },
      "errors": {
        "BadPeriod": {
          "status": 422,
          "when": { "op": "lte", "left": { "var": "input.ends_at" }, "right": { "var": "input.starts_at" } }
        },
        "RoomTaken": {
          "status": 409,
          "when": {
            "op": "exists", "root": "target", "relation": "bookings", "alias": "other",
            "where": {
              "op": "and",
              "args": [
                { "op": "lt", "left": { "var": "other.starts_at" }, "right": { "var": "input.ends_at" } },
                { "op": "gt", "left": { "var": "other.ends_at" }, "right": { "var": "input.starts_at" } }
              ]
            }
          }
        }
      },
      "target": { "entity": "Room", "by": "room_id" },
      "reads": [],
      "writes": {
        "Booking": { "create": ["room_id", "owner_id", "starts_at", "ends_at"] },
        "Room": { "update": ["booked_at"] }
      },
      "emits": []
    },
    "booking.move": {
      "access": {
        "permit": [
          {
            "op": "exists", "root": "target", "relation": "bookings", "alias": "mine",
            "where": {
              "op": "and",
              "args": [
                { "op": "eq", "left": { "var": "mine.id" }, "right": { "var": "input.booking_id" } },
                { "op": "eq", "left": { "var": "mine.owner_id" }, "right": { "var": "actor.id" } }
              ]
            }
          }
        ],
        "forbid": []
      },
      "clients": ["web"],
      "idempotency": "optional",
      "input": {
        "room_id": { "type": "uuid", "references": "Room" },
        "booking_id": { "type": "uuid", "references": "Booking" },
        "starts_at": { "type": "timestamp" },
        "ends_at": { "type": "timestamp" }
      },
      "output": {},
      "errors": {
        "BadPeriod": {
          "status": 422,
          "when": { "op": "lte", "left": { "var": "input.ends_at" }, "right": { "var": "input.starts_at" } }
        },
        "RoomTaken": {
          "status": 409,
          "when": {
            "op": "exists", "root": "target", "relation": "bookings", "alias": "other",
            "where": {
              "op": "and",
              "args": [
                { "op": "neq", "left": { "var": "other.id" }, "right": { "var": "input.booking_id" } },
                { "op": "lt", "left": { "var": "other.starts_at" }, "right": { "var": "input.ends_at" } },
                { "op": "gt", "left": { "var": "other.ends_at" }, "right": { "var": "input.starts_at" } }
              ]
            }
          }
        }
      },
      "target": { "entity": "Room", "by": "room_id" },
      "reads": [],
      "writes": {
        "Booking": { "update": ["starts_at", "ends_at"] },
        "Room": { "update": ["booked_at"] }
      },
      "emits": []
    }
  }
}
```

- **The handlers** store the booking, and set `booked_at` of the room to the time of the request.
- **`exists` in a `when` sees every stored booking**, also those the caller cannot see. Here nobody sees the bookings of others, and `RoomTaken` is all they are told.
- **A booking is moved** with its own row left out, by `neq` on its `id`. Without that, it could not be moved by half an hour.
- **Both conditions can be true** when a period ends before it starts. `BadPeriod` is given, since it [comes first](../spec/3-execution.md#errors-with-a-condition) by name.
- **Before the form is sent**, `/caller` can be asked with the room and the period. It answers `false` when the room is taken.

### Two requests at once

`booked_at` is there for a reason. Two people who book the same free room at the same moment could both be let through: each `exists` is false, and neither row is there for the other to see. The standard protects the *target* until the transaction ends, and not the rows that an `exists` has looked at, or has not found.

So every command that stores a booking has the room as its target **and changes it**. Two such commands for the same room cannot both hold: the room that one of them checked may not be changed by the other before it is done. One of them waits and then sees the booking of the first, or it fails and stores nothing. It costs that bookings of one room are stored one at a time, and that somebody who edits the room with `check_version` may get `VersionConflict`.

### What the format cannot say

- **That no two rows of an entity overlap.** The rule belongs to the commands. Each one that stores a booking must have it, and it does not hold for rows that are stored in other ways, such as an import. An [invariant](../spec/1-format.md#indexes-and-invariants) sees only its own row, and a unique index only finds equal values.
- **That the handler changes the room.** `writes` lets it, and does not demand it. Without that change, the rule holds for requests that come one after another, and is not certain for two at once.
- **That several bookings from one command do not overlap each other.** The condition is decided before the handler stores the first. Such a command must check its own rows in the handler.
- **Moving a booking to another room.** The new room is then the target, and `access` cannot follow the booking from there to see whose it is. Delete it and book the other room, or check the owner in the handler.
