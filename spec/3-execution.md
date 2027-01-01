# 3. Execution

This chapter says what a view and a command do. [Chapter 4](4-http.md) says how they are called.

## Views

### Reading rows

1. A caller that `visibility.row` of the `from` entity [never allows](2-expressions.md#never-allowed) gets `403 Forbidden`.
2. Every other caller gets the rows that `visibility.row` allows. If there are none, the answer is an empty list, not an error.

### Reading fields

A field is readable when it is `id`, is in `visibility.open`, or has a policy in `visibility.fields` that allows this caller for this row.

A field that is not readable **must** be left out of the row. The key is missing. This is different from `null`, which means that the field is readable and has no value.

### Filters

`where` runs on what the caller may read. A field that is not readable is `null` in it, and rows that are not visible do not exist. The same holds for related rows in an `exists`, and for the reference that leads to them.

Otherwise a caller could find a hidden salary by trying filters.

A filter that should only apply when the caller sends a value checks for that itself: `param.status is null or row.status = param.status`. An implementation may leave such a filter out of its query when the value is missing.

### Sorting

The caller chooses zero or more of the fields in `sort_by`, each ascending or descending. After those, rows are sorted by `id`, ascending, so the order is always complete.

- `null` sorts last in both directions. A field that is not readable sorts as `null`.
- Numbers, dates and times sort by value, `false` before `true`, and enums as texts.
- How texts sort may depend on the language the service is set up for. It **must** be the same on every page.

### Pages

The answer has at most `limit` rows, and says whether there are more. If so, it has a cursor for the next page. A cursor **must** give the rows after the last one in the same order, also when rows have been added or removed in between.

A cursor only works for the view and the sort order it came from. Anything else gives `422 InvalidCursor`. A cursor can be read by the caller, so it **must not** contain anything they could not read in the view's sort fields.

The total number of rows counts what the caller may see after `where`, on all pages.

### Includes

- A relation from a reference gives one object, or `null` when the reference is `null`, the row is not visible to the caller, or it does not match the include's `where`. When the reference itself is not readable, the key is left out.
- A relation declared under `relations` gives a list, sorted by the include's `sort_by` and then `id`. `where` runs before `limit`.
- A relation to an option gives the option, also when it is archived.

The policies of the related entity apply to its rows and fields, just as in a view of its own.

## Commands

### Order of checks

A command goes through these steps in this order. The first that fails decides the answer.

| | Step | Failure |
|---|---|---|
| 1 | Who is calling, and from which client | `401 Unauthorized`, `403 ClientNotAllowed` |
| 2 | The `Idempotency-Key` | `400 MissingIdempotencyKey`, `400 InvalidIdempotencyKey` |
| 3 | The input, with defaults | `422 ValidationError` |
| 4 | Earlier use of the key | [see below](#idempotency) |
| 5 | Find the target | `404 NotFound` |
| 6 | `access` | `403 Forbidden` |
| 7 | The version | `409 VersionConflict` |
| 8 | Options and files in the input | `422 InvalidOption`, `422 OptionArchived`, `422 InvalidFile` |
| 9 | The handler | see below |
| 10 | Check the output, save and answer | `500 InternalError` |

Steps 5 to 10 are one transaction. If any of them fails, nothing is stored and no event is emitted.

Access comes before the version, so that a caller without access learns nothing about the row.

### Target

The target is the row where `field` equals the input named by `by`. A row that the caller cannot see according to `visibility.row` gives exactly the same answer as a row that does not exist. With `allow_hidden: true` this check is skipped, and `access` alone decides. A caller that `access` refuses then gets `403 Forbidden` for a row that exists, and `404 NotFound` for one that does not. So everyone who can reach the command can find out whether an id exists. That is the price of `allow_hidden`.

With `check_version: true`, `expected_version` must equal the `version` of the target. Two callers who both saw version 3 cannot both save their change.

The target **must** be protected against changes from other commands until the transaction ends, so that it is still true at the end what was checked at the start.

### Writes

The handler is privileged: it reads stored rows without policies. It can only do what the command declares.

- It can read the entities in `reads` and `writes`, and the target's entity.
- It can only create rows, change fields and delete rows as `writes` says.
- It can only emit the events in `emits` and call the ports in `uses_ports`.

The implementation **must** stop everything else, also when a test does not cover it. The answer is `500 InternalError`, since it is a mistake in the service and not in the request.

Fields of a new row that the handler does not set get their `default`, otherwise `null`. An implementation may give the handler access to the database in other ways, but then **must** say that these guarantees do not cover it.

### System fields

The implementation sets the [system fields](1-format.md#system-fields). `created_at` and `updated_at` are `request.now`.

### Limits on stored data

These hold for every row that is stored, whether the value came from the input or the handler:

| Rule | Answer |
|---|---|
| Type, `nullable`, `constraints` and `file` | `422 ConstraintViolation` |
| `unique` fields and indexes | `409 UniqueConflict` |
| `references` and `choice_set` point to something that exists | `422 ReferenceViolation` |
| `invariants` | `422 InvariantViolation` |

An invariant is broken when it is false. An unknown outcome does not break it.

### Deleting

When a row is deleted, each field that refers to it does what its `on_delete` says:

- `restrict`: the deletion fails with `422 ReferenceViolation`.
- `cascade`: the row with the field is deleted too, by the same rules.
- `set_null`: the field becomes `null`, which counts as a change of that row. Its `version` goes up by one and its `updated_at` is set to `request.now`, once for each row, also when several of its fields become `null`.

This happens even if `writes` does not name the other entities. It is a consequence of the deletion.

### Errors from handlers

A handler can stop with one of the codes in `errors`. The answer has that code and its status. Any other error is `500 InternalError`, and the answer **must not** reveal what happened.

Only the fields in `output` are returned. An output that is missing or has the wrong type is `500 InternalError`. So is an event with a payload that does not fit what the event declares: the handler wrote it, not the caller.

### Idempotency

A client that does not know whether a command succeeded can send it again with the same `Idempotency-Key`.

- `required`: the key must be sent. `optional`: it may be. `none`: it is ignored.
- A key belongs to the caller (client and `actor.id`) and the command. It has 1 to 128 characters from `A-Z a-z 0-9 . _ : -`.
- The same key with the same input gives the first answer again, with the header `Idempotent-Replayed: true`. Nothing is run. Inputs are the same when their canonical values are the same.
- The same key with other input is `422 IdempotencyKeyReused`.
- The same key while the first request is still running: wait for it, or answer `409 IdempotencyConflict`.
- Only success is remembered. After a failure the key can be used again.

How long keys are remembered is up to the service, but it **must** be at least 24 hours. Anonymous callers share `actor.id`, so their clients must use keys that cannot be guessed.

### Choice sets

An input with `choice_set` must be the `id` of an option in that set. Otherwise the answer is `422 InvalidOption`, or `422 OptionArchived` when the option is no longer active. Rows that already have an archived option keep it, and views still show it.

### What a command makes out of date

Every answer from a command lists the views whose result may have changed, so that clients know what to fetch again. A view is on the list when a changed entity is among those it depends on.

**Changed** are the entities in `writes`, and, when rows may be deleted, the entities that `cascade` or `set_null` can reach from there.

**A view depends on** its `from` entity and all included entities, every entity that an `exists` in a `where` passes through, and every entity that an `exists` in the `visibility` of these passes through.

The list is computed from the document alone and sorted by name. It does not cover results that change with time.

## Files

A file is uploaded for one input of one command, and then used when the command runs.

**Uploading.** The caller must be able to use the command: the client is listed, and `access` does not [never allow](2-expressions.md#never-allowed) them, where `input` and `target` count as unknown. Anonymous callers cannot upload. The file must fit the input's `accept` and `max_bytes`, and must not be empty.

The row is not known when a file is uploaded. So a caller that `access` could allow for some row may upload, also when it would refuse them for the row they have in mind. `access` is checked in full when the command runs with the file. A file that is never used is part of the clean-up that is [outside the format](1-format.md#files).

**The content decides the type.** These types are recognised by their first bytes:

| Type | First bytes |
|---|---|
| `image/jpeg` | `FF D8 FF` |
| `image/png` | `89 50 4E 47 0D 0A 1A 0A` |
| `image/gif` | `GIF87a` or `GIF89a` |
| `image/webp` | `RIFF`, four bytes, `WEBP` |
| `application/pdf` | `%PDF-` |

If either the content or the stated type is one of these, they **must** agree. Other types are taken from the request, and an implementation may check them more strictly.

**Using.** The input is the id from the upload. The file must have been uploaded by the same caller for the same input, and not be in use. Otherwise the answer is `422 InvalidFile`, whatever the reason, so that nobody can attach a file somebody else uploaded and then read it. A file is in use once it is stored on a row.

**Downloading.** A file is fetched through the row and field it is stored on, never by an id of its own. The caller's client must be listed on at least one view that returns the field, also through an include. The caller must be able to read the row and the field. If not, the answer is `404 NotFound`, the same as when there is no file.

When a row is deleted or gets another file, the old file **must** no longer be possible to download.

## Events and ports

Events are stored in the same transaction as the changes, and delivered after it. An event **must not** be lost once the command has succeeded, but may be delivered more than once.

Port calls cannot be undone if the transaction fails. A handler should make them last, or let an event trigger them.
