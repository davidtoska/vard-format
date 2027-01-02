// A reference server with a document, handlers and rows of its own, for one test.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createReference } from "./server.js";

/**
 * `run` gets `post(path, json, actor)`, where `actor` can replace the usual caller, `state()`, and
 * `send(path, init, actor)` for a request that is not JSON.
 */
export async function withServer({ doc, handlers, rows, now, actor }, run) {
  const server = createReference({ doc, handlers });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (path, { headers, ...init } = {}, as = actor) =>
    fetch(base + path, { ...init, headers: { "Vard-Conformance-Actor": JSON.stringify(as), ...headers } });
  const post = (path, json, as) => {
    const headers = { "Content-Type": "application/json", "Idempotency-Key": randomUUID() };
    return send(path, { method: "POST", headers, body: JSON.stringify(json) }, as);
  };
  try {
    assert.equal((await post("/_conformance/reset", { now, rows })).status, 204);
    await run(post, async () => (await fetch(`${base}/_conformance/state`)).json(), send);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
