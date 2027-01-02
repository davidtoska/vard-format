# 6. Versions

## Before 1.0.0

Versions 0.x are drafts. Anything can change, also the structure of the document.

## From 1.0.0

`"format": "vard/1"` stays the same for all of 1.x. The version of this repository says which edition of the standard it is. [vard-spec](https://github.com/davidtoska/vard-spec) always has the same version, so a new number may come without changes here. The changelog then says so.

| Change | Example | Version |
|---|---|---|
| Clearer text, better error messages, more tests of existing rules | | patch, 1.0.1 |
| New optional keys, new warnings, new values where unknown ones were invalid | A new type | minor, 1.1.0 |
| Anything that makes a valid document invalid, or changes what it means | A stricter name rule | major, `vard/2` |

This gives two promises:

1. A document that is valid in one 1.x version is valid in all later ones, and means the same.
2. A tool that meets something newer than itself says so. It rejects keys it does not know, instead of ignoring what may be an access rule.

If the text, the schema, the validator and the tests disagree, the text is right and the others have a bug. The exception is a mistake in the text that nobody could have followed. A fix that closes a security hole may break promise 1, and is then listed in the changelog under its own heading.

The same promises hold for the rest of what others build on: the [HTTP protocol](4-http.md), the form of the test files and the test hooks, and the functions and types that the JavaScript package exports. The wording of messages is not part of it, and neither are files that the package does not export. `conformance/run.js` and `conformance/runner.js` are tools, and not part of it either: the form of the test files is, so a runner in another language keeps working.

## Lock

[`schema/lock.json`](../schema/lock.json) holds checksums of the schema, of the types of the JavaScript package, and of the tests that implementations are measured against. `npm test` fails when one of them changes without the lock, so no change is made by accident. `npm run lock` updates it.

From 1.0.0, a change to the lock needs a new minor version, except for new tests of existing rules.

## Before the freeze

1.0.0 is published when all of this is true:

1. `1.0.0-rc.1` is out under the npm tag `next`.
2. A real application has been built on it, without a need to change the format.
3. A generator passes all the HTTP tests on at least one database. The in-memory server in `test/reference` does not count.
4. The open questions in the [changelog](../CHANGELOG.md) are settled.
