# Introduction

This page builds a small vard/1 document piece by piece. It takes ten minutes, and afterwards the [standard](../spec/1-format.md) is easy to look things up in.

The service is for notes. People see their own notes, and notes that others have shared.

## 1. Who calls, and as what

```json
"clients": { "web": { "label": "Web", "auth": "session", "actor_kind": "user" } },
"roles": ["member", "admin"]
```

A **client** is a program that calls the service. A **role** is what a person has. Both matter: a command can be open to admins, but only from the web client.

## 2. The data, and who may read it

```json
"Note": {
  "fields": {
    "text": { "type": "string", "constraints": { "max_len": 2000 } },
    "shared": { "type": "bool", "default": false },
    "flagged": { "type": "bool", "default": false }
  },
  "visibility": {
    "row": {
      "permit": [
        { "op": "eq", "left": { "var": "row.created_by_id" }, "right": { "var": "actor.id" } },
        { "op": "eq", "left": { "var": "row.shared" }, "right": { "lit": true } }
      ],
      "forbid": []
    },
    "open": ["text", "shared"]
  }
}
```

- Every entity also has `id`, `created_at`, `updated_at`, `version` and `created_by_id`, without saying so.
- `row` says which notes a caller sees: their own **or** the shared ones. One true `permit` is enough, and one `forbid` that is not false stops it.
- `flagged` is not listed under `visibility`, so nobody can read it. Forgetting a field hides it. It never leaks it.

This is the only place that says who may read notes.

## 3. A way to read

```json
"note.list": { "from": "Note", "clients": ["web"], "fields": ["id", "version", "text"], "sort_by": ["text"] }
```

But `version` is not open, and the validator says `HIDDEN_FIELD`. A view cannot show more than the entity allows. Add `version` to `open`, and it works. The view needs no access rules of its own.

## 4. A way to change

```json
"note.edit": {
  "access": {
    "permit": [{ "op": "eq", "left": { "var": "target.created_by_id" }, "right": { "var": "actor.id" } }],
    "forbid": []
  },
  "clients": ["web"],
  "idempotency": "optional",
  "input": { "note_id": { "type": "uuid" }, "text": { "type": "string", "constraints": { "max_len": 2000 } } },
  "output": {},
  "errors": {},
  "target": { "entity": "Note", "by": "note_id", "check_version": true },
  "reads": [],
  "writes": { "Note": { "update": ["text"] } },
  "emits": []
}
```

- `target` finds the note from `note_id`. A note the caller cannot see is reported as not found.
- `access` then decides. Someone else's shared note can be read, but not edited.
- `check_version` stops two people from overwriting each other.
- `writes` is the whole list of what the command can change. Even if the code behind it has a mistake, it cannot set `flagged`.

What the command *does* is code, written by hand and called the handler. The document sets its limits.

## 5. The whole document

Every document also needs a `User`:

```json
{
  "format": "vard/1",
  "service": { "id": "notes", "name": "Notes", "version": "1.0.0" },
  "clients": { "web": { "label": "Web", "auth": "session", "actor_kind": "user" } },
  "roles": ["member", "admin"],
  "entities": {
    "User": {
      "track_creator": false,
      "fields": { "name": { "type": "string" } },
      "visibility": {
        "row": { "permit": [{ "op": "eq", "left": { "var": "row.id" }, "right": { "var": "actor.id" } }], "forbid": [] },
        "open": ["name"]
      }
    },
    "Note": {
      "fields": {
        "text": { "type": "string", "constraints": { "max_len": 2000 } },
        "shared": { "type": "bool", "default": false },
        "flagged": { "type": "bool", "default": false }
      },
      "visibility": {
        "row": {
          "permit": [
            { "op": "eq", "left": { "var": "row.created_by_id" }, "right": { "var": "actor.id" } },
            { "op": "eq", "left": { "var": "row.shared" }, "right": { "lit": true } }
          ],
          "forbid": []
        },
        "open": ["version", "text", "shared"]
      }
    }
  },
  "views": {
    "note.list": { "from": "Note", "clients": ["web"], "fields": ["id", "version", "text"], "sort_by": ["text"] }
  },
  "commands": {
    "note.edit": {
      "access": {
        "permit": [{ "op": "eq", "left": { "var": "target.created_by_id" }, "right": { "var": "actor.id" } }],
        "forbid": []
      },
      "clients": ["web"],
      "idempotency": "optional",
      "input": { "note_id": { "type": "uuid" }, "text": { "type": "string", "constraints": { "max_len": 2000 } } },
      "output": {},
      "errors": {},
      "target": { "entity": "Note", "by": "note_id", "check_version": true },
      "reads": [],
      "writes": { "Note": { "update": ["text"] } },
      "emits": []
    }
  }
}
```

## Next

- Writing this by hand is slow. [vard-spec](https://github.com/davidtoska/vard-spec) is a TypeScript language that gives the same document.
- Two rules that many applications need: [which status may follow which, and no overlap in time](patterns.md).
- To make a server from it, see [implementing](implementing.md).
- Larger examples: [`staff`](../conformance/apps/staff/app.json), with fields that only some may read, [`casework`](../conformance/apps/casework/app.json), with files, options and anonymous callers, and [`planner`](../conformance/apps/planner/app.json), with counts and sums, errors with a condition, and today.
