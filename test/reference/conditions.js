// Evaluates conditions with three outcomes: true, false and null (unknown). See spec/2-expressions.md.
import { compareDecimals, entityFields, entityRelations } from "../../src/index.js";

const codePoints = (s) => Array.from(s, (c) => c.codePointAt(0));
const compareText = (a, b) => {
  const x = codePoints(a);
  const y = codePoints(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
};

export function compareValues(type, a, b) {
  if (type === "decimal") return compareDecimals(a, b);
  if (typeof a === "string") return compareText(a, b);
  return Number(a) - Number(b);
}

function compare(op, type, a, b) {
  if (a === null || b === null) return null;
  if (op === "in") return b.some((x) => compareValues(type, a, x) === 0);
  if (op === "contains") return b.length === 0 || a.toLowerCase().includes(b.toLowerCase());
  if (op === "starts_with") return a.toLowerCase().startsWith(b.toLowerCase());
  const c = compareValues(type, a, b);
  return { eq: c === 0, neq: c !== 0, lt: c < 0, lte: c <= 0, gt: c > 0, gte: c >= 0 }[op];
}

const and = (values) => (values.includes(false) ? false : values.includes(null) ? null : true);
const or = (values) => (values.includes(true) ? true : values.includes(null) ? null : false);
const not = (v) => (v === null ? null : !v);

const ACTOR_FIELDS = { id: { type: "uuid" }, role: { type: "string" }, kind: { type: "string" } };
const REQUEST_FIELDS = { now: { type: "timestamp" } };

/** rows: { rows(entity), related?(entity, row) } where related hides what the caller may not read. */
export function createEvaluator(doc, store, faults = new Set()) {
  const fieldsOf = (entity) => entityFields(doc, entity);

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
    return { value: scope[root].value[name] ?? null, type: scope[root].fields[name].type };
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
        const v = compare(node.op, l.type ?? r.type, l.value, r.value);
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
    (faults.has("ignore-forbid") || policy.forbid.every((c) => evaluate(c, scope) === false));

  /** The outcomes a condition can have when only actor and request are known. */
  function outcomes(node, scope) {
    const all = new Set([true, false, null]);
    if (Object.hasOwn(node, "lit")) return new Set([node.lit]);
    if (node.args) {
      const join = node.op === "and" ? and : or;
      return node.args
        .map((a) => outcomes(a, scope))
        .reduce((x, y) => new Set([...x].flatMap((a) => [...y].map((b) => join([a, b])))));
    }
    if (node.op === "not") return new Set([...outcomes(node.arg, scope)].map(not));
    if (node.op === "exists") return all;
    const sides = node.op === "is_null" ? [node.arg] : [node.left, node.right];
    const known = sides.every((s) => !s.var || ["actor", "request"].includes(s.var.split(".")[0]));
    return known ? new Set([evaluate(node, scope)]) : all;
  }

  /** False when the policy denies this caller for every possible row. */
  const canEverAllow = (policy, scope) =>
    policy.permit.some((c) => outcomes(c, scope).has(true)) &&
    policy.forbid.every((c) => outcomes(c, scope).has(false));

  return { evaluate, allows, canEverAllow, scopeFor, rowEntry };
}
