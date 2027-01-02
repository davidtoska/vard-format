// The reference server passes the suite, and every deliberate fault makes it fail.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { APPS, loadApp, runSuite } from "../conformance/runner.js";
import { validate } from "../src/index.js";
import { start } from "./reference/start.js";

const inApp = Object.fromEntries(APPS.map((app) => [app, loadApp(app, "suite").tests.map((t) => t.id)]));

/** The problems found by the tests with these ids, or by every test. */
async function problems(faults, ids) {
  const server = await start({ faults });
  try {
    const results = [];
    for (const app of APPS) {
      if (!ids) results.push(...(await runSuite({ app, url: server.url })));
      for (const id of ids ?? []) {
        if (!inApp[app].includes(id)) continue;
        const found = await runSuite({ app, url: server.url, only: id });
        results.push(...found.filter((r) => r.id === id));
      }
    }
    return results.filter((r) => r.problem);
  } finally {
    server.close();
  }
}

/** `planner` has these on purpose: an unknown forbid, and an unknown condition of an error, must stop the caller. */
const WARNINGS = {
  planner: [
    "NULLABLE_IN_FORBID /entities/Task/visibility/row/forbid/0/left",
    "NULLABLE_IN_FORBID /commands/task.escalate/errors/AlreadyUrgent/when/arg/left",
    "NULLABLE_IN_FORBID /commands/task.plan/access/forbid/0/left",
  ],
};
for (const app of APPS) {
  test(`${app} is a valid document, and has no warnings but those the README lists`, () => {
    const { errors, warnings } = validate(loadApp(app, "app"));
    assert.deepEqual(errors, []);
    const expected = WARNINGS[app] ?? [];
    assert.deepEqual(warnings.map((w) => `${w.code} ${w.path}`), expected);
    const readme = readFileSync(new URL("../conformance/README.md", import.meta.url), "utf8");
    for (const w of expected) assert.ok(readme.includes(`\`${w.split(" ")[1]}\``), w);
  });
}

test("the reference server passes every test", async () => {
  assert.deepEqual(await problems([]), []);
});

/** Each fault, and the tests that must notice it. */
const FAULTS = {
  "show-hidden-fields": ["read.own-salary-only"],
  "null-instead-of-omitted": ["read.own-salary-only"],
  "ignore-forbid": ["read.field-forbid-for-agents"],
  "empty-instead-of-forbidden": ["read.never-allowed-is-forbidden", "totals.never-allowed-is-403"],
  "filter-sees-hidden": ["filter.cannot-probe-hidden-field", "list.hidden-in-filter"],
  "two-valued-logic": ["filter.null-is-unknown"],
  "ignore-writes": ["write.handler-cannot-write-unlisted-field"],
  "limits-only-on-input": ["write.field-limits-hold-for-handlers"],
  "no-rollback": ["error.declared-rolls-back"],
  "payload-error-is-the-callers": ["error.wrong-event-payload-is-internal"],
  "set-null-keeps-version": ["delete.set-null"],
  "version-before-access": ["version.access-comes-first"],
  "reveal-hidden-target": ["target.hidden-looks-missing"],
  "no-replay": ["idempotency.replay"],
  "download-ignores-field-policy": ["file.hidden-field-cannot-be-downloaded"],
  "steal-files": ["file.cannot-use-someone-elses-upload"],
  "trust-content-type": ["file.content-must-match-type"],
  "count-before-visibility": ["totals.hidden-rows-not-counted", "totals.groups", "totals.reference-name"],
  "count-hidden-reference": ["totals.hidden-reference-not-counted"],
  "list-hidden-reference": ["include.hidden-reference-not-listed"],
  "include-counts-before-where": ["totals.two-relations-one-key"],
  "include-sorts-by-fields-only": ["totals.include-groups"],
  "no-rows-no-totals": ["totals.no-rows", "totals.include-one-object"],
  "skip-null-groups": ["totals.null-group"],
  "groups-lose-their-option": ["totals.option-of-a-group"],
  "groups-show-hidden-rows": ["totals.hidden-row-of-a-group"],
  "partial-sum": ["totals.partial-sum-left-out", "totals.left-out-sorts-last"],
  "sum-of-nothing-for-everyone": ["totals.never-readable-sum-left-out", "totals.never-readable-sum-in-an-include"],
  "sum-of-rows-never-seen": ["totals.rows-never-seen-are-none"],
  "sum-through-float": ["totals.decimal-exact", "totals.int-out-of-range"],
  "groups-tie-without-case": ["totals.case-across-pages", "totals.sort-by-sum-across-pages"],
  "cursor-loses-rows-after-null": ["totals.left-out-across-pages"],
  "cursor-never-reaches-null": ["totals.left-out-across-pages", "totals.null-group-across-pages"],
  "count-rows-not-groups": ["totals.count-of-groups"],
  "totals-are-not-invalidated": ["totals.invalidates"],
  "enum-sorts-as-text": ["sort.enum-declared", "page.enum-across-pages", "sort.enum-in-an-include"],
  "dir-is-optional": ["sort.dir-missing"],
  "no-start-options": ["options.start-values", "options.start-value-can-be-used"],
  "start-options-overwrite": ["options.start-value-not-changed"],
  "accept-unknown-user": ["caller.not-a-stored-user", "file.download-not-a-stored-user"],
  "accept-credentials-for-an-anonymous-client": ["caller.credentials-for-an-anonymous-client"],
  "names-from-the-prototype": ["value.name-that-every-object-has"],
  "accept-unknown-user-at-options": ["caller.not-a-stored-user"],
  "accept-unknown-user-at-files": ["caller.not-a-stored-user", "file.download-not-a-stored-user"],
  "accept-bad-utf8": ["body.bad-utf8"],
  "same-key-twice-is-bad": ["body.same-key-twice"],
  "full-lower-case": ["filter.lower-case-sigma"],
  "files-across-clients": ["file.other-client-same-user"],
  "input-references-are-looked-up": ["value.reference-is-not-looked-up"],
  "no-rules": ["error.rules", "error.rule-in-a-list", "error.rules-of-a-view", "list.item-constraint"],
  "conflict-names-nothing": ["unique.names-the-input", "reference.names-the-input"],
  "conflict-names-every-field": ["unique.does-not-name-another-field", "constraint.does-not-name-another-field"],
  "deletion-names-the-reference": ["reference.stopped-deletion-names-nothing"],
  "invariant-is-named": ["invariant.is-not-named"],
  "hash-after-defaults": ["idempotency.default-past-midnight"],
  "hash-without-variable-defaults": ["idempotency.sent-value-with-a-variable-default"],
  "access-before-replay": ["idempotency.replayed-after-access-is-lost"],
  "remember-outside-errors": ["idempotency.outside-service-down"],
  "outside-errors-are-internal": ["idempotency.outside-service-down"],
  "when-before-replay": ["when.replayed"],
  "when-before-access": ["when.after-access"],
  "when-before-version": ["when.after-version"],
  "when-after-options": ["when.before-options"],
  "when-after-handler": ["when.nothing-stored"],
  "when-in-written-order": ["when.first-by-name"],
  "when-true-before-unknown": ["when.unknown-and-true-are-one-order"],
  "when-ignored": ["when.stops-with-code", "when.exists", "when.input-without-target", "today.in-when"],
  "when-tells-the-condition": ["when.does-not-say-what-was-compared"],
  "when-tells-what-exists": ["when.does-not-say-what-was-compared"],
  "when-names-the-inputs": ["when.does-not-say-what-was-compared"],
  "handler-cannot-use-a-when-code": ["when.handler-stops-with-the-same-code"],
  "when-always-stops": ["when.passes"],
  "unknown-when-passes": ["when.unknown-stops"],
  "when-sees-visible-rows": ["when.exists-sees-stored-rows"],
  "unknown-forbid-passes": ["forbid.unknown-hides-the-row", "forbid.unknown-stops-the-command"],
  "lists-start-as-null": ["list.default-empty"],
  "lists-are-sets": ["list.order-kept"],
  "lists-grow": ["list.replaced"],
  "list-read-as-text": ["list.in-is-exact"],
  "list-read-to-its-first-value": ["list.in"],
  "null-in-empty-is-false": ["list.null-in-empty-is-unknown"],
  "today-in-utc": ["today.winter", "today.summer", "today.in-where", "today.in-access", "default.input"],
  "days-of-24-hours": ["today.days-over-summer-time", "today.days-back"],
  "no-variable-default-when-stored": ["default.stored-row"],
  "params-have-no-variable-default": ["default.param"],
  "caller-never-asks-to-sign-in": ["caller.no-anonymous-client"],
  "caller-tells-the-role": ["caller.each-role"],
  "caller-ignores-clients": ["caller.no-other-client", "caller.no-credentials"],
  "caller-ignores-where": ["caller.view-closed-by-where"],
  "caller-lists-every-set": ["caller.choice-sets"],
  "caller-lists-sets-of-other-clients": ["caller.choice-sets"],
  "caller-looks-at-options": ["can.options-and-files-not-looked-at"],
  "caller-looks-at-files": ["can.options-and-files-not-looked-at"],
  "caller-can-be-stored": ["caller.no-store"],
  "caller-ignores-when": ["can.state", "can.related-rows"],
  "caller-when-sees-visible-rows": ["can.exists-sees-stored-rows"],
  "caller-ignores-access": ["can.owner-only", "can.input-sent-is-exact", "can.unknown-forbid-is-false"],
  "caller-takes-unknown-commands": ["can.unknown-command-is-false"],
  "caller-takes-missing-as-null": ["can.input-not-sent-is-any"],
  "caller-fills-defaults": ["can.default-is-not-known"],
  "caller-skips-wrong-input": ["can.wrong-input-is-false"],
  "caller-takes-missing-row-as-unknown": ["can.hidden-and-missing-are-false"],
  "caller-reads-hidden-row": ["can.allow-hidden-tells-nothing"],
  "caller-takes-any-form": ["can.wrong-form-is-422"],
  "caller-without-limit": ["can.too-many-is-422"],
  "caller-reads-checks-before-the-limit": ["can.too-many-of-the-wrong-form"],
  "caller-changes-rows": ["can.changes-nothing"],
};
for (const [fault, ids] of Object.entries(FAULTS)) {
  test(`the suite notices ${fault}`, async () => {
    const failed = (await problems([fault], ids)).map((r) => r.id);
    assert.deepEqual(failed.sort(), [...ids].sort(), "these tests must fail");
  });
}

test("every test of planner is known to notice a wrong implementation", () => {
  const noticed = new Set(Object.values(FAULTS).flat());
  const known = Object.values(inApp).flat();
  assert.deepEqual([...noticed].filter((id) => !known.includes(id)), []);
  assert.deepEqual(inApp.planner.filter((id) => !noticed.has(id)), []);
});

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
