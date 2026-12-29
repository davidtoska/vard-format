# 4. HTTP

All implementations speak the same protocol, so a client made for one works with another.

## Addresses

| Address | Method | Does |
|---|---|---|
| `/views/{view}` | `POST` | Runs a view |
| `/commands/{command}` | `POST` | Runs a command |
| `/options/{choice_set}` | `POST` | Lists options |
| `/options/{choice_set}/create` | `POST` | Adds an option |
| `/options/{choice_set}/update` | `POST` | Changes or archives an option |
| `/files/{command}/{input}` | `POST` | Uploads a file for a command |
| `/files/{Entity}/{id}/{field}` | `GET` | Downloads a file |

Names are written as in the document: `/commands/task.create`. The service may put a prefix before all the addresses. Views use `POST` so that their params do not end up in logs and browser history.

An address that does not exist gives `404 UnknownOperation`. The wrong method gives `405 MethodNotAllowed`.

## Callers

How a caller signs in is outside the format. The result is a client, a `User` id and a role.

- A role that is not in `roles`, or credentials that are not valid, give `401 Unauthorized`.
- Without credentials the caller is anonymous if the operation lists an anonymous client. Otherwise the answer is `401 Unauthorized`.
- A client that the operation does not list gets `403 ClientNotAllowed`.

A service that uses cookies **must** protect itself against requests from other sites.

## Requests

Except for uploads, the body is a JSON object, with `Content-Type: application/json`. Another type gives `415 UnsupportedMediaType`, and a body that is not a JSON object gives `400 BadRequest`.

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

All keys are optional. `limit` is from 1 to the view's `max_limit`. `count` can only be `true` when the view allows it.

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

## Errors

Errors follow [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457), with `Content-Type: application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "ValidationError",
  "status": 422,
  "code": "ValidationError",
  "detail": "The request has invalid values.",
  "errors": [{ "field": "title", "message": "Must have at most 80 characters." }]
}
```

`status` and `code` are required, and clients should act on `code`. The other texts are for people. A `ValidationError` **must** list every invalid field at once in `errors`. `field` is the name of the input. For a view it is `params.<name>` or the key in the request.

| Code | Status | When |
|---|---|---|
| `BadRequest` | 400 | The body is not a JSON object |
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

`key` is `snake_case`, unique in the set, and cannot be changed. `label` has 1 to 200 characters. A `key` in use gives `409 UniqueConflict`, and an unknown `id` gives `404 NotFound`.

## Files

**Upload.** The body is the content of the file. `Content-Type` is its type, and `Vard-Filename` its name in UTF-8 with percent encoding. The name has 1 to 255 characters, without `/`, `\` and control characters. The answer is `201`:

```json
{ "file": "...", "filename": "photo.png", "content_type": "image/png", "size": 48213 }
```

`file` is the value to send in the command.

**Download.** The answer is the content, or a redirect (`302`, `303` or `307`) to an address with the content that stops working within five minutes. The content **must** come with its `Content-Type`, `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment`, so that a browser never runs an uploaded file as a page.

A service may offer other ways to upload, for example straight to a storage service. The rules in [chapter 3](3-execution.md#files) apply to them too.
