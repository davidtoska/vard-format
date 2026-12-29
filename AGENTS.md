# Working in vard-format

This repository is a standard. Stability matters more than features.

- `spec/` is the authority. If the code disagrees with it, the code is wrong.
- A change to a rule changes the text, the schema or validator, and the conformance tests together. Run `npm test`, and `npm run lock` only after a deliberate change to the schema or the tests.
- No dependencies, and nothing about one database, language or generator.
- When in doubt, leave it out. A key can be added in 1.x, but never removed.
- `test/reference` is only there to test the tests. Do not make it a product.
- From 1.0.0: do not change what a valid document means without explicit approval from a person.
