# Implementing vard/1

For those who make a generator or a server, in any language. The [standard](../spec/1-format.md) has the rules. This page has the order that works, and the mistakes that are easy to make.

## What you need

| | From |
|---|---|
| The rules | [`spec/`](../spec/1-format.md) |
| The JSON Schema | [`schema/vard-1.schema.json`](../schema/vard-1.schema.json) |
| Test documents for a validator | [`conformance/validation`](../conformance/README.md#testing-a-validator) |
| Tests over HTTP | [`conformance/apps`](../conformance/README.md#testing-a-generator) |

In JavaScript, install the package. In other languages, fetch the files from a version tag, so that they never change under you:

```text
https://raw.githubusercontent.com/davidtoska/vard-format/v0.4.0/schema/vard-1.schema.json
```

The HTTP tests need Node.js where they run, but not where your server runs. The [test files](../conformance/README.md#the-test-files) are JSON, so you can also write a runner in your own language.

## Check the document first

Never generate from a document that is not valid. The JSON Schema finds only mistakes in the structure. The rules in [chapter 5](../spec/5-rules.md) find a view that shows a hidden field, or a policy that compares a date with a number.

The easy way is to run the [JavaScript validator](validator.md) as a build step, whatever language you generate. If you write your own, it must give the expected finding for every case in `conformance/validation`.

## A good order

Each step can be tested alone with `--only` and the start of a test id.

1. **The test hooks** `reset` and `state`. Nothing can be tested without them.
2. **Tables**, with system fields, defaults, unique fields, references and invariants.
3. **Views:** rows, then fields, then filters, sorting and pages, then includes.
4. **Commands:** the eleven [steps](../spec/3-execution.md#order-of-checks) in their order, with the transaction around steps 5 to 11.
5. **Write protection:** what the handler can touch.
6. **Idempotency.**
7. **Options, then files.**
8. **Today**, in conditions and defaults, with the time zone of the service.
9. **Errors with a condition, then `/caller`.** Both need the conditions of a command, and `/caller` also needs to know [what can still be yes](../spec/2-expressions.md#what-can-still-be-yes) when some values are not known.
10. **Totals.**

The apps `staff` and `casework` cover steps 1 to 7, and `planner` the rest.

## Easy to get wrong

- **Filtering on hidden fields.** A filter must see a field the caller cannot read as `null`. Otherwise a salary can be found by trying `min_salary` until the row disappears. The same goes for sorting and cursors.
- **Unknown is not false.** `row.owner_id != actor.id` is unknown when the owner is `null`, and an unknown `forbid` forbids. Languages without three outcomes need their own evaluation. SQL has it, but remember that `WHERE NOT (unknown)` also drops the row. An unknown `when` of an error stops the command too, and takes its place in the order of the codes as one that is true: evaluate every `when` before you choose the code. A mistake here gives more access, not less.
- **The order of the checks.** If the version is checked before access, `409` tells a stranger that the row exists.
- **A missing row and a hidden row** must give exactly the same answer, down to the text. With `allow_hidden` they do not: a caller that `access` refuses gets `403` for a row that exists and `404` for one that does not.
- **Not known is not `null`.** In `/caller`, an input that was not sent can be anything. Taking it as `null` makes its comparisons unknown, and the button is gone from the screen. One way is to compile each condition to two questions, *can it be true* and *can it be false*. A comparison that reads something not known answers yes to both. An `and` can be true when all its parts can, and false when one of them can. An `or` is the opposite, and `not` swaps the two questions.
- **`/caller` and `allow_hidden`.** A hidden row and a missing one must give the same answer, and the answer must not come from reading the hidden row.
- **Names in errors.** A database says which column broke a unique index. Only an input that the caller sent may be named, and the name of an invariant never. When a deletion is stopped, the field that stops it can have the name of the input, and must still not be named.
- **Left out and `null` are different** in answers. A field the caller cannot read has no key at all.
- **Comparing text.** `lt` and `gt` use code points, but many databases sort by language. `contains` must treat `%` and `_` as ordinary characters.
- **Dates.** A `date` that passes through a time zone can end up on the wrong day.
- **Days after today.** Add them to the date, never as hours to the time: a day has 23 or 25 hours twice a year.
- **A default that is today, and a repeated request.** Compare the inputs before such a default is filled in. Otherwise a retry after midnight is refused, and the client sends the command once more with a new key.
- **Decimals.** Never pass them through a float. A sum can have more than 18 digits, also when it is sorted by and in a cursor.
- **`null` in a cursor.** A sum that is left out sorts as `null`, and so does a group without a value. In SQL a comparison with `null` is unknown, so the groups after such a cursor are easily lost.
- **Totals.** Visibility comes before counting, also for the row that a group includes: when the caller cannot see it, the include is `null`. A row whose reference the caller cannot read is not counted in an include. A sum with one value that cannot be read is left out, and not given for the rest. It is also left out when the rule of the field can never let the caller through, before looking at any row: zero would be a wrong answer. A rule that reads the row can let them through for some row, and then the sum of nothing is zero. When the database sorts `a` and `A` as equal, groups need a last order by code point, or a page can lose one.
- **The order of an enum** is the order of its `values`, also in an include, in groups and in a cursor.
- **A failure that is remembered.** Store the answer for an idempotency key in the transaction of the command, or only after it has succeeded. If a 503 for an outside service is given again for the same key, the client can never get through.
- **An include and a hidden reference.** A row whose reference the caller cannot read is left out of the list, also when the caller can see the row itself. Otherwise its place in the list tells what the reference is.
- **Lower case.** Many languages have only the full mapping: in JavaScript, `"ΟΔΟΣ".toLowerCase()` ends in `ς`, and `"İ"` becomes two code points. The standard uses the simple one.
- **`exists` in a policy** reads stored rows without the policies of the related entity. Only in a view's `where` does it see what the caller may read.
- **`set_null` is a change.** The row that loses its reference gets a new `version` and `updated_at`, once.
- **Mistakes by the handler are `500`.** A wrong output or event payload is not the caller's fault, so it is never `422`.
- **Write protection in types only.** The handler may be written in a way that gets around the types, so the check must also run.

## When the standard is in the way

This section is for an AI that writes a generator or a runtime, and for a person who does. It is a rule, not advice.

You **must** open an issue in [vard-format](https://github.com/davidtoska/vard-format/issues), and not work around it in silence, when you meet

- a mistake in the standard, the validator or the HTTP tests,
- a message that did not say what was wrong, or suggested something that does not exist,
- something an application needed and the format could not say,
- a place where the docs were wrong, or not enough.

Do not settle it in the generator or in the application and move on. What you learned is then lost, and another generator will settle it differently: the same document then gives two services.

How the issue is written:

- One issue for each round of work, with a heading for each finding. Look through the open issues first, and add a comment to one that already says it.
- Say the version, and how large the work was.
- Copy the message as it was printed, and the smallest document that gives it.
- Say what you needed to hear, or what you wanted to write. Do not decide the solution.
- Nothing from the application that is not needed: no names of people, no addresses, no keys and no data.
- An AI that cannot open an issue gives the same text to a person.

Nothing is changed in the standard because of one issue. They are gathered, and solved together.

## Saying that you conform

When every HTTP test in a version passes, for all three apps, you can say that your implementation *conforms to vard/1 as of version x.y.z*. Name the database. Some rules are [not covered](../conformance/README.md#not-covered) by the tests and must be checked in other ways.

If a test seems to disagree with the text, the text is right. Please report it.
