// Starts the reference server for the apps: node test/reference/start.js [port]
import { createServer, request } from "node:http";
import { APPS, loadApp } from "../../conformance/runner.js";
import { pathToFileURL } from "node:url";
import * as handlers from "./handlers.js";
import { createReference } from "./server.js";

export async function start({ port = 0, faults } = {}) {
  const servers = {};
  for (const app of APPS) {
    const server = createReference({ doc: loadApp(app, "app"), handlers: handlers[app], faults });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    servers[app] = server;
  }
  // One address for all the apps: /staff/..., /casework/... and /planner/...
  const front = createServer((req, res) => {
    const [, app, rest] = /^\/([^/]*)(\/.*)?$/.exec(req.url) ?? [];
    if (!Object.hasOwn(servers, app)) return res.writeHead(404).end();
    const to = { host: "127.0.0.1", port: servers[app].address().port, path: rest ?? "/", method: req.method, headers: req.headers };
    const forward = request(to, (reply) => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    forward.on("error", () => res.writeHead(502).end());
    req.pipe(forward);
  });
  await new Promise((done) => front.listen(port, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${front.address().port}/{app}`,
    close() {
      for (const s of [front, ...Object.values(servers)]) {
        s.close();
        s.closeAllConnections();
      }
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  console.log((await start({ port: Number(process.argv[2] ?? 3000) })).url);
}
