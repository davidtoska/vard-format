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

The sides of a comparison are a variable, `{ "var": "row.status" }`, or a value, `{ "lit": "open" }`. A condition is used in a policy, in the `where` of a view or an include, in an invariant, and in the `when` of an [error](3-execution.md#errors-with-a-condition).

## Variables

| Root | Fields | Available in |
|---|---|---|
| `actor` | `id`, `role`, `kind` | everywhere except invariants |
| `request` | `now`, `today` | everywhere except invariants |
| `row` | the entity's fields | visibility, invariants, `where` |
| `param` | the view's params | `where` in the view and its includes |
| `input` | the command's input | command `access`, and the `when` of its errors |
| `target` | the target's fields | command `access`, and the `when` of its errors |
| an alias | the related entity's fields | inside its `exists` |

`actor.id` and `actor.role` are `null` for an anonymous caller. `actor.kind` is the `actor_kind` of the client.

`request.now` is a `timestamp`. An implementation **must** use one value for the whole request. A param or input that was left out is `null`, unless it has a `default`. The default is filled in before any condition reads it.

### Today

`request.today` is a `date`, the day of `request.now` in the [`time_zone`](1-format.md#time-zone) of the service. It can only be used when the service has one.

`{ "var": "request.today", "days": 14 }` is the day 14 days later in the calendar, whatever the clock does in between. `days` is a whole number from -36500 to 36500. It can be used in a comparison and in a [default](1-format.md#defaults), and no other variable can have it.

```json
{ "op": "lte", "left": { "var": "row.due_on" }, "right": { "var": "request.today", "days": 14 } }
```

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
- `contains` and `starts_with` ignore upper and lower case, using the simple lower case mapping of Unicode, one code point at a time and without language rules: `Ø` matches `ø`, `Σ` always becomes `σ`, and `İ` becomes `i`. Every character stands for itself, so `%` and `_` are not wildcards. The empty text is in every text.
- The right side of `in` is a list of values, or a variable that is a list. `in` is unknown when the left side is `null`, or when the right side is a variable that is `null`, also when the list is empty. Otherwise it is true when a value is equal, and false when none is.
- An enum has no order here, although rows are [sorted](3-execution.md#sorting) by it. A new value in the middle would change an access rule. Write `in` with the values.

## Related rows

`exists` starts at `root` (`row`, `target` or an outer alias), follows `relation`, and gives the row it finds the name `alias` inside `where`. Several relations can be followed at once with dots: `"department.employees"`. Relations to options cannot be followed.

```json
{
  "op": "exists", "root": "row", "relation": "department.employees", "alias": "peer",
  "where": { "op": "eq", "left": { "var": "peer.user_id" }, "right": { "var": "actor.id" } }
}
```

In a policy, and in the `when` of an error, `exists` sees all rows and fields as they are stored. A rule must see what it decides on. In a view's `where` it only sees what the caller may read, see [filters](3-execution.md#filters).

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

### What can still be yes

The same question can be asked when some values are known. Every comparison and `is_null` that reads a value that is not known can then have any of the three outcomes, independently of each other. So can every `exists` whose `root` is not known, or whose `where` reads a value that is not known. A policy *can say yes* when some `permit` can be true and every `forbid` can be false.

This is what a caller is told about a command [before running it](4-http.md#what-the-caller-can-use).
