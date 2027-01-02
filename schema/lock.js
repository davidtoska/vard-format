// Writes schema/lock.json. See "Lock" in spec/6-versioning.md.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const FILES = [
  "schema/vard-1.schema.json",
  "src/index.d.ts",
  "conformance/validation/base.json",
  "conformance/validation/cases.json",
  ...["staff", "casework", "planner"].flatMap((a) => ["app.json", "handlers.md", "suite.json"].map((f) => `conformance/apps/${a}/${f}`)),
];

export function currentLock() {
  const { version } = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
  const files = {};
  for (const f of FILES) {
    const text = readFileSync(new URL(f, root), "utf8").replaceAll("\r\n", "\n");
    files[f] = createHash("sha256").update(text).digest("hex");
  }
  return { version, files };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  writeFileSync(new URL("schema/lock.json", root), `${JSON.stringify(currentLock(), null, 2)}\n`);
  console.log("Updated schema/lock.json");
}
