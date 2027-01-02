// Evaluates conditions with three outcomes: true, false and null (unknown). See spec/2-expressions.md.
import { compareDecimals, entityFields, entityRelations } from "../../src/index.js";

const codePoints = (s) => Array.from(s, (c) => c.codePointAt(0));
const compareText = (a, b) => {
  const x = codePoints(a);
  const y = codePoints(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
};

/** `types` is `types` of the document: an enum is ordered as its values are declared. */
export function compareValues(type, a, b, types = {}) {
  if (type === "decimal") return compareDecimals(a, b);
  if (Object.hasOwn(types, type)) return types[type].values.indexOf(a) - types[type].values.indexOf(b);
  if (typeof a === "string") return compareText(a, b);
  return Number(a) - Number(b);
}

/**
 * The simple lower case mapping of Unicode, one code point at a time. JavaScript has the full one: it
 * looks at the letters around a sigma, and gives two code points for one single letter, I with a dot.
 */
const lower = (s) => Array.from(s, (c) => (c === "\u0130" ? "i" : c.toLowerCase())).join("");

const dayFormats = new Map();
/** The day of a time in a time zone, and then `days` on in the calendar. */
export function dayIn(zone, now, days = 0) {
  if (!dayFormats.has(zone)) {
    dayFormats.set(zone, new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }));
  }
  const parts = Object.fromEntries(dayFormats.get(zone).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  const day = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + days);
  return new Date(day).toISOString().slice(0, 10);
}

function compare(op, type, a, b, fold) {
  if (a === null || b === null) return null;
  if (op === "in") return b.some((x) => compareValues(type, a, x) === 0);
  if (op === "contains") return b.length === 0 || fold(a).includes(fold(b));
  if (op === "starts_with") return fold(a).startsWith(fold(b));
  const c = compareValues(type, a, b);
  return { eq: c === 0, neq: c !== 0, lt: c < 0, lte: c <= 0, gt: c > 0, gte: c >= 0 }[op];
}

const and = (values) => (values.includes(false) ? false : values.includes(null) ? null : true);
const or = (values) => (values.includes(true) ? true : values.includes(null) ? null : false);
const not = (v) => (v === null ? null : !v);

const ACTOR_FIELDS = { id: { type: "uuid" }, role: { type: "string" }, kind: { type: "string" } };
const REQUEST_FIELDS = { now: { type: "timestamp" }, today: { type: "date" } };

/** rows: { rows(entity), related?(entity, row) } where related hides what the caller may not read. */
export function createEvaluator(doc, store, faults = new Set()) {
  const fieldsOf = (entity) => entityFields(doc, entity);

  const fold = faults.has("full-lower-case") ? (s) => s.toLowerCase() : lower;

  /** `request.today`, `days` later. */
  function today(now, days = 0) {
    const zone = faults.has("today-in-utc") ? "UTC" : doc.service.time_zone;
    if (!faults.has("days-of-24-hours")) return dayIn(zone, now, days);
    return dayIn(zone, new Date(Date.parse(now) + days * 86_400_000).toISOString());
  }

  function scopeFor(caller, extra = {}) {
    return {
      actor: { value: caller.actor, fields: ACTOR_FIELDS },
      request: { value: { now: caller.now }, fields: REQUEST_FIELDS },
      ...extra,
    };
  }
  const rowEntry = (entity, value) => ({ value, fields: fieldsOf(entity), entity });

  function operand(node, scope) {
    if (Object.hasOwn(node, "lit")) return { value: node.lit, type: null };
    const [root, name] = node.var.split(".");
    if (node.var === "request.today") return { value: today(scope.request.value.now, node.days), type: "date" };
    return { value: (Object.hasOwn(scope[root].value, name) ? scope[root].value[name] : null) ?? null, type: scope[root].fields[name].type };
  }

  /** `read` decides how a related row looks to the caller. Policies see rows as they are. */
  function evaluate(node, scope, read = (_entity, row) => row) {
    if (Object.hasOwn(node, "lit")) return node.lit;
    const recur = (n) => evaluate(n, scope, read);
    switch (node.op) {
      case "and":
        return and(node.args.map(recur));
      case "or":
        return or(node.args.map(recur));
      case "not": {
        const v = recur(node.arg);
        return faults.has("two-valued-logic") ? !v : not(v);
      }
      case "is_null":
        return operand(node.arg, scope).value === null;
      case "exists": {
        let found = [{ entity: scope[node.root].entity, row: scope[node.root].value }];
        for (const hop of node.relation.split(".")) found = found.flatMap((f) => follow(f, hop, read));
        return found.some(
          (f) => evaluate(node.where, { ...scope, [node.alias]: rowEntry(f.entity, f.row) }, read) === true,
        );
      }
      default: {
        const l = operand(node.left, scope);
        const r = operand(node.right, scope);
        if (faults.has("null-in-empty-is-false") && node.op === "in" && r.value?.length === 0) return false;
        if (node.op === "in" && node.right.var && l.value !== null && r.value !== null) {
          // Two faults: the list read as one text, and only its first value.
          if (faults.has("list-read-as-text")) return JSON.stringify(r.value).includes(String(l.value));
          if (faults.has("list-read-to-its-first-value")) return r.value[0] === l.value;
        }
        const v = compare(node.op, l.type ?? r.type, l.value, r.value, fold);
        return v === null && faults.has("two-valued-logic") ? node.op === "neq" : v;
      }
    }
  }

  function follow({ entity, row }, hop, read) {
    const relation = entityRelations(doc, entity)[hop];
    const { target, foreign_key: key } = relation;
    const rows =
      relation.kind === "one"
        ? [store.rows(target).get(row[key])].filter(Boolean)
        : [...store.rows(target).values()].filter((r) => r[key] === row.id);
    return rows
      .map((r) => read(target, r))
      .filter((r) => r && (relation.kind === "one" || r[key] === row.id))
      .map((r) => ({ entity: target, row: r }));
  }

  const allows = (policy, scope) =>
    policy.permit.some((c) => evaluate(c, scope) === true) &&
    (faults.has("ignore-forbid") || policy.forbid.every((c) => stays(evaluate(c, scope))));
  const stays = (v) => v === false || (v === null && faults.has("unknown-forbid-passes"));

  /**
   * False when the value is not known: its root is not in the scope, or it is an input that was not sent.
   * `bound` has the aliases of the exists around it.
   */
  function isKnown(name, scope, bound) {
    const [root, field] = name.split(".");
    if (bound.includes(root)) return true;
    return Object.hasOwn(scope, root) && !scope[root].unsent?.has(field);
  }
  function readsUnknown(node, scope, bound = []) {
    if (Object.hasOwn(node, "lit")) return false;
    if (node.var) return !isKnown(node.var, scope, bound);
    if (node.args) return node.args.some((a) => readsUnknown(a, scope, bound));
    if (node.arg) return readsUnknown(node.arg, scope, bound);
    if (node.op === "exists") {
      if (!bound.includes(node.root) && !Object.hasOwn(scope, node.root)) return true;
      return readsUnknown(node.where, scope, [...bound, node.alias]);
    }
    return [node.left, node.right].some((s) => readsUnknown(s, scope, bound));
  }

  /** The outcomes a condition can have when only what is in the scope is known. `read` is as in `evaluate`. */
  function outcomes(node, scope, read) {
    const all = new Set([true, false, null]);
    if (Object.hasOwn(node, "lit")) return new Set([node.lit]);
    if (node.args) {
      const join = node.op === "and" ? and : or;
      return node.args
        .map((a) => outcomes(a, scope, read))
        .reduce((x, y) => new Set([...x].flatMap((a) => [...y].map((b) => join([a, b])))));
    }
    if (node.op === "not") return new Set([...outcomes(node.arg, scope, read)].map(not));
    return readsUnknown(node, scope) ? all : new Set([evaluate(node, scope, read)]);
  }

  /** True when some permit can be true and every forbid can be false, with what is known. */
  const canEverAllow = (policy, scope) =>
    policy.permit.some((c) => outcomes(c, scope).has(true)) &&
    policy.forbid.every((c) => outcomes(c, scope).has(false));

  return { evaluate, allows, canEverAllow, outcomes, scopeFor, rowEntry, today };
}
