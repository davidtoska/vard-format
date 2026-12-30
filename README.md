# vard-format

vard/1 is a format for describing a backend: its data, who can read what, and who can change what. A description is one JSON file without code. A generator turns it into a running service, in any language and on any database.

> **Status: draft (0.1.0).** The format can still change. It is frozen at 1.0.0. See [what remains](spec/6-versioning.md#before-the-freeze).

```json
"Employee": {
  "fields": {
    "user_id": { "type": "uuid", "references": "User" },
    "name": { "type": "string" },
    "salary": { "type": "decimal", "scale": 2 }
  },
  "visibility": {
    "row": { "permit": [{ "op": "not", "arg": { "op": "is_null", "arg": { "var": "actor.id" } } }], "forbid": [] },
    "open": ["name"],
    "fields": {
      "salary": {
        "permit": [
          { "op": "eq", "left": { "var": "row.user_id" }, "right": { "var": "actor.id" } },
          { "op": "eq", "left": { "var": "actor.role" }, "right": { "lit": "hr" } }
        ],
        "forbid": []
      }
    }
  }
}
```

Everyone who is signed in sees the name. Only the employee and HR see the salary. `user_id` is not listed, so nobody can read it. To change a salary, a command must have it in its `writes`, and seeing it is not enough.

## Contents

| Folder | Content |
|---|---|
| [`spec/`](spec/) | The standard in text. This is the authority |
| [`schema/`](schema/) | The JSON Schema |
| [`conformance/`](conformance/README.md) | Tests over HTTP that every implementation can run, and tests for validators |
| [`src/`](src/) | A validator in JavaScript without dependencies |

1. [The format](spec/1-format.md)
2. [Conditions and policies](spec/2-expressions.md)
3. [Execution](spec/3-execution.md)
4. [HTTP](spec/4-http.md)
5. [Rules for a valid document](spec/5-rules.md)
6. [Versions](spec/6-versioning.md)

The two test apps are also complete examples: [`staff`](conformance/apps/staff/app.json) and [`casework`](conformance/apps/casework/app.json).

This repository does not contain a language for writing vard files by hand, a generator or a command line tool. They have their own repositories and versions, and build on this one.

## Validating a file

```sh
npm install --save-exact vard-format
```

Before 1.0.0 any version can change the format, so keep to an exact one.

```js
import { validate } from "vard-format";

const { valid, errors, warnings } = validate(document);
// errors: [{ severity, code: "HIDDEN_FIELD", path: "/views/task.list/fields/2", message }]
```

It works in Node.js 22 and later, and in browsers that can import JSON modules. The package also exports what a generator needs to work out from a document, such as system fields, relations and which views a command makes out of date.

## Testing an implementation

```sh
node conformance/run.js --url http://localhost:3000/{app}
```

With the package from npm, the file is `node_modules/vard-format/conformance/run.js`. See [`conformance/README.md`](conformance/README.md). To see it work, start the in-memory server that tests the tests with `node test/reference/start.js 3000`. It is only in the repository.

## Working on the standard

`npm test` needs no installation. A change to the standard changes the text, the schema or the validator, and the tests, all in the same commit. The tests check that every rule in the validator is described and has a test.

Report security problems privately, through **Security → Report a vulnerability** on GitHub.

## License

[MIT](LICENSE)
