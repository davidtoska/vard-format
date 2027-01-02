import { checkRules } from "./rules.js";
import { checkStructure } from "./structure.js";

export {
  CHOICE_FIELDS,
  commandChanges,
  commandInput,
  entityFields,
  entityRelations,
  invalidatedViews,
  SYSTEM_FIELD_NAMES,
  totalFields,
  viewDependencies,
} from "./derive.js";
export { suggestName } from "./names.js";
export { compilePattern, patternProblem } from "./pattern.js";
export { RESERVED_ERROR_CODES } from "./rules.js";
export { compareDecimals, parseValue, SCALAR_TYPES } from "./values.js";

export const FORMAT = "vard/1";

/**
 * The document without the views and commands that have errors in their structure, or null when
 * something else has one. Nothing in a document refers to a view or a command, so leaving one out
 * cannot give the rest an error it does not have. Leaving out an entity or a client could.
 */
function withoutBroken(doc, structure) {
  const broken = structure.map(({ path }) => path.split("/"));
  if (broken.some(([, part, name]) => (part !== "views" && part !== "commands") || name === undefined)) return null;
  const rest = { ...doc, views: { ...doc.views }, commands: { ...doc.commands } };
  for (const [, part, name] of broken) delete rest[part][name.replaceAll("~1", "/").replaceAll("~0", "~")];
  return rest;
}

/**
 * Checks a parsed vard/1 document.
 * A view or a command with an error in its structure is not checked further, but the rest of the
 * document is. With such an error anywhere else, only the errors in the structure are reported.
 */
export function validate(doc) {
  const structure = checkStructure(doc).map((d) => ({ severity: "error", ...d }));
  const rest = structure.length > 0 ? withoutBroken(doc, structure) : doc;
  const found = rest ? [...structure, ...checkRules(rest)] : structure;
  const errors = found.filter((d) => d.severity === "error");
  return { valid: errors.length === 0, errors, warnings: found.filter((d) => d.severity === "warning") };
}
