# 5. Rules for a valid document

A document is valid when it has no errors. Warnings point at something that is probably a mistake. Every finding has a `code` from this chapter and a `path`, a JSON Pointer ([RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)) to the place in the document. Messages are not part of the standard.

Each rule has at least one test in [`conformance/validation/cases.json`](../conformance/validation/cases.json).

## Structure

These follow from the JSON Schema. The other rules need a document with the right structure. While there are such errors, a validator may leave the other rules out, or check them for the parts of the document that have none. The validator in this repository leaves out a view or a command with such an error and checks the rest. With such an error anywhere else, it reports nothing more.

| Code | Error |
|---|---|
| `UNSUPPORTED_FORMAT` | `format` is not `vard/1` |
| `SCHEMA` | A key is missing, or a value has the wrong type or form |
| `UNKNOWN_KEY` | A key that is not part of the format |
| `INVALID_NAME` | A name does not follow the [naming rules](1-format.md#names) |

## Names

| Code | Error |
|---|---|
| `RESERVED_NAME` | A system field, the input `expected_version` or an [error code of the standard](4-http.md#errors) is declared |
| `NAME_COLLISION` | Two operations of the same kind would have the same name in code, an enum has the name of an entity, a relation has the name of a field or another relation, a choice set starts with the same `key` twice, or a total has the name of a field of the entity, a system field or an include there |

## Unknown names

| Code | Error: there is no such |
|---|---|
| `UNKNOWN_CHOICE_SET` | choice set |
| `UNKNOWN_CLIENT` | client |
| `UNKNOWN_ENTITY` | entity |
| `UNKNOWN_EVENT` | event |
| `UNKNOWN_FIELD` | field on the entity or the option, or field or total to sort groups by |
| `UNKNOWN_PORT` | port |
| `UNKNOWN_RELATION` | relation, or it leads to an option where rows are needed |
| `UNKNOWN_ROLE` | role |
| `UNKNOWN_TYPE` | type |
| `UNKNOWN_VARIABLE` | variable, or it is not available here. `request.today` needs a `time_zone` in `service`, also in a default |

## Clients and users

| Code | Error |
|---|---|
| `CLIENT_AUTH_MISMATCH` | Only one of `auth: "none"` and `actor_kind: "anonymous"` is used |
| `MISSING_USER` | There is no entity `User` |

## Fields and entities

| Code | Error |
|---|---|
| `INVALID_CONSTRAINT` | A constraint does not fit the type, or a lower limit is above the upper one |
| `INVALID_DEFAULT` | A default is not a valid value in canonical form, or the field cannot have one. Lists, `json`, `file`, references and options cannot. A variable is on another type than its own, or on an output, a payload or a port value |
| `INVALID_ON_DELETE` | `on_delete` without `references`, or `set_null` on a field that is not nullable |
| `INVALID_PATTERN` | `pattern` is not an I-Regexp |
| `INVALID_REFERENCE` | `references` or `choice_set` on a field that is not a `uuid`, on an entity field whose name does not end in `_id`, or both on one field |
| `INVALID_RELATION` | The `foreign_key` does not refer to this entity |
| `INVALID_TYPE_OPTIONS` | `scale` or `file` is missing or on the wrong type, `unit` is on something else than a number or has characters it cannot have, a list of `json` or `file`, a `file` as a view param, or a stored list with `nullable`, `unique`, `references` or `choice_set` |
| `REFERENCE_CYCLE` | Rows need each other before any of them can be created |
| `UNSORTABLE_FIELD` | A `json` or `file` field is unique, in an index or used for sorting, or a list is in an index or used for sorting |
| `VISIBILITY_CONFLICT` | A field is both in `open` and `fields`, or `id` is in one of them |

## Conditions

These hold in policies, in `where`, in invariants, and in the `when` of an error.

| Code | Error |
|---|---|
| `ALIAS_CONFLICT` | An alias is a variable root, or already in use |
| `CONSTANT_COMPARISON` | Both sides are fixed values |
| `INVALID_LITERAL` | A value does not fit the type it is compared with, or is not in canonical form |
| `INVALID_OPERATOR` | The operator does not work on the type, or a list is on the wrong side |
| `INVARIANT_EXISTS` | An invariant uses `exists` |
| `TYPE_MISMATCH` | Different types are compared, or a target's input has another type than its field |

## Views and commands

| Code | Error |
|---|---|
| `ANONYMOUS_FILE` | A command with a `file` input lists an anonymous client |
| `ERROR_STATUS_CONFLICT` | An error code has different statuses in different commands |
| `HIDDEN_FIELD` | A view returns, filters, sorts or follows a field that no one may read |
| `INVALID_LIMIT` | `default_limit` is above `max_limit`, or something that gives at most one row has a limit or `sort_by`: an include of one row, or a view or an include with `totals` and no `fields` |
| `INVALID_TARGET` | `by` is not a single, required input, `by` has `references` to another entity than the one `field` is the id of, `field` is not unique, or `check_version` is used without writing to the entity |
| `INVALID_TOTAL` | A view or an include with `totals` has in `fields` the `id`, a field that is not in `visibility.open`, or a `json`, `file` or list field. Or it sums something that is not an `int` or a `decimal`, or a list. Or it includes a relation to many rows, or one whose reference is not in `fields`. Or the `totals` are on an include of at most one row |
| `INVALID_WRITE` | `writes` has a system field, or `create` lacks a field that a new row needs |

## Warnings

| Code | Warning |
|---|---|
| `CLIENT_ALWAYS_DENIED` | A view or a command lists a client whose callers are never let through, whatever is stored and sent: no `permit` can be true for them, or some `forbid` cannot be false. For a view the policy is `visibility.row` of its entity, and for a command its `access`. Only what the client says about its callers is known: `actor.kind`, that `actor.id` and `actor.role` are `null` when the client is anonymous, and that `actor.id` is not `null` when it is not. A comparison with `null` is unknown whatever the other side is, so `row.owner_id = actor.id` is never true for an anonymous caller. Everything else, also `request.now`, `request.today` and `actor.role` of a caller that is not anonymous, can be anything. The view then answers `403 Forbidden` or an empty list, and the command is never run. Not given when `permit` is empty |
| `EMPTY_CLIENTS` | No client can use this |
| `EMPTY_PERMIT` | The policy lets nobody through |
| `EXISTS_ALWAYS_TRUE` | An `exists` in a policy follows relations to one row, such as a parent, and has a `where` that is true for every related row: it is `{ "lit": true }`, or only checks that fields that are never `null`, such as `id`, are not `null`. It then only asks whether a related row is stored, not whether the caller may read it |
| `NULLABLE_IN_FORBID` | A `forbid`, or a `when` of an error, compares a value that can be `null`, without an `is_null` check. Everyone is then denied, or the command stops with that error. An input with a `default` that is not `nullable` is never `null` |
| `OPTIONAL_PARAM_IN_FILTER` | A filter compares a param that can be missing, without an `is_null` check. No rows then match |
| `UNUSED_PARAM` | No `where` of the view or of its includes reads a param of the view. A caller who sends a valid value for it gets the same answer as one who does not. A value of the wrong type is still refused |
