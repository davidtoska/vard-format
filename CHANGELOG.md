# Changelog

## 0.1.0 (not released)

The first draft of vard/1. It builds on lessons from its predecessor, srv/1.

### Changed from srv/1

- **Reading:** only `visibility` on the entity decides who may read. Views have no `access` or `row_scope`. A field is hidden until it is listed.
- **Writing:** `writes` lists fields for each entity, not only entities. A handler that writes anything else is stopped.
- **New types:** `date`, `decimal` and `file`.
- **Names:** operations can be grouped, as in `task.create`. Roles, enum values, error codes and invariants must also be valid names.
- **Left out because it can be worked out:** tables, system fields, relations from references, indexes for references, `derived`.
- **Left out because it is not part of the contract:** `default_exposed`, `default_role`, `handler_notes`, `renamed_from`, `deprecated`, `idempotency_ttl_seconds`, `cache_domain_errors`, `query_limits` on entities and `max_depth`.
- **One way to do it:** filters are only conditions. A target has fixed error codes and one switch for version checks. Null is only tested with `is_null`.
- **HTTP is part of the standard:** no `/v1` in addresses, everything except downloads is `POST`.
- **`pattern` is an I-Regexp** (RFC 9485), so it means the same in every language.
- **Text length** is counted in code points.

### Open questions before 1.0.0

- **Limits on stored data:** they hold for everything that is stored, also what a handler writes. Is that right when an old row breaks a newer limit?
- **Upload address:** the standard has one, so that clients from different generators work together. Should it only be a recommendation?
- **`create` lists fields**, not only whether rows can be created. Otherwise a new employee could get any salary without the reviewer seeing it.
- **`actor_claims`**, such as the active organisation, waits for 1.1 unless the first real application shows that it is needed.
