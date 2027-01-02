# Changelog

## Unreleased

What users reported after building on 0.3.0, in issues 4 to 7, and what was left of issue 1. The format, the schema and the HTTP protocol are the same. A valid document is still valid, and means the same.

- **New warning `UNUSED_PARAM`:** a view has a param that no `where` reads, in the view or in its includes. A param has no other use, so a valid value for it changes no answer. A value of the wrong type is still refused.
- **Two new HTTP tests, 135 in all.** Both check what the text already said, and both need a new command with a handler, so an implementation must write two handlers more:
  - `delete.set-null` in `casework`, with the command `user.delete`: the rows that lose their reference get a new `version` and `updated_at`, once, also when two of their fields become `null`. The test first lets that user report a case, so one row has them as both owner and creator. The seeded rows are the same as in 0.3.0.
  - `error.wrong-event-payload-is-internal` in `staff`, with the command `probe.wrongPayload`: an event with a wrong payload is `500 InternalError`, and nothing is stored.
  - The server in `test/reference` has a fault for each, so the tests are known to notice.
- **Messages** (the codes and paths are the same):
  - `INVALID_CONSTRAINT` for `min` or `max` on a decimal field says what is wrong: more decimals than `scale`, too many digits, or not a decimal in a text.
  - `INVALID_OPERATOR` for a list where one value belongs says that the right side is a list, and what to write. Before, it named an operator that the author may not have written, as when a list of roles is given where one role goes.
  - `CONSTANT_COMPARISON` and `INVALID_LITERAL` say so when a fixed text looks like a variable that can be used at that place, or a path to a related row, such as `target.owner.name`: a field of a related row is read with `exists`. `CONSTANT_COMPARISON` then no longer advises a fixed answer, which would make the rule always yes or always no.
  - `SCHEMA` for a variable with such a path says the same, and no longer shows a regular expression.
  - `parseValue` names the place of a wrong value in a list: `Value 2 in the list: Must be an email address.`
- **Clearer text**, without new rules:
  - `auth` on a client: signing in is outside the format, so `session`, `bearer` and `api_key` say what the client is expected to use, and nothing in the standard depends on which it is. Only `none` has a meaning.
  - `allow_hidden`: a caller that `access` refuses gets `403` for a row that exists and `404` for one that does not, so the command tells whether an id exists.
  - Uploads: the row is not known at the upload, so a caller that `access` could allow for some row may upload. `access` is checked in full when the file is used.
  - An include of an option lists `key`, `label`, `color`, `sort_order` and `active`, and not `id`.
- Every export in `src/index.d.ts` has a comment, so an editor shows what it does. The types are the same.
- 125 documents for testing validators, up from 122. Eight of the old ones replaced the `where` of the base view and left its param unread. They now remove the param too, and give the one finding they did before.
- The lock has changed for the tests, the two apps and the comments in the types.

### Open questions before 1.0.0

The questions under 0.3.0, 0.2.0 and 0.1.0 are still open. New ones, from issues 4 to 7:

- **A `forbid` that is unknown, over HTTP:** should an app have one? The validator warns about every `forbid` that can be unknown, and the two apps must be without warnings, so a test needs an app with a warning, or a `forbid` written to get around it. It is still only tested on the server in `test/reference`.
- **Which input was wrong:** should `UniqueConflict`, `ReferenceViolation`, `ConstraintViolation` and `InvariantViolation` name the field or the rule in a key of their own, as `ValidationError` does in `errors`? A form cannot mark the field today.
- **`sort_by` without `dir` in a request:** is it ascending, or an error? The text only shows it with `dir`.
- **A caller who is no stored user:** what is the answer, for a view and for a command? The text says that `actor.id` is the `id` of a `User` row, and not what happens when it is not.
- **An include that is cut at its `limit`:** should the answer say that there are more rows?
- **A number for each row:** should a view be able to return how many rows a relation has, or a sum of a field?
- **Arithmetic:** should an invariant be able to say that a total is a quantity times a price?
- **Lists:** should a list have a limit on its number of values, and a rule against the same value twice? Should a stored field be able to be a list of short texts?
- **Roles as data:** where is the role of a user kept, and can a command refuse a user by their role?
- **Long texts:** should a field be able to say that its text has several lines?
- **Choice sets on a screen:** options are changed at addresses that are neither views nor commands, so a client that only knows views and commands cannot manage them.
- **A removed enum value:** what must a service do with rows that still hold it?
- **The input that finds the target:** an input cannot say which entity it refers to, so a document cannot show that `by` names an id of another entity than the target.
- **`conformance/runner.js`:** is it part of what is promised? It can be imported, and it has no types.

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
