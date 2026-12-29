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
  viewDependencies,
} from "./derive.js";
export { suggestName } from "./names.js";
export { compilePattern, patternProblem } from "./pattern.js";
export { RESERVED_ERROR_CODES } from "./rules.js";
export { compareDecimals, parseValue, SCALAR_TYPES } from "./values.js";

export const FORMAT = "vard/1";

/**
 * Checks a parsed vard/1 document.
 * The rules only run on a document with the right structure, so fix those errors first.
 */
export function validate(doc) {
  const structure = checkStructure(doc).map((d) => ({ severity: "error", ...d }));
  const found = structure.length > 0 ? structure : checkRules(doc);
  const errors = found.filter((d) => d.severity === "error");
  return { valid: errors.length === 0, errors, warnings: found.filter((d) => d.severity === "warning") };
}
