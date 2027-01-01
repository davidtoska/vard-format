# Conformance tests

These tests answer one question: does an implementation follow the standard? They do not depend on a language or a database.

| Folder | Tests | For |
|---|---|---|
| `apps/` | Requests over HTTP, and what must be stored afterwards | Generators and runtimes |
| `validation/` | Documents, and the errors they must give | Validators |

## Testing a generator

There are two small apps:

- **`staff`**: employees see their own salary, and only HR can change it. Tests reading, filters, pages, writes, versions, idempotency and types.
- **`casework`**: anyone can report a case, and photos are for those who work on it. Tests files, choice sets, anonymous callers, AI agents, invariants and deletion.

For each app:

1. Generate it from `apps/<app>/app.json`.
2. Write the handlers described in `apps/<app>/handlers.md`. Some of them do something wrong on purpose, to check that they are stopped.
3. Add the three test hooks below.
4. Start it, and run:

```sh
node conformance/run.js --url http://localhost:3000/{app}
```

`{app}` is replaced with `staff` and `casework`. If they run at different addresses, test them one at a time with `--app staff --url http://localhost:3001`. The exit code is 0 when everything passes, 1 when something fails or no test matched, and 2 when the command line is wrong. `--only file.` runs only the tests whose id contains the text, and `--json` prints every result.

An implementation can say that it *conforms to vard/1 as of version x.y.z* when every test in that version passes, for both apps. Say which database it was tested on.

### Test hooks

**These hooks open the whole database. They must only exist in the test build, never in production.**

**Who is calling.** Signing in is outside the standard, so the tests send the caller in a header. A request without it has no credentials.

```
Vard-Conformance-Actor: {"id":"00000000-0000-7000-8000-000000000001","role":"hr","client":"web"}
```

**`POST /_conformance/reset`** deletes everything, stores the rows in the body and answers `204`. It runs before each test.

- `now` is the time the service must use as `request.now` until the next reset.
- `rows` has all fields of all rows by entity, system fields included. A file is `{ "filename", "content_type", "content_base64" }`. Store the rows as they are, in an order that satisfies the references.
- `options` has the options, with `set` as the name of the choice set.

**`GET /_conformance/state`** answers with everything that is stored, without policies:

```json
{ "rows": { "Employee": [{ "id": "...", "salary": "50000.50" }] }, "events": [{ "name": "SalaryChanged", "payload": {} }] }
```

Every field is included, in canonical form. A file is `{ "filename", "content_type", "size" }`. Events are in the order they were emitted.

### The test files

`suite.json` can be read by a runner in any language:

- `names` are values that are inserted for `{{name}}`. A step can add more with `save`, which has a name and the place in the answer.
- `actors` are the callers, named by `as` in each step.
- `seed` is the body for `reset`. A test can have its own `now`.
- `tests` have an `id`, the part of the standard they check (`spec`), `steps`, and possibly `state`.

A step sends `json`, `text` or `base64` (filled with zero bytes up to `pad_to`) and expects a `status`, together with:

| Key | Meaning |
|---|---|
| `json`, `items`, `data` | The whole body, or that key in it. Must match **exactly**: a key that is not expected is an error |
| `code` | The body is an error with this code |
| `fields` | The `field` of each entry in `errors`, in any order |
| `not_in_body` | A text that must not be in the answer |
| `headers`, `base64` | Headers, and the content of a file |

`{ "$is": "uuid" }` matches any UUID, `text` any text that is not empty, and `any` everything. In `state`, `rows` lists only the fields to check, `count` the number of rows, and `events` all events.

## Testing a validator

Each case in `validation/cases.json` changes `validation/base.json` with a JSON Patch ([RFC 6902](https://www.rfc-editor.org/rfc/rfc6902)). `expect` is the finding it must give, or `null` for a valid document without findings. With `"more": true`, other findings may come in addition.

## Not covered

The tests do not cover ports, delivery of events after the transaction, two requests at the same time, how long idempotency keys are remembered, or how a service signs users in. They also do not cover the new `version` of a row after `set_null`, an event with a wrong payload, or a `forbid` that is unknown: no `forbid` in the two apps reads a value that can be `null`, so an implementation that lets an unknown `forbid` through passes every test. The standard still applies to these, and an implementation must test them itself.
