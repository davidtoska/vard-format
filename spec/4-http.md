# 4. HTTP

All implementations speak the same protocol, so a client made for one works with another.

## Addresses

| Address | Method | Does |
|---|---|---|
| `/views/{view}` | `POST` | Runs a view |
| `/commands/{command}` | `POST` | Runs a command |
| `/caller` | `POST` | Says what the caller can use |
| `/options/{choice_set}` | `POST` | Lists options |
| `/options/{choice_set}/create` | `POST` | Adds an option |
| `/options/{choice_set}/update` | `POST` | Changes or archives an option |
| `/files/{command}/{input}` | `POST` | Uploads a file for a command |
| `/files/{Entity}/{id}/{field}` | `GET` | Downloads a file |

Names are written as in the document: `/commands/task.create`. The service may put a prefix before all the addresses. Views use `POST` so that their params do not end up in logs and browser history.

An address that does not exist gives `404 UnknownOperation`. The wrong method gives `405 MethodNotAllowed`.

## Callers

How a caller signs in is outside the format. The result is a client, a `User` id and a role.

- A role that is not in `roles`, an `id` that is no stored `User`, or credentials that are not valid, give `401 Unauthorized`, at every address.
- Credentials that name a client with `auth: "none"` are not valid, also when they have the `id` of a stored `User`. Only a caller without credentials is anonymous.
- Without credentials the caller is anonymous if the operation lists an anonymous client. Otherwise the answer is `401 Unauthorized`.
- A client that the operation does not list gets `403 ClientNotAllowed`.

A service that uses cookies **must** protect itself against requests from other sites.

## Requests

Except for uploads, the body is a JSON object, with `Content-Type: application/json`. Another type gives `415 UnsupportedMediaType`, and a body that is not a JSON object, or is not valid UTF-8, gives `400 BadRequest`. When an object has the same key twice, the last one counts.

Keys that are not known give `422 ValidationError`. They are never ignored, since that would hide mistakes.

### View

```json
{
  "params": { "status": "open" },
  "sort_by": [{ "field": "priority", "dir": "desc" }],
  "limit": 20,
  "cursor": "...",
  "count": true
}
```

All keys are optional. `limit` is from 1 to the view's `max_limit`. `count` can only be `true` when the view allows it. Each item in `sort_by` needs both `field` and `dir`.

```json
{
  "items": [{ "id": "...", "title": "..." }],
  "page_info": { "has_more": true, "next_cursor": "...", "total": 42 }
}
```

`next_cursor` is `null` on the last page. `total` is only there when `count` was `true`.

### Command

The body is the input. The key, if any, is in the header `Idempotency-Key`.

```json
{ "data": { "task_id": "..." }, "invalidates": ["task.list"] }
```

`data` is the output, and `invalidates` the [views that may have changed](3-execution.md#what-a-command-makes-out-of-date).

## What the caller can use

`POST /caller` tells a client what this caller can ever use, and answers yes or no for each command it asks about. A screen can then leave out what the service would refuse.

```json
{ "checks": [{ "command": "task.finish", "input": { "task_id": "..." } }] }
```

`checks` is optional, with at most 1000 of them, and so is `input`. Any other form of the body is `422 ValidationError` at `checks`, or at the key that is not known. The `rule` is `max_items` when `checks` is a list with too many, whatever is in it: a service does not need to read a list that is too long. When `checks` is wrong in another way, it is `type`.

```json
{
  "actor": { "id": "..." },
  "now": "2027-01-02T09:00:00.000Z",
  "views": ["task.list"],
  "commands": ["task.create", "task.finish"],
  "choice_sets": [],
  "checks": [true]
}
```

The answer always has these keys, and names are sorted by Unicode code point. A client **must** pass over keys it does not know.

- `actor`: the `id` of the caller, or `null` when anonymous.
- `now`: `request.now`.
- `views`: those that list the client, where `visibility.row` of `from` does not [never allow](2-expressions.md#never-allowed) the caller, and `where` can be true when only `actor` and `request` are known.
- `commands`: those that list the client, where `access` does not never allow the caller, and every `when` of the errors can be false when only `actor` and `request` are known.
- `choice_sets`: those the caller can manage. The set lists the client, and the role is in `managed_by_roles`.
- `checks`: one boolean for each check, in order.

**A check is `false`** when

- there is no such command, or it does not list the client,
- an input that is sent is unknown or not valid,
- the input named by `by` of the target is sent, the command does not have `allow_hidden`, and the row is missing or hidden,
- `access` cannot [say yes](2-expressions.md#what-can-still-be-yes), or
- a `when` of an error cannot be false.

Otherwise it is `true`.

**What is known:**

- An input that is not sent is not known, also when it is required or has a default.
- Nothing about the target is known when `by` is not sent.
- With `allow_hidden`, nothing about the target is known when the row is missing or the caller cannot see it. The answer **must not** tell which of the two it is.
- The version, options, files, invariants and the handler are not looked at.

**What the answer is worth:**

- `true` is no promise. A command is checked in full whatever was answered.
- The answer **must not** say why, and is sent with `Cache-Control: no-store`.
- All checks of one request see the same stored rows, and change nothing.
- A caller can try many inputs. An `access` or a `when` that compares an input with a field the caller may not read lets them find that field. Do such a comparison in the handler.

A caller without credentials gets what lists an anonymous client, or `401 Unauthorized` when the service has none.

## Errors

Errors follow [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457), with `Content-Type: application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "ValidationError",
  "status": 422,
  "code": "ValidationError",
  "detail": "The request has invalid values.",
  "errors": [{ "field": "title", "message": "Must have at most 80 characters.", "rule": "max_len", "limit": 80 }]
}
```

`status` and `code` are required, and clients should act on `code`. The other texts are for people. A `ValidationError` **must** list every invalid field at once in `errors`. `field` is the name of the input. For a view it is `params.<name>` or the key in the request.

Each item in `errors` has a `field`, a `message` and the `rule` that was broken, so that a client can say it in its own words. It has `limit` when the rule has one, and `item`, from 1, for a value in a list. A client that does not know a rule shows `message`.

| `rule` | When | `limit` |
|---|---|---|
| `required` | Missing, or `null` where it may not be | |
| `type` | Not a valid value of the type | |
| `min_len`, `max_len`, `min`, `max`, `max_items` | Outside the limit | The limit |
| `pattern` | Does not match | |
| `unknown` | The key is not known | |
| `value` | Anything else, such as an order the view does not offer | |
| `unique`, `reference` | See below | |

**When a stored row breaks a rule,** the command may have changed fields that the caller knows nothing about. So:

- `UniqueConflict`, `ReferenceViolation` and `ConstraintViolation` **must** list, in `errors`, the inputs of the command that were sent and have the same name as a field that broke the rule on the row the handler stored. The `rule` is `unique`, `reference`, or the one in the table that the value broke.
- Other fields **must not** be named anywhere in the answer, also not in `detail`. When no input fits, `errors` is left out.
- A deletion that is stopped names nothing.
- `InvariantViolation` **must not** say which invariant it was, since it may be about a field the caller cannot read.

| Code | Status | When |
|---|---|---|
| `BadRequest` | 400 | The body is not a JSON object in UTF-8 |
| `MissingIdempotencyKey` | 400 | The command requires a key |
| `InvalidIdempotencyKey` | 400 | The key has the wrong form |
| `Unauthorized` | 401 | The caller must sign in |
| `ClientNotAllowed` | 403 | The client is not listed |
| `Forbidden` | 403 | A policy says no |
| `UnknownOperation` | 404 | There is nothing at the address |
| `NotFound` | 404 | The target, file or option does not exist, or cannot be seen |
| `MethodNotAllowed` | 405 | The wrong HTTP method |
| `IdempotencyConflict` | 409 | The first request with this key is still running |
| `UniqueConflict` | 409 | A unique value is in use |
| `VersionConflict` | 409 | The row has changed since the caller read it |
| `FileTooLarge` | 413 | The file is larger than `max_bytes` |
| `UnsupportedMediaType` | 415 | The body is not JSON |
| `ConstraintViolation` | 422 | A handler stored a value that breaks the field's limits |
| `IdempotencyKeyReused` | 422 | The key was used with other input |
| `InvalidCursor` | 422 | The cursor is broken or belongs to something else |
| `InvalidFile` | 422 | The file is not accepted, or not the caller's to use |
| `InvalidOption` | 422 | The option is not in the choice set |
| `InvariantViolation` | 422 | An invariant is false |
| `OptionArchived` | 422 | The option is no longer active |
| `ReferenceViolation` | 422 | A reference points to nothing, or stops a deletion |
| `ValidationError` | 422 | The request has invalid values |
| `InternalError` | 500 | A mistake in the service |

A service may also use other codes for what this standard does not cover, such as rate limits (429) and downtime (503).

A command can declare 502, 503 and 504 for an [outside service](3-execution.md#errors-for-outside-services) that fails. The answer then has a `code` of the command, and nothing was stored. The same statuses can also come from something in front of the service, and then often have no `code`. The client cannot know whether such a request ran. With an `Idempotency-Key` it can send the same request again in both cases, and this service stores the change only once.

## Options

Only the `clients` of the choice set may use these. Changing options and seeing archived ones takes a role in `managed_by_roles`. Others get `403 Forbidden`.

| Request to | Body | Answer |
|---|---|---|
| `/options/{set}` | `include_archived` (default `false`) | `{ "items": [option] }`, sorted by `sort_order`, then `key` |
| `/options/{set}/create` | `key`, `label`, and optionally `color` and `sort_order` | `{ "data": option }` |
| `/options/{set}/update` | `id`, and any of `label`, `color`, `sort_order` and `active` | `{ "data": option }` |

```json
{ "id": "...", "key": "road", "label": "Road", "color": null, "sort_order": 0, "active": true }
```

A client **must not** use a `color` in a style unless it is `#` and six hexadecimal digits. The service stores any text there.

`key` is `snake_case`, unique in the set, and cannot be changed. `label` has 1 to 200 characters. A `key` in use gives `409 UniqueConflict`, and an unknown `id` gives `404 NotFound`.

## Files

**Upload.** The body is the content of the file. `Content-Type` is its type, and `Vard-Filename` its name in UTF-8 with percent encoding. The name has 1 to 255 characters, without `/`, `\` and control characters. The answer is `201`:

```json
{ "file": "...", "filename": "photo.png", "content_type": "image/png", "size": 48213 }
```

`file` is the value to send in the command.

**Download.** The answer is the content, or a redirect (`302`, `303` or `307`) to an address with the content that stops working within five minutes. The content **must** come with its `Content-Type`, `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment`, so that a browser never runs an uploaded file as a page.

A service may offer other ways to upload, for example straight to a storage service. The rules in [chapter 3](3-execution.md#files) apply to them too.
