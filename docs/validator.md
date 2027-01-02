# The JavaScript package

`vard-format` has a validator and the calculations that a generator needs. It has no dependencies, and works in Node.js 22 and later and in browsers that can import JSON modules.

```sh
npm install --save-exact github:davidtoska/vard-format#v0.5.0
```

## Validating

```js
import { readFileSync } from "node:fs";
import { validate } from "vard-format";

const document = JSON.parse(readFileSync("vard.json", "utf8"));
const { valid, errors, warnings } = validate(document);
for (const { code, path, message } of [...errors, ...warnings]) {
  console.log(code, path, message);
}
```

`validate` accepts anything and never throws. `code` is from [chapter 5](../spec/5-rules.md) and can be relied on. The message is for people and may change.

Mistakes in the structure are reported first. A view or a command that has one is not checked further, but the rest of the document is, so one misspelt key in a view does not hide the other findings. Nothing in a document refers to a view or a command, so leaving one out gives the rest no error that it does not have. A mistake in the structure anywhere else stops the other rules, since they would report what follows from it: an entity that cannot be read makes every reference to it unknown.

A warning never makes a document invalid: `valid` is `true` when `errors` is empty. A message names what is close and what exists, such as the fields of the entity, so that a tool can show it as it is.

## Working out the rest

A document leaves out what follows from the rest of it. These functions give it back. They expect a document that `validate` has accepted.

| Function | Gives |
|---|---|
| `entityFields(doc, entity)` | All fields, with the system fields |
| `entityRelations(doc, entity)` | All relations. `kind` is `one`, `many` or `choice`. A `choice` has a `choice_set` and no `target` |
| `totalFields(doc, entity, node)` | The totals of a view or an include, as fields: an `int` for a count, and the type, `scale` and `unit` of the field for a sum. `entity` is where the rows come from |
| `commandInput(doc, command)` | The input, with `expected_version` when it is needed |
| `viewDependencies(doc, view)` | The entities that can change what a view returns |
| `commandChanges(doc, command)` | The entities a command can change, also through deletion |
| `invalidatedViews(doc, command)` | The views in `invalidates` |

```js
import { entityFields, invalidatedViews } from "vard-format";
import app from "vard-format/conformance/apps/staff/app.json" with { type: "json" };

Object.keys(entityFields(app, "Department")); // id, created_at, updated_at, version, name, code, manager_id
invalidatedViews(app, "department.rename"); // the views to fetch again
```

## Values

| Function | Does |
|---|---|
| `parseValue(field, value, types)` | Checks one value against its field, and gives the canonical form |
| `compareDecimals(a, b)` | −1, 0 or 1, without floats |
| `compilePattern(pattern)` | A `RegExp` that matches the whole value, from an I-Regexp |
| `patternProblem(pattern)` | What is wrong with a pattern, or `null` |
| `suggestName(rule, name)` | A valid name close to an invalid one, or `null`. `rule` is `SnakeName`, `PascalName`, `CamelName`, `OperationName` or `EnumValue` |

```js
import { parseValue } from "vard-format";

parseValue({ type: "decimal", scale: 2 }, "12.5"); // { ok: true, value: "12.50" }
parseValue({ type: "int" }, "12"); // { ok: false, message: "...", rule: "type" }
```

When a value is wrong, `rule` is the one to put in [`errors`](../spec/4-http.md#errors) of the answer: `required`, `type`, `min_len`, `max_len`, `min`, `max`, `max_items` or `pattern`. `limit` is there when the rule has one, and `item`, from 1, is the place in a list.

`parseValue` does not use `default` or `optional`. A missing value (`undefined`) is always an error, so the caller fills in the default or skips the field first. A default can be a text, a number, a boolean, or an object with `var`, which is [the day or the time of the request](../spec/1-format.md#defaults). For a `file` field it accepts a UUID, the id from the upload, and does not look at `accept` or `max_bytes`.

`FORMAT`, `SYSTEM_FIELD_NAMES`, `CHOICE_FIELDS`, `RESERVED_ERROR_CODES` and `SCALAR_TYPES` are the fixed lists of the standard.

## Files

`vard-format/schema` is the JSON Schema, and `vard-format/conformance/...` the test files.
