// The value types of vard/1: what a value looks like in JSON and what its canonical form is.
import { compilePattern } from "./pattern.js";

export const SCALAR_TYPES = [
  "uuid",
  "string",
  "int",
  "float",
  "decimal",
  "bool",
  "date",
  "timestamp",
  "email",
  "json",
  "file",
];

export const MAX_ARRAY_ITEMS = 1000;
const MAX_DECIMAL_DIGITS = 18;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIMESTAMP =
  /^(\d{4}-\d{2}-\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(\.\d+)?([Zz]|[+-](\d{2}):(\d{2}))$/;
const DECIMAL = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?$/;

const broke = (rule, message, more) => ({ ok: false, message, rule, ...more });
const bad = (message) => broke("type", message);
const good = (value) => ({ ok: true, value });

/** The length of a text is its number of Unicode code points. */
export const textLength = (s) => [...s].length;

function isDate(s) {
  const m = DATE.exec(s);
  if (!m || m[1] === "0000") return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function parseTimestamp(s) {
  const m = TIMESTAMP.exec(s);
  if (!m || !isDate(m[1])) return null;
  if (Number(m[2]) > 23 || Number(m[3]) > 59 || Number(m[4]) > 59) return null;
  if (m[7] !== undefined && (Number(m[7]) > 23 || Number(m[8]) > 59)) return null;
  const ms = (m[5] ?? ".").slice(1, 4).padEnd(3, "0");
  const zone = m[6].toUpperCase();
  const d = new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${ms}${zone}`);
  if (Number.isNaN(d.getTime())) return null;
  const iso = d.toISOString();
  return iso.length === 24 && !iso.startsWith("0000") ? iso : null;
}

/** Canonical text with exactly `scale` decimals, or null. */
export function canonicalDecimal(s, scale) {
  const m = DECIMAL.exec(s);
  if (!m) return null;
  const fraction = m[3] ?? "";
  if (fraction.length > scale) return null;
  const padded = fraction.padEnd(scale, "0");
  const whole = m[2] === "0" ? "" : m[2];
  if (whole.length + scale > MAX_DECIMAL_DIGITS) return null;
  const zero = whole === "" && /^0*$/.test(padded);
  return `${zero ? "" : m[1]}${m[2]}.${padded}`;
}

/** Orders two decimal texts by value, whatever their number of decimals. */
export function compareDecimals(a, b) {
  const units = (s) => {
    const [w, f = ""] = s.split(".");
    return BigInt(w + f.padEnd(MAX_DECIMAL_DIGITS, "0"));
  };
  const x = units(a);
  const y = units(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

function isEmail(s) {
  const at = s.lastIndexOf("@");
  return at > 0 && at < s.length - 1 && textLength(s) <= 254 && !/[\s@]/u.test(s.replace("@", ""));
}

function checkText(s) {
  if (s.includes("\u0000")) return "Must not contain the character U+0000.";
  if (!s.isWellFormed()) return "Must be valid Unicode.";
  return null;
}

function parseScalar(field, value, types) {
  const { type } = field;
  const text = typeof value === "string";
  if (text) {
    const problem = checkText(value);
    if (problem) return bad(problem);
  }
  switch (type) {
    case "uuid":
    case "file":
      return text && UUID.test(value) ? good(value.toLowerCase()) : bad("Must be a UUID.");
    case "string":
      return text ? good(value) : bad("Must be a text.");
    case "email":
      return text && isEmail(value) ? good(value) : bad("Must be an email address.");
    case "int":
      return Number.isSafeInteger(value)
        ? good(value === 0 ? 0 : value)
        : bad("Must be a whole number.");
    case "float":
      return Number.isFinite(value) ? good(value === 0 ? 0 : value) : bad("Must be a number.");
    case "decimal": {
      const d = text ? canonicalDecimal(value, field.scale) : null;
      return d === null
        ? bad(`Must be a decimal number in a text, with at most ${field.scale} decimals.`)
        : good(d);
    }
    case "bool":
      return typeof value === "boolean" ? good(value) : bad("Must be true or false.");
    case "date":
      return text && isDate(value) ? good(value) : bad("Must be a date, such as 2026-05-01.");
    case "timestamp": {
      const t = text ? parseTimestamp(value) : null;
      return t === null ? bad("Must be an RFC 3339 time with a time zone.") : good(t);
    }
    case "json":
      return good(value);
    default: {
      const values = (Object.hasOwn(types ?? {}, type) && types[type].values) || [];
      return text && values.includes(value)
        ? good(value)
        : bad(`Must be one of: ${values.join(", ")}.`);
    }
  }
}

/** The first limit that the value breaks, as a result, or null. */
function checkConstraints(field, value) {
  const c = field.constraints;
  if (!c) return null;
  const over = (rule, message) => broke(rule, message, { limit: c[rule] });
  if (typeof value === "string" && field.type !== "decimal") {
    const n = textLength(value);
    if (c.min_len !== undefined && n < c.min_len) return over("min_len", `Must have at least ${c.min_len} characters.`);
    if (c.max_len !== undefined && n > c.max_len) return over("max_len", `Must have at most ${c.max_len} characters.`);
    if (c.pattern !== undefined && !compilePattern(c.pattern).test(value)) {
      return broke("pattern", "Does not match the required pattern.");
    }
  }
  const cmp = field.type === "decimal" ? compareDecimals : (a, b) => a - b;
  if (c.min !== undefined && cmp(value, c.min) < 0) return over("min", `Must be at least ${c.min}.`);
  if (c.max !== undefined && cmp(value, c.max) > 0) return over("max", `Must be at most ${c.max}.`);
  return null;
}

/**
 * Checks one JSON value against a field definition.
 * Returns { ok: true, value } with the canonical value, or { ok: false, message, rule }, with
 * `limit` when the rule has one, and `item`, from 1, for a value in a list.
 */
export function parseValue(field, value, types = {}) {
  if (value === null) return field.nullable ? good(null) : broke("required", "Must not be null.");
  if (value === undefined) return broke("required", "Is required.");
  if (field.array) {
    if (!Array.isArray(value)) return bad("Must be a list.");
    if (value.length > MAX_ARRAY_ITEMS) {
      return broke("max_items", `Must have at most ${MAX_ARRAY_ITEMS} items.`, { limit: MAX_ARRAY_ITEMS });
    }
    const out = [];
    for (const [i, item] of value.entries()) {
      const r = parseValue({ ...field, array: false, nullable: false }, item, types);
      // A form can only mark the right value when the answer says which one it is.
      if (!r.ok) return { ...r, message: `Value ${i + 1} in the list: ${r.message}`, item: i + 1 };
      out.push(r.value);
    }
    return good(out);
  }
  const r = parseScalar(field, value, types);
  if (!r.ok) return r;
  return checkConstraints(field, r.value) ?? r;
}
