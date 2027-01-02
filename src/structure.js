// Checks a document against the JSON Schema. Supports exactly the keywords the schema uses,
// so the validator needs no dependencies and gives better messages than a general one.
import schema from "../schema/vard-1.schema.json" with { type: "json" };
import { describeStyle, didYouMean, isNameRule, suggestName } from "./names.js";

const DEFS = schema.$defs;

/** Words an author may guess, and the key that does it. Given only where that key can be used. */
const MEANT = {
  group_by: "totals",
  groupBy: "totals",
  aggregate: "totals",
  timezone: "time_zone",
  timeZone: "time_zone",
  seed: "options",
};

/** What a status above 499 is told. Only the handler can know that an outside service failed. */
const ABOVE_499 = {
  plain: "Must be from 400 to 499, or 502, 503 or 504 when an outside service gave no usable answer, is down or is too slow.",
  when: 'Must be from 400 to 499. 502, 503 and 504 are for an outside service that the handler called, so they cannot have a "when".',
};

/** What to write instead of a text with the wrong form, where a pattern says it badly. */
const FORMS = {
  time_zone: "Use a name from the IANA time zone database, such as Europe/Oslo, or UTC.",
  color: "Use # and six hexadecimal digits, such as #0a66c2.",
};
const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
export const pointer = (path, key) =>
  `${path}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;

function hasType(value, type) {
  if (type === "integer") return Number.isInteger(value);
  return typeOf(value) === type;
}

function check(node, value, path, out) {
  if (node.$ref) {
    const name = node.$ref.slice("#/$defs/".length);
    if (isNameRule(name)) return checkName(name, value, path, out);
    return check(DEFS[name], value, path, out);
  }
  const report = (message, code = "SCHEMA") => out.push({ code, path, message });

  if (node.oneOf) {
    // Report the closest alternative: the one that agrees on the most keys, then has the fewest errors.
    const results = node.oneOf.map((option) => {
      const errors = [];
      check(option, value, path, errors);
      return { errors, score: affinity(option, value) };
    });
    if (results.some((r) => r.errors.length === 0)) return;
    results.sort((a, b) => b.score - a.score || a.errors.length - b.errors.length);
    out.push(...results[0].errors);
    return;
  }
  for (const part of node.allOf ?? []) check(part, value, path, out);
  if (node.anyOf) {
    const results = node.anyOf.map((option) => {
      const errors = [];
      check(option, value, path, errors);
      return errors;
    });
    // The last alternative is the usual one, so its errors are the ones to show.
    if (results.every((errors) => errors.length > 0)) out.push(...results.at(-1));
    return;
  }
  if (node.const !== undefined && value !== node.const) {
    if (node.const === "request.today") return report('Only "request.today" can have "days".');
    return report(`Must be ${JSON.stringify(node.const)}.`);
  }
  if (node.enum && !node.enum.includes(value)) {
    // An enum of numbers, such as 502, 503 and 504, has no spelling to come close to.
    const texts = node.enum.filter((o) => typeof o === "string");
    return report(
      `Must be one of: ${node.enum.join(", ")}.${typeof value === "string" ? didYouMean(value, texts) : ""}`,
    );
  }
  if (node.type) {
    const types = [node.type].flat();
    if (!types.some((t) => hasType(value, t))) {
      return report(`Must be ${types.join(" or ")}, not ${typeOf(value)}.`);
    }
  }
  if (typeof value === "string") {
    if (node.minLength !== undefined && value.length < node.minLength) report("Must not be empty.");
    if (node.maxLength !== undefined && [...value].length > node.maxLength) {
      report(`Must have at most ${node.maxLength} characters.`);
    }
    if (node.pattern && !new RegExp(node.pattern, "u").test(value)) {
      // "row.owner.name" where a variable belongs: the mistake is the path, not the spelling.
      if (path.endsWith("/var") && /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(value)) {
        return report(
          `"${value}" is a path to a related row. A variable names one field of one row, such as row.owner_id. A field of a related row is read with "exists".`,
        );
      }
      const key = path.slice(path.lastIndexOf("/") + 1);
      const form = Object.hasOwn(FORMS, key) ? FORMS[key] : null;
      report(`"${value}" does not have the right form${form ? `. ${form}` : ` (${node.pattern}).`}`);
    }
  } else if (typeof value === "number") {
    if (node.minimum !== undefined && value < node.minimum) report(`Must be at least ${node.minimum}.`);
    if (node.maximum !== undefined && value > node.maximum) {
      const rule = path.endsWith("/status") ? "when" : "plain";
      report(node === DEFS.ErrorStatus ? ABOVE_499[rule] : `Must be at most ${node.maximum}.`);
    }
  } else if (Array.isArray(value)) {
    if (node.minItems && value.length < node.minItems) {
      report(
        /\/fields$/.test(path) && path.startsWith("/views/")
          ? 'Must not be empty. Only something with "totals" can leave out every field, and then gives one row.'
          : "Must not be empty.",
      );
    }
    if (node.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) {
      report("Must not contain the same value twice.");
    }
    if (node.items) for (const [i, v] of value.entries()) check(node.items, v, pointer(path, i), out);
  } else if (typeOf(value) === "object") {
    checkObject(node, value, path, out, report);
  }
}

function checkObject(node, value, path, out, report) {
  const props = node.properties ?? {};
  const keys = Object.keys(value);
  if (node.minProperties && keys.length < node.minProperties) report("Must not be empty.");
  for (const key of node.required ?? []) {
    if (!Object.hasOwn(value, key)) report(`"${key}" is missing.`);
  }
  for (const key of keys) {
    const at = pointer(path, key);
    if (Object.hasOwn(props, key)) check(props[key], value[key], at, out);
    else if (node.additionalProperties === false) {
      out.push({
        code: "UNKNOWN_KEY",
        path: at,
        message: `"${key}" is not part of the format here.${
          Object.hasOwn(MEANT, key) && Object.hasOwn(props, MEANT[key])
            ? ` Use "${MEANT[key]}".`
            : didYouMean(key, Object.keys(props))
        }`,
      });
    } else {
      if (node.propertyNames) check(node.propertyNames, key, at, out);
      if (node.additionalProperties) check(node.additionalProperties, value[key], at, out);
    }
  }
}

function checkName(rule, value, path, out) {
  if (typeof value !== "string") {
    out.push({ code: "SCHEMA", path, message: `Must be string, not ${typeOf(value)}.` });
    return;
  }
  const node = DEFS[rule];
  if (new RegExp(node.pattern, "u").test(value) && value.length <= node.maxLength) return;
  // "owner.name" where a field is listed: the mistake is the path, and no spelling of it is a field.
  const listed = rule === "SnakeName" && value.includes(".") && /^\/views\/.*\/(sort_by|fields)\/\d+(\/field)?$/.exec(path);
  if (listed) {
    const message =
      listed[1] === "sort_by"
        ? `"${value}" is a path to a related row. Rows are sorted by fields of their own entity only: a view by the fields of its "from" entity, and an include by the fields of the rows it gives.`
        : `"${value}" is a path to a related row. "fields" lists fields of the entity itself. The fields of a related row are listed in an "include".`;
    out.push({ code: "INVALID_NAME", path, message });
    return;
  }
  const reason =
    value.length > node.maxLength
      ? `is longer than ${node.maxLength} characters`
      : /\s/u.test(value)
        ? "has a space in it"
        : "is not a valid name here";
  const suggestion = suggestName(rule, value);
  out.push({
    code: "INVALID_NAME",
    path,
    message: `"${value}" ${reason}. Use ${describeStyle(rule)}.${suggestion ? ` Did you mean "${suggestion}"?` : ""}`,
  });
}

function affinity(option, value) {
  const node = option.$ref ? DEFS[option.$ref.slice("#/$defs/".length)] : option;
  if (typeOf(value) !== "object") return node.type && [node.type].flat().some((t) => hasType(value, t)) ? 1 : 0;
  const op = node.properties?.op;
  if (op && value.op !== undefined) {
    if (op.const === value.op || op.enum?.includes(value.op)) return 100;
  }
  return Object.keys(value).filter((k) => k !== "op" && Object.hasOwn(node.properties ?? {}, k)).length;
}

export function checkStructure(doc) {
  if (typeOf(doc) !== "object") {
    return [{ code: "SCHEMA", path: "", message: "The document must be a JSON object." }];
  }
  if (doc.format !== undefined && doc.format !== "vard/1") {
    return [
      {
        code: "UNSUPPORTED_FORMAT",
        path: "/format",
        message: `Expected "vard/1", got ${JSON.stringify(doc.format)}.`,
      },
    ];
  }
  const out = [];
  check(schema, doc, "", out);
  return out;
}
