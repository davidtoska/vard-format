// Runs a conformance suite against any implementation, over HTTP only. See conformance/README.md.
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

export const APPS = ["staff", "casework", "planner"];
export const loadApp = (app, file) =>
  JSON.parse(readFileSync(new URL(`./apps/${app}/${file}.json`, import.meta.url), "utf8"));

const MATCHERS = {
  any: () => true,
  text: (v) => typeof v === "string" && v.length > 0,
  uuid: (v) => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v),
};
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Replaces {{name}} in every text. A text that is only {{name}} takes the value as it is.
 * { "$repeat": n, "value": v } becomes a list with v n times.
 */
function fill(value, names) {
  if (typeof value === "string") {
    const whole = /^\{\{(\w+)\}\}$/.exec(value);
    const get = (n) => {
      if (!Object.hasOwn(names, n)) throw new Error(`Unknown name {{${n}}}.`);
      return names[n];
    };
    return whole ? get(whole[1]) : value.replace(/\{\{(\w+)\}\}/g, (_, n) => get(n));
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, names));
  if (isObject(value) && value.$repeat) return Array(value.$repeat).fill(fill(value.value, names));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, names)]));
  return value;
}

/** The first difference as a text, or null. Objects must have exactly the expected keys. */
function difference(actual, expected, path = "body") {
  if (isObject(expected) && typeof expected.$is === "string") {
    return MATCHERS[expected.$is](actual) ? null : `${path}: expected ${expected.$is}, got ${JSON.stringify(actual)}`;
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (actual.length !== expected.length) {
      return `${path}: expected ${expected.length} items, got ${actual.length}: ${JSON.stringify(actual)}`;
    }
    for (const [i, e] of expected.entries()) {
      const d = difference(actual[i], e, `${path}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (isObject(expected) && isObject(actual)) {
    for (const k of Object.keys(actual)) if (!Object.hasOwn(expected, k)) return `${path}.${k}: must not be there`;
    for (const [k, e] of Object.entries(expected)) {
      if (!Object.hasOwn(actual, k)) return `${path}.${k}: is missing`;
      const d = difference(actual[k], e, `${path}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return isDeepStrictEqual(actual, expected)
    ? null
    : `${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
}

/** An entry of `errors` without the text for people, and the order in which entries are compared. */
const rule = ({ message, ...rest }) => rest;
const byField = (a, b) => (JSON.stringify([a.field, a.rule]) < JSON.stringify([b.field, b.rule]) ? -1 : 1);

function checkErrors(json, expected) {
  if (expected === null) return json.errors === undefined ? null : `errors: must not be there, got ${JSON.stringify(json.errors)}`;
  if (!Array.isArray(json.errors)) return "errors: is missing";
  if (json.errors.some((e) => !MATCHERS.text(e.message))) return "errors: every entry must have a message";
  return difference(json.errors.map(rule).sort(byField), [...expected].sort(byField), "errors");
}

const at = (value, path) => path.split(".").reduce((v, k) => v?.[k], value);

function request(base, step, suite, names) {
  const headers = { ...fill(step.headers ?? {}, names) };
  if (step.as) headers["Vard-Conformance-Actor"] = JSON.stringify(fill(suite.actors[step.as], names));
  const method = step.get ? "GET" : (step.method ?? "POST");
  let body;
  if (step.json !== undefined) {
    headers["Content-Type"] ??= "application/json";
    body = JSON.stringify(fill(step.json, names));
  } else if (step.text !== undefined) body = step.text;
  else if (step.base64 !== undefined) body = Buffer.from(step.base64, "base64");
  if (step.pad_to) body = Buffer.concat([body, Buffer.alloc(step.pad_to - body.length)]);
  return fetch(base + fill(step.get ?? step.post, names), { method, headers, body });
}

async function checkStep(base, step, suite, names) {
  const res = await request(base, step, suite, names);
  const bytes = Buffer.from(await res.arrayBuffer());
  const { expect } = step;
  const shown = bytes.toString("utf8", 0, 1200).slice(0, 300);
  const all = bytes.toString("utf8");
  if (res.status !== expect.status) return `status: expected ${expect.status}, got ${res.status}: ${shown}`;
  for (const [h, v] of Object.entries(expect.headers ?? {})) {
    if (res.headers.get(h) !== v) return `header ${h}: expected ${JSON.stringify(v)}, got ${res.headers.get(h)}`;
  }
  if (expect.status === 204) return null;
  if (expect.base64 !== undefined) {
    return bytes.equals(Buffer.from(expect.base64, "base64")) ? null : "body: the file has the wrong content";
  }
  const type = (res.headers.get("content-type") ?? "").split(";")[0];
  let json;
  try {
    json = JSON.parse(all);
  } catch {
    return `body: is not JSON: ${shown}`;
  }
  if (expect.code) {
    if (type !== "application/problem+json") return `content type: expected application/problem+json, got ${type}`;
    if (json.code !== expect.code) return `code: expected ${expect.code}, got ${json.code}`;
    if (json.status !== expect.status) return `body.status: expected ${expect.status}, got ${json.status}`;
    if (expect.fields) {
      const fields = (json.errors ?? []).map((e) => e.field).sort();
      const d = difference(fields, [...expect.fields].sort(), "errors");
      if (d) return d;
    }
    if (expect.errors !== undefined) {
      const d = checkErrors(json, expect.errors);
      if (d) return d;
    }
    if (expect.not_in_body && all.includes(expect.not_in_body)) return `body: must not contain "${expect.not_in_body}"`;
  } else {
    if (type !== "application/json") return `content type: expected application/json, got ${type}`;
    if (expect.json !== undefined) {
      const d = difference(json, fill(expect.json, names));
      if (d) return d;
    }
    if (expect.items !== undefined) {
      const d = difference(json.items, fill(expect.items, names), "items");
      if (d) return d;
    }
    if (expect.data !== undefined) {
      const d = difference(json.data, fill(expect.data, names), "data");
      if (d) return d;
    }
    for (const [path, value] of Object.entries(expect.at ?? {})) {
      const d = difference(at(json, path), fill(value, names), path);
      if (d) return d;
    }
  }
  for (const [name, path] of Object.entries(step.save ?? {})) names[name] = at(json, path);
  return null;
}

async function checkState(base, expected, names) {
  const res = await fetch(`${base}/_conformance/state`);
  if (res.status !== 200) return `_conformance/state answered ${res.status}`;
  const { rows, events } = await res.json();
  for (const [entity, n] of Object.entries(expected.count ?? {})) {
    if (rows[entity]?.length !== n) return `stored ${entity}: expected ${n} rows, got ${rows[entity]?.length}`;
  }
  for (const [entity, list] of Object.entries(fill(expected.rows ?? {}, names))) {
    for (const want of list) {
      const row = rows[entity]?.find((r) => r.id === want.id);
      if (!row) return `stored ${entity} ${want.id}: is missing`;
      for (const [f, v] of Object.entries(want)) {
        const d = difference(row[f], v, `stored ${entity}.${f}`);
        if (d) return d;
      }
    }
  }
  return expected.events ? difference(events, fill(expected.events, names), "events") : null;
}

/** Runs one suite. Returns [{ app, id, spec, problem }], where problem is null for a pass. */
export async function runSuite({ app, url, only }) {
  const suite = loadApp(app, "suite");
  const base = url.replaceAll("{app}", app).replace(/\/$/, "");
  const results = [];
  for (const test of suite.tests) {
    if (only && !test.id.includes(only)) continue;
    const names = { ...suite.names };
    let problem = null;
    try {
      const reset = await fetch(`${base}/_conformance/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fill({ ...suite.seed, ...(test.now ? { now: test.now } : {}) }, names)),
      });
      if (reset.status !== 204) problem = `_conformance/reset answered ${reset.status}, expected 204`;
      for (const [i, step] of test.steps.entries()) {
        if (problem) break;
        problem = await checkStep(base, step, suite, names);
        if (problem && test.steps.length > 1) problem = `step ${i + 1}: ${problem}`;
      }
      if (!problem && test.state) problem = await checkState(base, test.state, names);
    } catch (err) {
      problem = `${err.message}${err.cause ? ` (${err.cause.code ?? err.cause.message})` : ""}`;
    }
    results.push({ app, id: test.id, spec: test.spec, problem });
  }
  return results;
}
