# Changelog

## 0.3.0 (2027-01-01)

What users reported after building on 0.2.0, in issues 1, 2 and 3. The format, the schema, the HTTP protocol and the 133 HTTP tests are the same. A valid document is still valid, and means the same.

- **New warning `CLIENT_ALWAYS_DENIED`:** a view or a command lists a client whose callers are never let through, whatever is stored and sent. The usual case is a view of the caller's own rows, or a command for a role, offered to a client with `auth: "none"`: `actor.id` and `actor.role` are `null` there, and a comparison with `null` is never true. It is also given when `actor.kind` of the client decides, such as a row rule that forbids agents on a view that lists an agent client. It is only given when it is certain: rows, params, input, target, `request.now` and the role of a caller that is not anonymous count as anything.
- **Errors in fewer rounds:** a view or a command with a mistake in its structure is left out, and the rules are checked for the rest of the document. Before, one misspelt key anywhere hid every other finding. A mistake in the structure anywhere else still stops the rules, since entities, clients, types and the rest are referred to, and leaving one out would give errors that only follow from the first. Chapter 5 now says that a validator may do either.
- **Messages** (the codes and paths are the same):
  - A name that does not exist is answered with the names that do: the fields of the entity or the option, the entities, clients, roles, types, choice sets, events, ports, relations, and the fields of a variable or an input. This holds for all the `UNKNOWN_` codes, and for `INVALID_TARGET`.
  - "Did you mean" is also given when the name has the same words as exactly one of them, such as `weight` for `weight_kg`.
  - `INVALID_NAME` for a path such as `owner.name` in the `sort_by` or `fields` of a view or an include says that rows are sorted by, and list, fields of their own entity only. It no longer suggests `owner_name`, which does not exist.
  - `INVALID_LIMIT` says which limit was not written and what it then is: `default_limit` is 25, and `max_limit` is 100.
  - `OPTIONAL_PARAM_IN_FILTER` and `NULLABLE_IN_FORBID` say what to write.
- 122 documents for testing validators, up from 112: one for `INVALID_NAME` in `sort_by`, and nine for the new warning, of which four must give nothing. The case "a file from an anonymous client" now also opens the access of its command, since a command for those who are signed in, offered to an anonymous client, is a finding of its own.
- **Not covered by the HTTP tests, and now said so:** a `forbid` that is unknown. No `forbid` in the two apps reads a value that can be `null`, so an implementation that lets an unknown `forbid` through passes all 133 tests. A test for it needs a change to an app, which waits for a person to decide. The server in `test/reference` is now tested for it with a document of its own. The same holds for `set_null`: no command in the two apps deletes a row that such a field refers to.
- The guide for implementing has a section for an AI, and for a person, that writes a generator or a runtime: when the standard is in the way, open an issue, and do not work around it in silence.
- `conformance/README.md` gives all three exit codes of `run.js`.

### Open questions before 1.0.0

The questions under 0.2.0 and 0.1.0 are still open. New ones:

- **The same caller of a file:** does it also mean the same client? A file must be "uploaded by the same caller", and the text does not say whether that is `actor.id` alone, or the client and `actor.id` as for an idempotency key.
- **Lower case in `contains`:** is it the simple or the full Unicode mapping? They differ for a few characters: a `Σ` at the end of a word becomes `ς` in the full mapping and `σ` in the simple one, so two implementations can answer differently.
- **A repeated request and access:** should a request that repeats an idempotency key be answered before the target and `access` are checked again? Earlier use of the key is step 4, and the target and `access` are steps 5 and 6, so a caller who has lost access since still gets the first answer.
- **A body that is almost JSON:** what does a body with invalid UTF-8, or with the same key twice, give? The text says that a body that is not a JSON object is `400 BadRequest`, and many parsers accept both.
- **Dates and now:** should a `date` be comparable with the day of the request? `request.now` is a `timestamp` and there is no today, so a view of what is overdue must take the date as a param, and the client can send any date.
- **The `color` of an option:** should it have a form? It is a text or `null` and nothing more is said, so one client can store what another cannot show.
- **A role for a client that is not a person:** must a service or an agent have a role? A caller is a client, a `User` id and a role, and `actor.role` is only said to be `null` for an anonymous caller.
- **A view that never gives a row:** should it answer `403 Forbidden`? A view of the caller's own rows answers an anonymous caller with an empty list, since the check for [never allowed](spec/2-expressions.md#never-allowed) counts every comparison that reads the row as one that can be true, also when the other side is `actor.id` and that is `null`.

## 0.2.0 (2026-12-31)

Repairs after two large applications were built on 0.1.1. The format, the schema and the 133 HTTP tests are the same. A valid document is still valid, and means the same.

- **New warning `EXISTS_ALWAYS_TRUE`:** an `exists` in a policy that follows relations to one row, such as a parent, and whose `where` is true for every row, such as one that only checks that `id` is not `null`. In a policy, `exists` sees all stored rows, so such a rule does not mean "the caller may read the related row". Chapter 2 now says this in so many words.
- **`NULLABLE_IN_FORBID` no longer warns** about an input that has a `default` and is not `nullable`. Defaults are filled in before `access` is checked, so it is never `null`.
- **`set_null`:** the text now says that the row that loses its reference gets a new `version` and `updated_at`, once for each row. It already said that this counts as a change.
- **Event payloads:** the text now says that an event with a wrong payload is `500 InternalError`, like a wrong output.
- The server in `test/reference` follows both: it answered `422 ValidationError` for a wrong payload, and left `version` alone after `set_null`.
- 112 documents for testing validators, up from 104.
- The package now includes `docs/`, so the links from the README work after installing.
- The guide to the JavaScript package says more about `parseValue`, `suggestName` and relations to options.

vard-spec has the same version, as always.

### Open questions before 1.0.0

The four questions under 0.1.0 are still open. New ones:

- **Composite input:** should one typed command be able to take an order together with its lines?
- **Several roles:** an actor has one role. Should it be able to have more?
- **Default order:** should a view be able to name the order of its rows when the caller sends none?
- **Extension names:** may they contain a hyphen?
- **`invalidates` for options:** should `/options/{set}/create` and `/options/{set}/update` answer with it, as commands do?
- **Files in a browser:** how can an `<img>` fetch a file when signing in uses a header?
- **`null in []`:** is it false or unknown? The text says both: `in` an empty list is false, and `in` is unknown when the left side is `null`. The server in `test/reference` says unknown, and SQL says false.

## 0.1.1 (2026-12-30)

The format, the schema and the tests are the same as in 0.1.0.

- Documentation: an introduction, and guides for implementing, for the JavaScript package and for releasing.
- vard-format and vard-spec have the same version from now on, and are released together.
- The goal of freezing everything public is written down, and the lock also covers the types of the JavaScript package.

## 0.1.0 (2026-12-30)

The first draft of vard/1:

- The standard in text, and its JSON Schema.
- A validator without dependencies.
- 133 tests over HTTP that every implementation can run, and 104 documents for testing validators.

No generator has passed the HTTP tests yet. So far they have only been run against the in-memory server in `test/reference`.

### Open questions before 1.0.0

- **Limits on stored data:** they hold for everything that is stored, also what a handler writes. Is that right when an old row breaks a newer limit?
- **Upload address:** the standard has one, so that clients from different generators work together. Should it only be a recommendation?
- **`create` lists fields**, not only whether rows can be created. Otherwise a new employee could get any salary without the reviewer seeing it.
- **`actor_claims`**, such as the active organisation, waits for 1.1 unless the first real application shows that it is needed.
