// The reference server passes the suite, and every deliberate fault makes it fail.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { APPS, loadApp, runSuite } from "../conformance/runner.js";
import { validate } from "../src/index.js";
import { start } from "./reference/start.js";

async function failures(faults) {
  const server = await start({ faults });
  try {
    const results = [];
    for (const app of APPS) results.push(...(await runSuite({ app, url: server.url })));
    return results.filter((r) => r.problem);
  } finally {
    server.close();
  }
}

for (const app of APPS) {
  test(`${app} is a valid document without warnings`, () => {
    const { errors, warnings } = validate(loadApp(app, "app"));
    assert.deepEqual([...errors, ...warnings], []);
  });
}

test("the reference server passes every test", async () => {
  assert.deepEqual(await failures([]), []);
});

/** Each fault, and one test that must notice it. */
const FAULTS = {
  "show-hidden-fields": "read.own-salary-only",
  "null-instead-of-omitted": "read.own-salary-only",
  "ignore-forbid": "read.field-forbid-for-agents",
  "empty-instead-of-forbidden": "read.never-allowed-is-forbidden",
  "filter-sees-hidden": "filter.cannot-probe-hidden-field",
  "two-valued-logic": "filter.null-is-unknown",
  "ignore-writes": "write.handler-cannot-write-unlisted-field",
  "limits-only-on-input": "write.field-limits-hold-for-handlers",
  "no-rollback": "error.declared-rolls-back",
  "payload-error-is-the-callers": "error.wrong-event-payload-is-internal",
  "set-null-keeps-version": "delete.set-null",
  "version-before-access": "version.access-comes-first",
  "reveal-hidden-target": "target.hidden-looks-missing",
  "no-replay": "idempotency.replay",
  "download-ignores-field-policy": "file.hidden-field-cannot-be-downloaded",
  "steal-files": "file.cannot-use-someone-elses-upload",
  "trust-content-type": "file.content-must-match-type",
};
for (const [fault, id] of Object.entries(FAULTS)) {
  test(`the suite notices ${fault}`, async () => {
    const failed = (await failures([fault])).map((r) => r.id);
    assert.ok(failed.includes(id), `expected ${id} to fail, but only these did: ${failed.join(", ")}`);
  });
}

test("the command line reports failures with exit code 1", async () => {
  const server = await start({ faults: ["steal-files"] });
  const script = fileURLToPath(new URL("../conformance/run.js", import.meta.url));
  const run = (...args) =>
    new Promise((done) => execFile(process.execPath, [script, ...args], (err, out) => done([err?.code ?? 0, out])));
  try {
    const [code, out] = await run("--url", server.url);
    assert.equal(code, 1);
    assert.match(out, /FAIL casework: file\.cannot-use-someone-elses-upload/);
    assert.equal((await run("--url", server.url, "--app", "staff"))[0], 0);
    assert.equal((await run("--url", "http://localhost:1"))[0], 2);
    assert.equal((await run("--url", server.url, "--only", "no-such-test"))[0], 1);
  } finally {
    server.close();
  }
});
