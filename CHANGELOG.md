# Changelog

## 0.5.0 (2027-01-02)

What a second round of twenty applications showed. There is one new key, and every valid document is still valid. **One answer is another: a sum of a field that the caller can never read is left out, also when there are no rows.**

### Changed

- **A sum is never zero for a caller who can never read the field.** It was left out when there was a row behind it, and `0` or `0.00` when there was none. Zero says that the value is zero, and a sum that goes away when the first row comes tells that it came. *Never* is decided as for `403`, from the rule and the caller. Who can read the field on some row still gets zero when there are no rows. No published test gets another answer.
- **The text says what a row that is never seen does to a sum:** nothing. It is not counted and not summed, so the count is `0` and the sum zero.
- **The text says that the order of errors with a `when` is one for those that are true and those that are unknown:** the code that comes first by Unicode code point. It could be read as if one that is true goes first. A test now holds it.

### New in the format

- **`unit` on a field that is an `int`, a `float` or a `decimal`:** what the number is counted in, such as `"NOK"`, `"%"` or `"kg"`. It is for those who read the number, and is never part of the value. `INVALID_TYPE_OPTIONS` is given for a `unit` on another type, and for one with white space at its ends or characters that are not seen.

### Messages

The codes and paths are the same.

- `INVALID_TARGET` for `check_version` on a command that does not write to the entity says why, and what to do.
- `TYPE_MISMATCH` for two enums says that two enums are never the same type, also with values in common.

### New in the tests and the package

- `totalFields` gives a sum the `unit` of its field, and the type `FieldLike` names it.
- Documents for testing validators with a `unit`.
- **New HTTP tests, without a new handler.** In `planner`, `task.escalate` has a second error, `InProgress`, and the test is `when.unknown-and-true-are-one-order`. There, `Task` has the field `budget`, which only an admin can read, and there are the views `task.budget` and `project.budget`. The tests are `totals.never-readable-sum-left-out` and `totals.never-readable-sum-in-an-include`. In `staff`, `Employee` has the relation `payslips`, and there is the view `employee.pay`. The test is `totals.rows-never-seen-are-none`. Older tests that list every view now list these too.

## 0.4.0 (2027-01-02)

What twenty applications needed and the format could not say, and an answer to every open question. The format has new keys, and the HTTP protocol a new address. Every valid document is still valid, and **one thing means something else: rows sorted by an enum come in another order.**

### Changed

- **An enum sorts in the order its `values` are declared,** and no longer as text, in views, includes and groups. The old order was alphabetical in code words that no user sees: urgent, normal, low, high. Only the order of rows changes. Which rows, which fields and who sees them stay the same. No view in the two old test apps sorts by an enum, so no published test changes. This can only be done before 1.0.0.
- **The answer for a row that breaks a rule no longer names other fields.** `UniqueConflict`, `ReferenceViolation` and `ConstraintViolation` name the inputs that were sent, in `errors`, and nothing else anywhere, also not in `detail`. `InvariantViolation` does not say which invariant it was.
- **A caller whose `id` is no stored `User`** gets `401 Unauthorized` everywhere.
- **`null` in an empty list is unknown.** The text said both. `CLIENT_ALWAYS_DENIED` counts on it, so it can be given for a few more documents with `not` around such an `in`.
- **A row whose reference the caller cannot read is not in the list of an include,** and is not counted in its totals, also when the caller can see the row itself. Its place in the list would tell what the reference is. The text did not say it.
- **An implementation may let a handler read the options of the choice sets.** Options are not an entity, so `reads` cannot name them, and the text did not say whether it was allowed.
- **A cursor holds the value of an enum and not its place,** so that a new value in `values` does not break a page that is being read.
- **Commands have eleven steps.** The errors with a condition are step 8, and the later steps have moved down by one.

### New in the format

- **`when` on an error of a command:** `{ "status": 409, "when": condition }`. The service stops the command with that code itself, before the handler, when the condition is true or unknown.
- **The statuses 502, 503 and 504 on an error of a command,** for an outside service that gives no usable answer, is down or is too slow (issue 12). The handler stops with the code. It is never remembered for an idempotency key, so the same request with the same key runs again. No other status above 499 can be used, and none of the three can have a `when`.
- **`totals` on a view and on an include:** `count` and `sum`. The rows with the same values in `fields` become one. Only what the caller may see is counted, and a sum is left out when one of its values cannot be read. New error `INVALID_TOTAL`.
- **`service.time_zone`, and the variable `request.today`,** also with a number of `days` added: `{ "var": "request.today", "days": 14 }`.
- **A `default` can be a variable:** `request.today` in either form, or `request.now`, on an entity field, a param or an input.
- **`array` on an entity field:** a stored list. It is never `null`, and starts empty. A filter uses `in` with the list on the right. The published case "a list on an entity" was an error, and is now a valid document.
- **`options` on a choice set:** the options it starts with. They are added when they are missing, and never changed.
- **`references` on params, inputs, outputs, payloads and port values:** which entity an id belongs to. The service does not look the row up because of it. `INVALID_TARGET` is given when `by` refers to another entity than the target. Three inputs in `staff` now have the key.

### New in the HTTP protocol

- **`POST /caller`** answers what this caller can ever use, and yes or no for each command it is asked about, with the inputs known so far. A screen can then leave out what the service would refuse. It never says why, and never that a hidden row exists.
- **Each item in `errors` has a `rule`,** with `limit` and `item` when they apply, so that a client can say it in its own words.

### New in the docs

- **[Rules about status and time](docs/patterns.md):** which status may follow which (issue 8), and two bookings that may not overlap (issue 9), as full documents that `npm test` runs. The page also says what the format cannot say: neither rule can belong to an entity, and two bookings at once are only kept apart when every command that stores one has the room as its target and changes it.

### New in the tests and the package

- **A third test app, `planner`, with 108 HTTP tests,** and one new test in each of the old apps: 245 in all. Each of them is known to fail for a server with a mistake in what it tests. An implementation must generate `planner` and write its handlers.
- **A new test hook, `POST /_conformance/now`,** that moves the clock. `reset` also adds the options that choice sets start with.
- **The test files** can say `errors`, `at` and `$repeat`. A runner of your own must know them.
- `planner` has a `forbid` that can be unknown, and three warnings because of that. Until now an implementation that let an unknown `forbid` through passed every test.
- 212 documents for testing validators, up from 122.
- **New export `totalFields`.** `parseValue` gives `rule`, `limit` and `item` beside `message`. The type `FieldLike` names `default`, `references` and `choice_set`.
- **A name that every JavaScript object has,** such as `constructor` or `toString`, is a name like any other everywhere in the package. `entityFields` and the other functions that take a name now throw for such a name when the document does not have it, as they do for any name it does not have.
- Messages for words an author may guess: `group_by` and `aggregate` (`totals`), `timezone` (`time_zone`) and `seed` (`options`).

### After 0.3.0, from issues 4 to 7

- **New warning `UNUSED_PARAM`:** a view has a param that no `where` reads, in the view or in its includes. A param has no other use, so a valid value for it changes no answer. A value of the wrong type is still refused.
- **Two new HTTP tests in the two old apps.** Both check what the text already said, and both need a new command with a handler, so an implementation must write two handlers more:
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
- Every export in `src/index.d.ts` has a comment, so an editor shows what it does.
- Eight of the old documents for testing validators replaced the `where` of the base view and left its param unread. They now remove the param too, and give the one finding they did before.

### After the first application on this version

- **Names that every JavaScript object has,** such as `constructor` and `toString`, are valid, and chapter 1 now says so. The validator threw an error on an `exists` with `"root": "constructor"`, and now gives `UNKNOWN_VARIABLE`. The server in `test/reference` took them for something that was sent or declared. `probe.values` in `planner` has such an input and output, which its handler returns like the others.
- **A rule that has become stricter:** an update never fails because a field it does not set breaks a limit on one value. Uniqueness, references and invariants are checked for the whole row. A service may instead refuse to run until the rows are put right.
- **Credentials that name a client with `auth: "none"`** give `401 Unauthorized` at every address, also with the `id` of a stored `User`. Before, the text did not say it.
- **Too many `checks` in `POST /caller`** is `max_items`, whatever is in the list.
- **`when.does-not-say-what-was-compared`** no longer refuses a harmless answer such as "This cannot be done now." It looks for the path, the operator and the quoted value of the condition.

### The open questions, answered

These are all the questions under 0.1.0, 0.2.0, 0.3.0 and the issues 4 to 7.

**Settled:**

- **`null in []`** is unknown.
- **Limits on stored data** hold for what is stored from now on. A rule that has become stricter is checked the next time a row is stored: a limit on one value only for the fields that the handler sets, and a rule about the row, such as an invariant, for all of it. The exception is an enum: a service must not run with rows that hold a value its enum does not have.
- **The upload address** stays, and `create` still lists fields.
- **Names of extensions** have no hyphen.
- **The same caller of a file** is the same client and `actor.id`, as for an idempotency key.
- **Lower case** is the simple mapping of Unicode, one code point at a time.
- **A repeated idempotency key** is answered before the target and `access` are checked again. It only repeats what this caller already got.
- **A body with invalid UTF-8** is `400 BadRequest`. With the same key twice, the last one counts.
- **The `color` of an option** can be any text. A client must not use it in a style unless it is `#` and six hexadecimal digits.
- **A service and an agent have a role.** Only an anonymous caller has none.
- **A view that never gives a caller a row** still answers with an empty list, and `/caller` does not list it when its `where` shows that.
- **`sort_by` without `dir`** is `422 ValidationError`.
- **Dates and now, a caller who is no stored user, which input was wrong, a number for each row, lists of short texts, choice sets on a screen, a removed enum value, the input that finds the target, and a `forbid` that is unknown over HTTP:** see above.
- **`conformance/runner.js`** is a tool, and not part of what is promised. The form of the test files is.

**Declined, with what to do instead:**

- **Arithmetic in an invariant:** work it out in the handler.
- **Arithmetic in a view** (issue 11), such as a field that is `quota - sold`: return both fields, and let the client work it out. Each then keeps its own access rule. Or store the value in a field of its own, which the handler of every command that changes one of them also writes.
- **A default order of a view:** the client sends `sort_by`.
- **`invalidates` for options:** the client asks for its views and options again after it has changed an option.
- **A sign that an include was cut at its `limit`:** an include with as many rows as its `limit` may have more. Count them with an include with `totals`.
- **Roles as data:** a field on `User`, which is read where the caller signs in.
- **A key for long texts:** a client follows `max_len`.
- **A file in an `<img>`:** signing in is outside the format, so this is for the client to solve.

**Left for 1.x, since a key can be added later and never removed:**

- Several roles for one caller, and `actor_claims`, such as the active organisation. An organisation can be followed today with `exists` from the row to its members.
- An order that is sent together with its lines.
- A limit on the number of values in a list, and a rule against the same value twice. Until then the handler decides.
- The average, the smallest and the largest, a condition on a total, and groups by month.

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

All of these, and those under 0.2.0 and 0.1.0, have been answered since, see the top of this file. The questions at the time:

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

All of these, and the four under 0.1.0, have been answered since, see the top of this file. The questions at the time:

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
