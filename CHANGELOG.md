# Changelog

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
