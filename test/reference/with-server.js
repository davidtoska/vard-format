// A reference server with a document, handlers and rows of its own, for one test.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createReference } from "./server.js";

/** `run` gets `post(path, json, actor)`, where `actor` can replace the usual caller, and `state()`. */
export async function withServer({ doc, handlers, rows, now, actor }, run) {
  const server = createReference({ doc, handlers });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, json, as = actor) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(),
        "Vard-Conformance-Actor": JSON.stringify(as),
      },
      body: JSON.stringify(json),
    });
  try {
    assert.equal((await post("/_conformance/reset", { now, rows })).status, 204);
    await run(post, async () => (await fetch(`${base}/_conformance/state`)).json());
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
