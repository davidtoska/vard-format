// JSON Patch (RFC 6902) with add, replace and remove, which is all the cases use.
export function applyPatch(document, patch) {
  const doc = structuredClone(document);
  for (const { op, path, value } of patch) {
    const keys = path.split("/").slice(1).map((k) => k.replaceAll("~1", "/").replaceAll("~0", "~"));
    const last = keys.pop();
    const parent = keys.reduce((v, k) => v[k], doc);
    if (op !== "add" && !Object.hasOwn(parent, last)) throw new Error(`Nothing at ${path}`);
    if (op === "remove") Array.isArray(parent) ? parent.splice(Number(last), 1) : delete parent[last];
    else if (Array.isArray(parent) && op === "add") {
      parent.splice(last === "-" ? parent.length : Number(last), 0, structuredClone(value));
    } else parent[last] = structuredClone(value);
  }
  return doc;
}
