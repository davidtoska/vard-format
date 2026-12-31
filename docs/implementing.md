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
https://raw.githubusercontent.com/davidtoska/vard-format/v0.2.0/schema/vard-1.schema.json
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
4. **Commands:** the ten [steps](../spec/3-execution.md#order-of-checks) in their order, with the transaction around steps 5 to 10.
5. **Write protection:** what the handler can touch.
6. **Idempotency.**
7. **Options, then files.**

## Easy to get wrong

- **Filtering on hidden fields.** A filter must see a field the caller cannot read as `null`. Otherwise a salary can be found by trying `min_salary` until the row disappears. The same goes for sorting and cursors.
- **Unknown is not false.** `row.owner_id != actor.id` is unknown when the owner is `null`, and an unknown `forbid` forbids. Languages without three outcomes need their own evaluation. SQL has it, but remember that `WHERE NOT (unknown)` also drops the row.
- **The order of the checks.** If the version is checked before access, `409` tells a stranger that the row exists.
- **A missing row and a hidden row** must give exactly the same answer, down to the text.
- **Left out and `null` are different** in answers. A field the caller cannot read has no key at all.
- **Comparing text.** `lt` and `gt` use code points, but many databases sort by language. `contains` must treat `%` and `_` as ordinary characters.
- **Dates.** A `date` that passes through a time zone can end up on the wrong day.
- **Decimals.** Never pass them through a float.
- **`exists` in a policy** reads stored rows without the policies of the related entity. Only in a view's `where` does it see what the caller may read.
- **`set_null` is a change.** The row that loses its reference gets a new `version` and `updated_at`, once.
- **Mistakes by the handler are `500`.** A wrong output or event payload is not the caller's fault, so it is never `422`.
- **Write protection in types only.** The handler may be written in a way that gets around the types, so the check must also run.

## Saying that you conform

When every HTTP test in a version passes, for both apps, you can say that your implementation *conforms to vard/1 as of version x.y.z*. Name the database. Some rules are [not covered](../conformance/README.md#not-covered) by the tests and must be checked in other ways.

If a test seems to disagree with the text, the text is right. Please report it.
