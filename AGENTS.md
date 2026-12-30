# Working in vard-format

This repository is a standard. **The goal is to freeze it at 1.0.0, with a public interface that never breaks:** the format, the HTTP protocol, the test files and hooks, and what `src/index.d.ts` declares. Stability matters more than features. Judge every change by whether we can live with it for years.

- Work directly on `main`, without other branches. Never push a commit that fails `npm test`.
- The version is always the same as in vard-spec, and both are released together. See `docs/releasing.md`.
- `spec/` is the authority. If the code disagrees with it, the code is wrong.
- A change to a rule changes the text, the schema or validator, and the conformance tests together. Run `npm test`, and `npm run lock` only after a deliberate change to the schema or the tests.
- No dependencies, and nothing about one database, language or generator.
- When in doubt, leave it out. A key can be added in 1.x, but never removed.
- `docs/` explains and never adds rules. `npm test` runs its code.
- `test/reference` is only there to test the tests. Do not make it a product.
- From 1.0.0: do not change what a valid document means without explicit approval from a person.
