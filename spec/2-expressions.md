# 2. Conditions and policies

A condition is a small tree of JSON objects. The language is closed: there are no functions and no way to add any.

| Node | Form |
|---|---|
| Fixed answer | `{ "lit": true }` or `{ "lit": false }` |
| All, any | `{ "op": "and", "args": [...] }`, `{ "op": "or", "args": [...] }` |
| Not | `{ "op": "not", "arg": ... }` |
| Null check | `{ "op": "is_null", "arg": { "var": "row.due_on" } }` |
| Comparison | `{ "op": "eq", "left": ..., "right": ... }` |
| Related rows | `{ "op": "exists", "root": ..., "relation": ..., "alias": ..., "where": ... }` |

The sides of a comparison are a variable, `{ "var": "row.status" }`, or a value, `{ "lit": "open" }`.

## Variables

| Root | Fields | Available in |
|---|---|---|
| `actor` | `id`, `role`, `kind` | everywhere except invariants |
| `request` | `now` | everywhere except invariants |
| `row` | the entity's fields | visibility, invariants, `where` |
| `param` | the view's params | `where` in the view and its includes |
| `input` | the command's input | command `access` |
| `target` | the target's fields | command `access` |
| an alias | the related entity's fields | inside its `exists` |

`actor.id` and `actor.role` are `null` for an anonymous caller. `actor.kind` is the `actor_kind` of the client.

`request.now` is a `timestamp`. An implementation **must** use one value for the whole request. A param or input that was left out is `null`, unless it has a `default`. The default is filled in before any condition reads it.

## Null

Conditions have three outcomes: true, false and unknown, as in SQL.

- A comparison where a side is `null` is unknown. This includes `neq`.
- `is_null` is always true or false.
- `not` unknown is unknown.
- `and` is false if any part is false, otherwise unknown if any part is unknown, otherwise true.
- `or` is true if any part is true, otherwise unknown if any part is unknown, otherwise false.
- `exists` is true if its `where` is true for at least one row, otherwise false.

A value cannot be compared with `null`. Use `is_null`.

## Comparisons

| Operator | Types |
|---|---|
| `eq`, `neq` | all except `json` and `file` |
| `lt`, `lte`, `gt`, `gte` | `int`, `float`, `decimal`, `date`, `timestamp`, `string`, `email` |
| `in` | as `eq`. The right side is a list |
| `contains`, `starts_with` | `string`, `email` |

Both sides **must** have the same type. `string`, `email` and roles count as the same type. Values are written in their [canonical form](1-format.md#types).

- `lt` and the others order texts by Unicode code point, whatever the language of the database.
- `contains` and `starts_with` ignore upper and lower case, using the Unicode lower case mapping without language rules: `Ø` matches `ø`. Every character stands for itself, so `%` and `_` are not wildcards. The empty text is in every text.
- `in` an empty list is false. It is unknown when the left side is `null`.

## Related rows

`exists` starts at `root` (`row`, `target` or an outer alias), follows `relation`, and gives the row it finds the name `alias` inside `where`. Several relations can be followed at once with dots: `"department.employees"`. Relations to options cannot be followed.

```json
{
  "op": "exists", "root": "row", "relation": "department.employees", "alias": "peer",
  "where": { "op": "eq", "left": { "var": "peer.user_id" }, "right": { "var": "actor.id" } }
}
```

In a policy, `exists` sees all rows and fields as they are stored. A policy must see what it decides on. In a view's `where` it only sees what the caller may read, see [filters](3-execution.md#filters).

So an `exists` in a policy never means "the caller may read the related row". The policies of the related entity are not applied. To follow them, repeat their conditions in the `where`. The validator warns about an `exists` in a policy that goes to one row, such as a parent, with a `where` that is true for every row, such as one that only checks that `id` is not `null`.

## Policies

A policy has two lists of conditions:

```json
{ "permit": [ ... ], "forbid": [ ... ] }
```

The answer is yes when **at least one** `permit` is true and **every** `forbid` is false. Everything else is no:

- An empty `permit` lets nobody through.
- An unknown `permit` does not permit.
- An unknown `forbid` forbids. A `forbid` that reads a nullable field usually needs an `is_null` check, and the validator warns about it.

### Never allowed

Some callers can be turned away without looking at any row. A policy *never allows* a caller when it cannot say yes whatever is stored. To decide this, evaluate the policy with every `is_null` and comparison that reads something other than `actor`, `request` and fixed values, and every `exists`, as if it could have any of the three outcomes, independently of each other. If no `permit` can be true, or some `forbid` cannot be false, the caller is never allowed.
