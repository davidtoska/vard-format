# Changelog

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
