# 1. The format

A vard/1 document is one JSON object that describes a backend: what data it has, who may read it, and what can change it. It contains no code and no SQL. Anything that can be worked out from the rest of the document is left out, and this chapter says how to work it out.

The JSON Schema in [`schema/vard-1.schema.json`](../schema/vard-1.schema.json) defines the structure. The rules it cannot express are in [chapter 5](5-rules.md). The words **must** and **may** are requirements on an implementation.

## Parts

| Key | Required | Content |
|---|---|---|
| `format` | yes | Always `"vard/1"`, also for later 1.x versions |
| `service` | yes | `id`, `name`, `version`, and optionally `description` and [`time_zone`](#time-zone) |
| `clients` | yes | The programs that call the service |
| `roles` | yes | The roles a caller can have |
| `types` | no | Enums: fixed lists of values that code depends on |
| `choice_sets` | no | Lists of options that users can change |
| `entities` | yes | Data, and who may read it |
| `views` | yes | Named reads |
| `commands` | yes | Named changes |
| `events` | no | What commands can announce |
| `ports` | no | Outside services that commands can call |
| `extensions` | no | Data for tools |

`description` is text for people. It never affects behaviour, and API clients may see it.

`extensions` has one key per tool. An implementation **must** behave the same whatever is in it. Unknown keys anywhere else make the document invalid.

### Time zone

`time_zone` in `service` is a name from the IANA time zone database, such as `"Europe/Oslo"`, or `"UTC"`. It decides which day it is, for [`request.today`](2-expressions.md#today), and is the same for every caller. A caller who chose the zone could choose the day. An implementation that does not know the name **must not** start.

## Names

| What | Form | Example |
|---|---|---|
| Fields, params, inputs, totals, relations, clients, roles, choice sets, the keys of options, invariants, extensions | `snake_case` | `due_date` |
| Entities, enum types, events, ports, error codes | `PascalCase` | `OrderLine` |
| Views and commands | `camelCase`, optionally after a group and one dot | `task.create`, `createTask` |
| Port methods | `camelCase` | `sendMail` |
| Enum values | letters, digits and `_`, starting with a letter | `in_progress`, `NOK` |

Names have at most 60 characters. Groups are recommended because they sort everything about tasks together, but they have no meaning of their own. Every name with the right form can be used, also one that means something in a programming language or a database, such as `constructor` or `order`. How names become tables, columns and types is up to the implementation. Two operations whose names differ only by the dot or by upper and lower case are not allowed, since they would become the same name in code.

## Clients

A client has a `label`, how it signs in (`auth`: `session`, `bearer`, `api_key` or `none`) and what kind of caller it is (`actor_kind`: `user`, `service`, `agent` or `anonymous`). `none` and `anonymous` always go together.

How a caller signs in is [outside the format](4-http.md#callers). So `session`, `bearer` and `api_key` say what the client is expected to use, and nothing in this standard depends on which of them it is. Only `none` has a meaning here: the callers from that client are anonymous.

Every view, command and choice set lists the clients that may use it. There is no default, so an AI agent never gets access because somebody forgot to exclude it.

## Types

| Type | In JSON | Canonical form |
|---|---|---|
| `uuid` | text | lower case |
| `string` | text | unchanged: not trimmed, not normalized |
| `int` | number | a whole number from −(2^53 − 1) to 2^53 − 1 |
| `float` | number | a finite 64-bit number |
| `decimal` | text | exactly `scale` decimals, see below |
| `bool` | `true` or `false` | |
| `date` | text | `2026-05-01`, see below |
| `timestamp` | text | UTC with milliseconds: `2026-05-01T08:00:00.000Z` |
| `email` | text | unchanged |
| `json` | any JSON value | |
| `file` | depends on the direction | see [Files](#files) |
| an enum name | text | one of its `values`, exactly |

An implementation **must** accept every valid value, and store and return its canonical form. It **must not** convert between JSON types: `"1"` is not an `int`.

- A `uuid` may be of any version.
- A `timestamp` in a request is an RFC 3339 time with a time zone. Digits after the milliseconds are cut off. Leap seconds are not accepted.
- An `email` has one `@` with something on both sides, no white space, and at most 254 characters.
- A text **must not** contain U+0000 or half of a surrogate pair.

### Decimal

A `decimal` is an exact number for amounts, rates and hours. The field **must** have `scale`, the number of decimals from 1 to 12. A value has at most 18 digits in total, counting all the decimals.

It is a text in JSON, because many JSON parsers read numbers as floats: `"-12.50"`. A request may have fewer decimals than `scale` but not more, and nothing is rounded. Leading zeros, `+` and exponents are not allowed. The canonical form of zero has no minus sign.

Decimals compare as numbers: `"9.00"` is less than `"10.00"`.

### Date

A `date` is a day in the calendar, such as a birthday or a due date. It has no time and no time zone. An implementation **must not** turn it into a moment in time, since the day could then change with the time zone of the server.

### Text length

The length of a text is its number of Unicode code points. `"😀"` has length 1.

## Fields

Entity fields can have:

| Key | Meaning |
|---|---|
| `type` | Required |
| `nullable` | May be `null`. Default `false` |
| `unique` | No two rows have the same value. Several rows may have `null` |
| `array` | The field is a list of values, see [stored lists](#stored-lists) |
| `default` | The value of a new row when the command gives none, see [defaults](#defaults) |
| `constraints` | See below |
| `scale` | For `decimal` |
| `unit` | For `int`, `float` and `decimal`: what the number is counted in, such as `"NOK"`, `"%"` or `"kg"`. 1 to 20 characters, without white space at the ends, and without control and format characters |
| `file` | For `file` |
| `references` | The entity this `uuid` refers to. The name must end in `_id` |
| `on_delete` | What happens when the row it refers to is deleted: `restrict` (default), `cascade` or `set_null` |
| `choice_set` | The choice set this `uuid` is an option from. The name must end in `_id` |

Params, inputs, outputs, event payloads and port values have the same keys, except `unique` and `on_delete`. They can also have:

- `optional`: the key may be left out. A field with a `default` may also be left out, and then gets the default.
- `array`: the value is a list of at most 1000 values that are not `null`.

`optional` and `nullable` are different. A missing key says nothing about the value, while `null` is a value.

`references` and `choice_set` are also for params, inputs, outputs, payloads and port values. There, `references` says which entity the `uuid` is the id of, and the name need not end in `_id`. A value that is the id of no such row is not refused for that reason. It is refused when it is stored in a field with `references`.

`unit` is for those who read the number. It is not part of the value, is the same in every language, and is never sent, checked or converted. The characters that it cannot have are those of the Unicode categories Cc, Cf, Cs, Zl and Zp: they are not seen, and can turn the text around them. Two numbers with different units are compared as numbers. When the unit differs from row to row, such as a price in the currency of the customer, it is a field of its own beside the number. A [sum](3-execution.md#totals) has the unit of its field, and a count has none.

### Defaults

A `default` is a fixed value, or one of these:

| `default` | On | Value |
|---|---|---|
| `{ "var": "request.today" }` | `date` | [The day of the request](2-expressions.md#today) |
| `{ "var": "request.today", "days": 14 }` | `date` | The day 14 days later |
| `{ "var": "request.now" }` | `timestamp` | The time of the request |

Only entity fields, params and inputs can have a variable as the default. It is filled in when a fixed value would be: in a param or an input before any condition reads it, and in a new row when the handler does not set the field.

### Stored lists

An entity field with `"array": true` is a list. It can have every type except `json` and `file`. It has at most 1000 values, and none of them is `null`.

- It cannot be `nullable` or `unique`, or have a `default`, `references` or `choice_set`. A list of references is an entity of its own, with one row for each value.
- A new row whose handler does not set it gets an empty list. `create` in `writes` need not name it.
- `constraints` hold for each value. The order is kept, and the same value may come twice.
- A change replaces the whole list.
- It cannot be in an index, in `sort_by` or in `totals`.

A filter asks whether a list has a value with [`in`](2-expressions.md#comparisons), with the list on the right.

## Constraints

| Key | For | Meaning |
|---|---|---|
| `min_len`, `max_len` | `string`, `email` | Limits on the [length](#text-length) |
| `pattern` | `string`, `email` | An I-Regexp that the whole value must match |
| `min`, `max` | `int`, `float`, `decimal` | Limits on the value, both included. A text for `decimal` |

`pattern` is an I-Regexp ([RFC 9485](https://www.rfc-editor.org/rfc/rfc9485)), the part of regular expressions that all common engines agree on. It always matches the whole value, so `^` and `$` are neither needed nor allowed. Write `[0-9]` for `\d` and `[A-Za-z0-9_]` for `\w`.

Constraints on an entity field hold for everything that is stored, not only for input. See [limits on stored data](3-execution.md#limits-on-stored-data).

## Entities

### System fields

Every entity has these fields. They **must not** be declared, and a command cannot write them.

| Field | Type | Value |
|---|---|---|
| `id` | `uuid`, unique | Set when the row is created |
| `created_at` | `timestamp` | Set when the row is created |
| `updated_at` | `timestamp` | Set at every change |
| `version` | `int` | 1 for a new row, then one more for every change |
| `created_by_id` | `uuid`, nullable, references `User` with `set_null` | The caller who created the row, or `null` if anonymous |

`"track_creator": false` leaves out `created_by_id`.

### User

There **must** be an entity named `User`. For every caller that is not anonymous, `actor.id` is the `id` of a `User` row. This also holds for services and AI agents. Every such caller has a role too. How users sign in, and where their role is kept, is outside the format. An `id` that is no stored `User` gives [`401 Unauthorized`](4-http.md#callers).

### Relations

A field `<name>_id` with `references` or `choice_set` gives the relation `<name>`. `owner_id` gives `owner`, and `created_by_id` gives `created_by`.

The other direction is declared under `relations`, with a `target` entity and the `foreign_key` on it that refers back:

```json
"relations": { "photos": { "target": "CasePhoto", "foreign_key": "case_id" } }
```

### Indexes and invariants

`indexes` are hints about speed, except that `"unique": true` is a rule: no two rows have the same combination of values. Rows with `null` in one of the fields are not compared.

`invariants` are named conditions on one row. A row that makes one false cannot be stored.

### Visibility

`visibility` is the only place that says who may read data.

- `row`: a [policy](2-expressions.md#policies) for which rows a caller sees.
- `open`: the fields that everyone who sees the row may read.
- `fields`: fields with a policy of their own, on top of `row`.

A field in neither is hidden from everyone, and no view can use it. `id` is always readable for those who see the row, and is never listed.

## Views

| Key | Meaning |
|---|---|
| `from` | The entity |
| `clients` | Who may use it |
| `params` | Values the caller can send |
| `where` | A condition on the rows |
| `fields` | The fields to return. Empty only together with `totals` |
| `totals` | Counts and sums. Rows with the same values in `fields` then become one, see [totals](3-execution.md#totals) |
| `include` | Related rows to return, by relation name |
| `sort_by` | The fields and totals a caller may sort by |
| `count` | `true` lets callers ask for the number of rows |
| `default_limit`, `max_limit` | Rows per page. Default 25 and 100 |

An include has `fields`, and may have `where` and further `include`. For a relation declared under `relations` it may also have `totals`, `sort_by` and `limit` (default 50). The fields of an option are `key`, `label`, `color`, `sort_order` and `active`.

`totals` gives each total a name, and says how it is made:

```json
"deal.pipeline": {
  "from": "Deal", "clients": ["web"], "fields": ["stage"],
  "totals": { "deals": { "op": "count" }, "value": { "op": "sum", "field": "amount" } }
}
```

A view has no access rules. It can narrow what a caller sees, but never widen it.

## Commands

| Key | Meaning |
|---|---|
| `access` | A policy for who may run it |
| `clients` | Who may use it |
| `idempotency` | `none`, `optional` or `required`, see [idempotency](3-execution.md#idempotency) |
| `input`, `output` | Fields |
| `errors` | The command's own error codes, each with an HTTP status, or with a status and the condition that gives it |
| `target` | The row the command is about |
| `reads` | Entities the handler may read |
| `writes` | What the handler may change |
| `emits` | Events the handler may emit |
| `uses_ports` | Ports the handler may call |

What the command does is written in code, called the *handler*. The format does not describe it, but limits it.

`target` has the `entity`, and `by`, the input that finds the row. `field` is the field it is compared with, `id` unless another unique field is named. `check_version: true` adds the required input `expected_version`. `allow_hidden: true` lets the caller act on a row that they cannot read.

The status of an error is from 400 to 499. It can also be 502, 503 or 504, for an [outside service](3-execution.md#errors-for-outside-services) that the handler calls and that fails. No other status above 499 can be used.

An error with a condition is written `{ "status": 409, "when": ... }`. The service then [stops the command](3-execution.md#errors-with-a-condition) with that code itself, before the handler:

```json
"errors": {
  "NotDraft": {
    "status": 409,
    "when": { "op": "neq", "left": { "var": "target.status" }, "right": { "lit": "draft" } }
  },
  "OverBudget": 409
}
```

The status of an error with a condition is from 400 to 499. The service decides such an error before the handler has called anything, so it cannot know that an outside service is down.

`writes` lists, for each entity, the fields a new row may be given (`create`), the fields that may be changed (`update`), and whether rows may be deleted (`"delete": true`):

```json
"writes": { "Employee": { "update": ["phone"] } }
```

Reading a field never gives permission to change it. The list is what a person reviews to know who can change a salary.

## Files

A `file` field, both on an entity and in an input, **must** say what it accepts:

```json
"image": { "type": "file", "file": { "accept": ["image/jpeg", "image/png"], "max_bytes": 5000000 } }
```

`accept` lists media types without parameters. `*/*` accepts every type. In a command input the value is the id of an uploaded file. In a view it is an object with `filename`, `content_type` and `size`. An output, event or param cannot return the content of a file.

Several files on one row are modelled as rows of their own, so that each can have its own rules.

Where files are stored, thumbnails, virus scanning and clean-up are outside the format.

## Choice sets

A choice set is a list of options that people with a role in `managed_by_roles` can change while the service runs. `clients` lists who may use the [endpoints](4-http.md#options). Use an enum instead when code depends on the value.

`options` lists the options that the set starts with. Each has a `key`, a `label` of 1 to 200 characters, and optionally a `color`, which is `#` and six hexadecimal digits:

```json
"category": {
  "clients": ["web"], "managed_by_roles": ["admin"],
  "options": [{ "key": "road", "label": "Road" }, { "key": "water", "label": "Water", "color": "#0a66c2" }]
}
```

Before the service answers its first request, each of these whose `key` is not in the set is added, with its place in the list, from 0, as `sort_order`. This gives one option for each key, also when several copies of the service start at once. An option that is there is never changed, also when it is renamed or archived. An option that is removed from the document stays.

An option has `id`, `key`, `label`, `color`, `sort_order` and `active`. An [include](#views) of an option lists any of the last five. Its `id` is the value of the field that refers to it. Options are archived, not deleted, so old rows can still show them.
