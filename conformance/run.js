#!/usr/bin/env node
import { parseArgs } from "node:util";
import { APPS, runSuite } from "./runner.js";

const USAGE = `Tests a vard/1 implementation over HTTP.

  node conformance/run.js --url http://localhost:3000/{app}

  --url <url>    Where the app runs. {app} is replaced with ${APPS.join(" or ")}.
  --app <name>   Test only one app. Needed when the url has no {app}.
  --only <text>  Run only tests whose id contains the text.
  --json         Print the results as JSON.
`;

let options;
try {
  options = parseArgs({
    options: {
      url: { type: "string" },
      app: { type: "string" },
      only: { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean" },
    },
  }).values;
} catch (err) {
  console.error(`${err.message}\n\n${USAGE}`);
  process.exit(2);
}
const { url, app, only, json, help } = options;
const wrong = !url || (app && !APPS.includes(app)) || (!app && !url.includes("{app}"));
if (help || wrong) {
  console[help ? "log" : "error"](USAGE);
  process.exit(help ? 0 : 2);
}

const results = [];
for (const name of app ? [app] : APPS) results.push(...(await runSuite({ app: name, url, only })));
const failed = results.filter((r) => r.problem);
if (json) console.log(JSON.stringify(results, null, 2));
else {
  for (const r of failed) console.log(`FAIL ${r.app}: ${r.id}\n     ${r.problem}\n     see ${r.spec}`);
  console.log(`${results.length - failed.length} of ${results.length} tests passed.`);
}
if (results.length === 0) console.error("No tests matched.");
process.exit(failed.length || results.length === 0 ? 1 : 0);
