// Keeps the text, the schema, the validator and the tests in step.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { APPS, loadApp } from "../conformance/runner.js";
import { currentLock } from "../schema/lock.js";
import * as library from "../src/index.js";

const { RESERVED_ERROR_CODES, SCALAR_TYPES, validate } = library;

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const sorted = (x) => [...new Set(x)].sort();
const firstColumn = (text, pattern) => sorted([...text.matchAll(pattern)].map((m) => m[1]));

const cases = JSON.parse(read("conformance/validation/cases.json"));
const schema = JSON.parse(read("schema/vard-1.schema.json"));

test("every rule is described, implemented and tested", () => {
  const described = firstColumn(read("spec/5-rules.md"), /^\| `([A-Z_]+)` \|/gm);
  const source = read("src/rules.js") + read("src/structure.js");
  const implemented = firstColumn(source, /"([A-Z]+(?:_[A-Z]+)+|SCHEMA)"/g);
  const tested = sorted(cases.map((c) => c.expect?.code).filter(Boolean));
  assert.deepEqual(implemented, described);
  assert.deepEqual(tested, described);
});

test("every error code of the standard is described and reserved", () => {
  const described = firstColumn(read("spec/4-http.md"), /^\| `([A-Z][A-Za-z]+)` \| \d{3} \|/gm);
  assert.deepEqual(described, sorted(RESERVED_ERROR_CODES));
});

test("the HTTP tests use every error code, except when two requests must run at once", () => {
  const used = new Set(APPS.flatMap((a) => loadApp(a, "suite").tests.flatMap((t) => t.steps.map((s) => s.expect.code))));
  const missing = RESERVED_ERROR_CODES.filter((c) => !used.has(c));
  assert.deepEqual(missing, ["IdempotencyConflict"]);
});

test("the schema, the validator and the text have the same types", () => {
  const inSchema = schema.$defs.TypeName.pattern.match(/[a-z]{3,}(?=\|)/g);
  assert.deepEqual(sorted(inSchema), sorted(SCALAR_TYPES));
  for (const t of SCALAR_TYPES) assert.ok(read("spec/1-format.md").includes(`| \`${t}\` |`), t);
});

test("every command in the test apps has a described handler", () => {
  for (const app of APPS) {
    const described = firstColumn(read(`conformance/apps/${app}/handlers.md`), /^\| `([a-zA-Z.]+)` \|/gm);
    assert.deepEqual(described, sorted(Object.keys(loadApp(app, "app").commands)));
  }
});

test("links and references to the standard lead somewhere", () => {
  const anchors = (file) =>
    [...read(file).matchAll(/^#+ (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-"));
  const check = (from, link) => {
    const [path, anchor] = link.split("#");
    const target = new URL(path || from.split("/").pop(), new URL(from, root));
    if (!path.endsWith("/")) readFileSync(target);
    if (anchor) assert.ok(anchors(target).includes(anchor), `${from}: ${link}`);
  };
  const docs = [
    "README.md",
    "CHANGELOG.md",
    "conformance/README.md",
    ...["spec", "docs"].flatMap((dir) => readdirSync(new URL(`${dir}/`, root)).map((f) => `${dir}/${f}`)),
  ];
  for (const doc of docs) {
    for (const [, link] of read(doc).matchAll(/\]\(((?!https?:)[^)]+)\)/g)) check(doc, link);
  }
  for (const app of APPS) for (const t of loadApp(app, "suite").tests) check("README.md", t.spec);
});

test("the JSON examples in the text are JSON", () => {
  for (const f of readdirSync(new URL("spec/", root))) {
    for (const [, code] of read(`spec/${f}`).matchAll(/```json\n([\s\S]*?)```/g)) {
      const text = code.replaceAll("[ ... ]", "[]");
      JSON.parse(text.startsWith("{") ? text : `{${text}}`);
    }
  }
});

test("the introduction builds the document it ends with", () => {
  const blocks = [...read("docs/introduction.md").matchAll(/```json\n([\s\S]*?)```/g)].map((m) =>
    JSON.parse(m[1].startsWith("{") ? m[1] : `{${m[1]}}`),
  );
  const [who, entity, view, command, whole] = blocks;
  assert.deepEqual(validate(whole), { valid: true, errors: [], warnings: [] });
  assert.deepEqual({ clients: whole.clients, roles: whole.roles }, who);
  assert.deepEqual(whole.views, view);
  assert.deepEqual(whole.commands, command);
  // Step 3 says what happens before "version" is opened.
  const before = structuredClone(whole);
  before.entities.Note = entity.Note;
  assert.deepEqual(validate(before).errors.map((e) => e.code), ["HIDDEN_FIELD"]);
});

test("the guide to the package covers all of it, and its examples are right", () => {
  const guide = read("docs/validator.md");
  for (const name of Object.keys(library)) assert.ok(guide.includes(`\`${name}`), name);
  assert.deepEqual(library.parseValue({ type: "decimal", scale: 2 }, "12.5"), { ok: true, value: "12.50" });
  assert.equal(library.parseValue({ type: "int" }, "12").ok, false);
  const fields = Object.keys(library.entityFields(loadApp("staff", "app"), "Department"));
  assert.ok(guide.includes(`// ${fields.join(", ")}\n`));
});

test("the package exports exactly what its types declare", () => {
  const declared = firstColumn(read("src/index.d.ts"), /^export (?:declare )?(?:const|function) (\w+)/gm);
  assert.deepEqual(sorted(Object.keys(library)), declared);
});

test("the lock is up to date: run npm run lock after a deliberate change", () => {
  assert.deepEqual(JSON.parse(read("schema/lock.json")), currentLock());
});
