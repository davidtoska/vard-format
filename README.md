# vard-format

vard/1 is a format for describing a backend: its data, who can read what, and who can change what. A description is one JSON file without code. A generator turns it into a running service, in any language and on any database.

> **The goal is to freeze this repository.** At 1.0.0 the format, the HTTP protocol and the JavaScript package are locked. After that there are only corrections, and additions that break nothing. A document written then will be valid, and mean the same, for all of 1.x.
>
> **Status: 0.3.0, a draft.** Things can still change. See [what remains before the freeze](spec/6-versioning.md#before-the-freeze).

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

## Where to start

| You want to | Read |
|---|---|
| understand the format | [Introduction](docs/introduction.md) |
| look up a rule | [The standard](spec/1-format.md) |
| make a generator or a server | [Implementing](docs/implementing.md) |
| say which status may follow which, or that bookings may not overlap | [Rules about status and time](docs/patterns.md) |
| report what was in the way, as a person or an AI | [When the standard is in the way](docs/implementing.md#when-the-standard-is-in-the-way) |
| check documents from JavaScript | [The JavaScript package](docs/validator.md) |
| write documents in TypeScript | [vard-spec](https://github.com/davidtoska/vard-spec) |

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

The three test apps are also complete examples: [`staff`](conformance/apps/staff/app.json), [`casework`](conformance/apps/casework/app.json) and [`planner`](conformance/apps/planner/app.json).

This repository does not contain a language for writing vard files by hand, a generator or a command line tool. They have their own repositories and versions, and build on this one.

## Validating a file

```sh
npm install --save-exact github:davidtoska/vard-format#v0.3.0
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

In an installed package, the file is `node_modules/vard-format/conformance/run.js`. See [`conformance/README.md`](conformance/README.md). To see it work, start the in-memory server that tests the tests with `node test/reference/start.js 3000`. It is only in the repository.

## Working on the standard

`npm test` needs no installation. A change to the standard changes the text, the schema or the validator, and the tests, all in the same commit. The tests check that every rule in the validator is described and has a test. New versions are made as described in [releasing](docs/releasing.md).

Report security problems privately, through **Security → Report a vulnerability** on GitHub.

## License

[MIT](LICENSE)
