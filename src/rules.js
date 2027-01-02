// The rules a JSON Schema cannot express. Every code is described in spec/5-rules.md.
import {
  CHOICE_FIELDS,
  commandInput,
  entityFields,
  entityRelations,
  SYSTEM_FIELD_NAMES,
} from "./derive.js";
import { didYouMean } from "./names.js";
import { patternProblem } from "./pattern.js";
import { pointer } from "./structure.js";
import { canonicalDecimal, compareDecimals, parseValue, SCALAR_TYPES } from "./values.js";

/** Codes the standard itself answers with. A command cannot declare them as its own. */
export const RESERVED_ERROR_CODES = [
  "BadRequest",
  "ClientNotAllowed",
  "ConstraintViolation",
  "FileTooLarge",
  "Forbidden",
  "IdempotencyConflict",
  "IdempotencyKeyReused",
  "InternalError",
  "InvalidCursor",
  "InvalidFile",
  "InvalidIdempotencyKey",
  "InvalidOption",
  "InvariantViolation",
  "MethodNotAllowed",
  "MissingIdempotencyKey",
  "NotFound",
  "OptionArchived",
  "ReferenceViolation",
  "Unauthorized",
  "UniqueConflict",
  "UnknownOperation",
  "UnsupportedMediaType",
  "ValidationError",
  "VersionConflict",
];

export const VARIABLE_ROOTS = ["actor", "request", "row", "param", "input", "target"];

const ACTOR = {
  id: { type: "uuid", nullable: true },
  role: { type: "role", nullable: true },
  kind: { type: "actor_kind" },
};
const REQUEST = { now: { type: "timestamp" } };
const TODAY = { today: { type: "date" } };
const NO_ZONE =
  '"request.today" is the day in the time zone of the service, and the service has none. Add "time_zone" to "service", such as "Europe/Oslo".';
const ACTOR_KINDS = ["user", "service", "agent", "anonymous"];

const TEXT = new Set(["string", "email"]);
const ORDERED = new Set(["int", "float", "decimal", "date", "timestamp", "string", "email"]);
const NOT_SORTABLE = new Set(["json", "file"]);
const NUMBERS = new Set(["int", "float", "decimal"]);
/** White space at the ends of a unit, and characters that are not seen and can turn the text around them. */
const BAD_UNIT = /^\s|\s$|[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

const has = (o, k) => o !== undefined && Object.hasOwn(o, k);

export function checkRules(doc) {
  const out = [];
  const report = (severity) => (code, path, message) => out.push({ severity, code, path, message });
  const err = report("error");
  const warn = report("warning");

  const entities = Object.keys(doc.entities);
  const types = doc.types ?? {};
  const hasZone = doc.service.time_zone !== undefined;
  const choiceSets = doc.choice_sets ?? {};
  const fieldsOf = Object.fromEntries(entities.map((e) => [e, entityFields(doc, e)]));
  const relationsOf = Object.fromEntries(entities.map((e) => [e, entityRelations(doc, e)]));

  /** " Did you mean ...?" when a name is close, and then the names that exist. */
  const choose = (name, options, label) =>
    didYouMean(name, options) + (options.length > 0 ? ` ${label}: ${options.join(", ")}.` : " There are none.");
  const known = (code, what, name, options, path, label) => {
    if (options.includes(name)) return true;
    err(code, path, `There is no ${what} named "${name}".${choose(name, options, label)}`);
    return false;
  };
  /** The declared fields first, then the system fields. */
  const fieldNames = (fields) => {
    const names = Object.keys(fields);
    return [...names.filter((f) => !SYSTEM_FIELD_NAMES.includes(f)), ...names.filter((f) => SYSTEM_FIELD_NAMES.includes(f))];
  };
  const knownEntity = (name, path) => known("UNKNOWN_ENTITY", "entity", name, entities, path, "The entities are");
  const knownField = (entity, name, path) =>
    known("UNKNOWN_FIELD", `field on ${entity}`, name, fieldNames(fieldsOf[entity]), path, `The fields of ${entity} are`);
  const knownRole = (name, path) => known("UNKNOWN_ROLE", "role", name, doc.roles, path, "The roles are");
  const knownClients = (names, path) => {
    for (const [i, c] of names.entries()) {
      known("UNKNOWN_CLIENT", "client", c, Object.keys(doc.clients), pointer(path, i), "The clients are");
    }
    if (names.length === 0) warn("EMPTY_CLIENTS", path, "No client is listed, so nobody can use this.");
  };

  /** A field nobody has been given access to cannot be used in a view. */
  const visible = (entity, field, path, use) => {
    const v = doc.entities[entity].visibility;
    if (field === "id" || v.open.includes(field) || has(v.fields, field)) return true;
    err(
      "HIDDEN_FIELD",
      path,
      `${use} "${field}", which is hidden on ${entity}. Add it to visibility.open, or give it a rule in visibility.fields.`,
    );
    return false;
  };

  // --- Fields -----------------------------------------------------------------------------------

  /**
   * stored: on an entity, where a list cannot do everything one value can.
   * filled: on an entity, in a param or an input, where a default can be a variable.
   */
  function checkField(field, path, { stored = false, filled = false } = {}) {
    const at = (k) => pointer(path, k);
    const isEnum = has(types, field.type);
    if (!isEnum && !SCALAR_TYPES.includes(field.type)) {
      err(
        "UNKNOWN_TYPE",
        at("type"),
        `There is no type named "${field.type}".${choose(field.type, [...SCALAR_TYPES, ...Object.keys(types)], "The types are")}`,
      );
      return;
    }
    let ok = true;
    const fail = (code, path, message) => {
      ok = false;
      err(code, path, message);
    };
    for (const [key, type] of [
      ["scale", "decimal"],
      ["file", "file"],
    ]) {
      if (field.type === type && field[key] === undefined) {
        fail("INVALID_TYPE_OPTIONS", path, `A ${type} field must have "${key}".`);
      }
      if (field.type !== type && field[key] !== undefined) {
        fail("INVALID_TYPE_OPTIONS", at(key), `Only a ${type} field can have "${key}".`);
      }
    }
    if (field.unit !== undefined) {
      if (!NUMBERS.has(field.type)) {
        fail("INVALID_TYPE_OPTIONS", at("unit"), 'Only a number can have "unit": an int, a float or a decimal.');
      } else if (BAD_UNIT.test(field.unit)) {
        fail(
          "INVALID_TYPE_OPTIONS",
          at("unit"),
          "A unit is a short text on one line, with no space at its ends and no characters that are not seen.",
        );
      }
    }
    if (field.array && NOT_SORTABLE.has(field.type)) {
      fail("INVALID_TYPE_OPTIONS", at("array"), `A list of ${field.type} values is not supported.`);
    }
    if (stored && field.array) {
      for (const key of ["nullable", "unique", "references", "choice_set"]) {
        if (field[key] === undefined || field[key] === false) continue;
        fail(
          "INVALID_TYPE_OPTIONS",
          at(key),
          key === "nullable"
            ? 'A stored list is never null: it starts empty. Remove "nullable".'
            : `A stored list cannot have "${key}". Use an entity of its own, with one row for each value.`,
        );
      }
    }
    if (field.choice_set !== undefined) {
      known(
        "UNKNOWN_CHOICE_SET",
        "choice set",
        field.choice_set,
        Object.keys(choiceSets),
        at("choice_set"),
        "The choice sets are",
      );
    }
    if (field.choice_set !== undefined || field.references !== undefined) {
      const key = field.references !== undefined ? "references" : "choice_set";
      if (field.type !== "uuid") {
        fail("INVALID_REFERENCE", at("type"), `A field with "${key}" must have type "uuid".`);
      }
      if (field.choice_set !== undefined && field.references !== undefined) {
        fail("INVALID_REFERENCE", path, 'A field cannot have both "references" and "choice_set".');
      }
    }
    if (field.constraints) ok = checkConstraints(field, at("constraints")) && ok;
    if (ok && field.default !== undefined) {
      if (field.array || NOT_SORTABLE.has(field.type) || field.references || field.choice_set) {
        err("INVALID_DEFAULT", at("default"), "This kind of field cannot have a default.");
      } else if (typeof field.default === "object") variableDefault(field, at("default"), filled);
      else {
        const r = parseValue(field, field.default, types);
        if (!r.ok) err("INVALID_DEFAULT", at("default"), r.message);
        else if (r.value !== field.default) {
          err("INVALID_DEFAULT", at("default"), `Write it as ${JSON.stringify(r.value)}.`);
        }
      }
    }
  }

  /** A default that is the day or the time of the request. */
  function variableDefault(field, path, filled) {
    const name = field.default.var;
    const type = name === "request.today" ? "date" : "timestamp";
    if (!filled) {
      err("INVALID_DEFAULT", path, "Only a field of an entity, a param and an input can have a variable as the default.");
    } else if (field.type !== type) {
      const other = { date: "request.today", timestamp: "request.now" }[field.type];
      err(
        "INVALID_DEFAULT",
        path,
        `"${name}" is a ${type}, and the field is ${field.type}.${other ? ` Use "${other}".` : ""}`,
      );
    } else if (type === "date" && !hasZone) err("UNKNOWN_VARIABLE", pointer(path, "var"), NO_ZONE);
  }

  function checkConstraints(field, path) {
    const c = field.constraints;
    let ok = true;
    const fail = (code, key, message) => {
      ok = false;
      err(code, key ? pointer(path, key) : path, message);
    };
    for (const key of ["min_len", "max_len", "pattern"]) {
      if (c[key] !== undefined && !TEXT.has(field.type)) {
        fail("INVALID_CONSTRAINT", key, `"${key}" only works on string and email fields.`);
      }
    }
    if (c.pattern !== undefined) {
      const problem = patternProblem(c.pattern);
      if (problem) fail("INVALID_PATTERN", "pattern", `Not a valid I-Regexp: ${problem}.`);
    }
    if (c.min_len > c.max_len) fail("INVALID_CONSTRAINT", null, '"min_len" is larger than "max_len".');
    for (const key of ["min", "max"]) {
      const v = c[key];
      if (v === undefined) continue;
      if (field.type === "decimal") {
        const problem = decimalProblem(v, field.scale ?? 12);
        if (problem) fail("INVALID_CONSTRAINT", key, `"${key}" ${problem}`);
      } else if (field.type !== "int" && field.type !== "float") {
        fail("INVALID_CONSTRAINT", key, `"${key}" only works on int, float and decimal fields.`);
      } else if (typeof v !== "number" || (field.type === "int" && !Number.isSafeInteger(v))) {
        fail("INVALID_CONSTRAINT", key, `"${key}" must have the same type as the field.`);
      }
    }
    if (ok && c.min !== undefined && c.max !== undefined) {
      const order = field.type === "decimal" ? compareDecimals(c.min, c.max) : c.min - c.max;
      if (order > 0) fail("INVALID_CONSTRAINT", null, '"min" is larger than "max".');
    }
    return ok;
  }

  /** What is wrong with a limit on a decimal field, or null. The message goes after the name of the key. */
  function decimalProblem(v, scale) {
    const shown = JSON.stringify(v);
    const m = typeof v === "string" ? /^-?(?:0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(v) : null;
    if (!m) return `on a decimal field must be a decimal in a text, such as "0.50". It is ${shown}.`;
    const decimals = (m[1] ?? "").length;
    if (decimals > scale) {
      return `has more decimals than the field: ${shown} has ${decimals}, and "scale" is ${scale}.`;
    }
    if (canonicalDecimal(v, scale) === null) return `has too many digits: ${shown}. A decimal has at most 18 in all, counting "scale".`;
    return null;
  }

  /** A param, an input, an output, a payload or a port value. */
  const checkValue = (field, path, options) => {
    checkField(field, path, options);
    if (field.references !== undefined) knownEntity(field.references, pointer(path, "references"));
  };
  const checkValueFields = (fields, path, options) => {
    for (const [name, f] of Object.entries(fields ?? {})) checkValue(f, pointer(path, name), options);
  };

  // --- Conditions -------------------------------------------------------------------------------

  /**
   * scope: { fields: { root: fields }, entities: { root: entity }, exists: boolean, filter: boolean }
   * filter is true in views, where a condition only sees what the caller may read.
   */
  function variable(node, scope, path) {
    const [root, name] = node.var.split(".");
    const at = pointer(path, "var");
    if (!has(scope.fields, root)) {
      const why = VARIABLE_ROOTS.includes(root) ? `"${root}" cannot be used here` : `Unknown "${root}"`;
      err("UNKNOWN_VARIABLE", at, `${why}. Use one of: ${Object.keys(scope.fields).join(", ")}.`);
      return null;
    }
    if (node.var === "request.today" && !hasZone) {
      err("UNKNOWN_VARIABLE", at, NO_ZONE);
      return null;
    }
    const field = scope.fields[root][name];
    if (!field || !has(scope.fields[root], name)) {
      err(
        "UNKNOWN_VARIABLE",
        at,
        `"${root}" has no field "${name}".${choose(name, scope.entities[root] ? fieldNames(scope.fields[root]) : Object.keys(scope.fields[root]), "It has")}`,
      );
      return null;
    }
    if (scope.filter && scope.entities[root] && !visible(scope.entities[root], name, at, "The filter reads")) {
      return null;
    }
    return field;
  }

  /**
   * " ..." when a fixed text looks like a variable or a path to a related row, otherwise "".
   * A path is not part of the language, so a tool that is given one may write it as a fixed text.
   */
  function pathHint(value, scope) {
    if (typeof value !== "string" || !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(value)) return "";
    const parts = value.split(".");
    // Only a variable that can be used at this place. Advice to write another would give the next error.
    const root = has(scope.fields, parts[0]);
    const relation = Object.values(scope.entities).some((e) => has(relationsOf[e], parts[0]));
    if (root && parts.length === 2) {
      return ` "${value}" looks like a variable. A variable is written { "var": "${value}" }.`;
    }
    if (!root && !relation) return "";
    return ` "${value}" looks like a path to a related row. A variable names one field of one row. A field of a related row is read with "exists".`;
  }

  function literal(value, field, path, scope) {
    if (field.type === "role") {
      if (typeof value === "string") knownRole(value, path);
      else err("UNKNOWN_ROLE", path, `${JSON.stringify(value)} is compared with a role. A role is a text.`);
      return;
    }
    let problem = null;
    if (field.type === "actor_kind") {
      if (!ACTOR_KINDS.includes(value)) problem = `Must be one of: ${ACTOR_KINDS.join(", ")}.`;
    } else {
      const plain = { type: field.type, scale: field.scale };
      if (TEXT.has(field.type)) plain.type = "string";
      const r = parseValue(plain, value, types);
      if (!r.ok) problem = r.message;
      else if (r.value !== value) problem = `Write it as ${JSON.stringify(r.value)}.`;
    }
    if (problem) {
      err("INVALID_LITERAL", path, `${JSON.stringify(value)} is compared with ${field.type}. ${problem}${pathHint(value, scope)}`);
    }
  }

  const kind = (f) => (TEXT.has(f.type) || f.type === "role" ? "text" : f.type);

  /** The author may have written neither the operator nor the list, so the message says what is there. */
  function listProblem(op, side, field) {
    const one = !field && side.lit.length === 1 ? `Write ${JSON.stringify(side.lit[0])} without the list` : "Write one value";
    return `"${op}" compares with one value, and the right side is a list. ${one}, or use "in" to compare with a list.`;
  }

  function comparison(node, scope, path) {
    const left = pointer(path, "left");
    const right = pointer(path, "right");
    if (has(node.left, "lit") && has(node.right, "lit")) {
      // With a path on one side, the advice to write a fixed answer would make the rule always yes or always no.
      const hint = pathHint(node.left.lit, scope) || pathHint(node.right.lit, scope);
      err(
        "CONSTANT_COMPARISON",
        path,
        `Both sides are fixed values.${hint || ' Use { "lit": true } or { "lit": false }.'}`,
      );
      return;
    }
    const lv = node.left.var ? variable(node.left, scope, left) : undefined;
    const rv = node.right.var ? variable(node.right, scope, right) : undefined;
    if (lv === null || rv === null) return;
    const { op } = node;
    const list = (side, v) => (v ? v.array === true : Array.isArray(side.lit));
    if (list(node.left, lv)) {
      const asks = op === "contains" || op === "in" || op === "eq";
      err(
        "INVALID_OPERATOR",
        left,
        `The left side cannot be a list.${lv && asks ? ` To ask whether ${node.left.var} has a value, write "in" with the value on the left and the list on the right.` : ""}`,
      );
      return;
    }
    if (list(node.right, rv) !== (op === "in")) {
      err(
        "INVALID_OPERATOR",
        right,
        op === "in" ? '"in" needs a list on the right side.' : listProblem(op, node.right, rv),
      );
      return;
    }
    const field = lv ?? rv;
    const allowed =
      op === "contains" || op === "starts_with"
        ? TEXT
        : op === "eq" || op === "neq" || op === "in"
          ? null
          : ORDERED;
    if (NOT_SORTABLE.has(field.type) || (allowed && !allowed.has(field.type))) {
      err("INVALID_OPERATOR", path, `"${op}" cannot be used on ${field.type}.`);
      return;
    }
    if (lv && rv) {
      if (kind(lv) !== kind(rv)) {
        const enums = has(types, lv.type) && has(types, rv.type);
        const pair = [lv.type, rv.type].includes("date") && [node.left.var, node.right.var].includes("request.now");
        err(
          "TYPE_MISMATCH",
          path,
          `Compares ${lv.type} with ${rv.type}. Both sides must have the same type${enums ? ", and two enums are never the same, also with values in common" : ""}.${pair ? ' The day of the request is "request.today".' : ""}`,
        );
      }
      return;
    }
    const lit = lv ? node.right.lit : node.left.lit;
    const at = pointer(lv ? right : left, "lit");
    if (Array.isArray(lit)) for (const [i, v] of lit.entries()) literal(v, field, pointer(at, i), scope);
    else literal(lit, field, at, scope);
  }

  function condition(node, scope, path) {
    if (has(node, "lit")) return;
    if (node.args) {
      for (const [i, a] of node.args.entries()) condition(a, scope, pointer(pointer(path, "args"), i));
    } else if (node.op === "not") condition(node.arg, scope, pointer(path, "arg"));
    else if (node.op === "is_null") variable(node.arg, scope, pointer(path, "arg"));
    else if (node.op === "exists") exists(node, scope, path);
    else comparison(node, scope, path);
  }

  function exists(node, scope, path) {
    if (!scope.exists) {
      err("INVARIANT_EXISTS", path, "An invariant only sees its own row, so it cannot use exists.");
      return;
    }
    let entity = has(scope.entities, node.root) ? scope.entities[node.root] : null;
    if (!entity) {
      err(
        "UNKNOWN_VARIABLE",
        pointer(path, "root"),
        `"${node.root}" is not a row. Use one of: ${Object.keys(scope.entities).join(", ") || "none here"}.`,
      );
      return;
    }
    // "Has at least one" is a real question for a relation to many rows.
    let many = false;
    for (const hop of node.relation.split(".")) {
      const at = pointer(path, "relation");
      const relation = has(relationsOf[entity], hop) ? relationsOf[entity][hop] : null;
      if (!relation || relation.kind === "choice" || !entities.includes(relation.target)) {
        const options = Object.keys(relationsOf[entity]).filter((r) => relationsOf[entity][r].kind !== "choice");
        err(
          "UNKNOWN_RELATION",
          at,
          `${entity} has no relation "${hop}" to other rows.${choose(hop, options, "Its relations to rows are")}`,
        );
        return;
      }
      if (scope.filter) {
        const owner = relation.kind === "many" ? relation.target : entity;
        if (!has(fieldsOf[owner], relation.foreign_key)) return;
        if (!visible(owner, relation.foreign_key, at, "The filter follows")) return;
      }
      if (relation.kind === "many") many = true;
      entity = relation.target;
    }
    if (has(scope.fields, node.alias) || VARIABLE_ROOTS.includes(node.alias)) {
      err("ALIAS_CONFLICT", pointer(path, "alias"), `"${node.alias}" is already in use here.`);
      return;
    }
    condition(
      node.where,
      {
        ...scope,
        fields: { ...scope.fields, [node.alias]: fieldsOf[entity] },
        entities: { ...scope.entities, [node.alias]: entity },
      },
      pointer(path, "where"),
    );
    if (scope.policy && !many && holdsForEveryRow(node.where, node.alias, fieldsOf[entity])) {
      warn(
        "EXISTS_ALWAYS_TRUE",
        pointer(path, "where"),
        `This is true for every ${entity} row, so the exists only checks that there is one. A policy sees all rows, also those the caller cannot read.`,
      );
    }
  }

  /** True when the condition cannot be false or unknown for any stored row behind the alias. */
  function holdsForEveryRow(node, alias, fields) {
    if (has(node, "lit")) return node.lit === true;
    if (node.op === "and") return node.args.every((a) => holdsForEveryRow(a, alias, fields));
    if (node.op !== "not" || node.arg.op !== "is_null") return false;
    if (typeof node.arg.arg?.var !== "string") return false;
    const [root, name] = node.arg.arg.var.split(".");
    return root === alias && has(fields, name) && !fields[name].nullable;
  }

  /** Variables read by comparisons, and those covered by an is_null check, in one condition. */
  function readVariables(node, read = new Map(), guarded = new Set(), path = "") {
    if (node.args) {
      for (const [i, a] of node.args.entries()) readVariables(a, read, guarded, `${path}/args/${i}`);
    } else if (node.op === "not") readVariables(node.arg, read, guarded, `${path}/arg`);
    else if (node.op === "is_null") guarded.add(node.arg.var);
    else if (node.op === "exists") readVariables(node.where, read, guarded, `${path}/where`);
    else if (node.op) {
      for (const side of ["left", "right"]) {
        if (node[side].var && !read.has(node[side].var)) read.set(node[side].var, `${path}/${side}`);
      }
    }
    return [...read].filter(([v]) => !guarded.has(v));
  }

  function policy(node, scope, path) {
    if (node.permit.length === 0) {
      warn("EMPTY_PERMIT", pointer(path, "permit"), "Nothing is permitted, so nobody is ever let through.");
    }
    for (const part of ["permit", "forbid"]) {
      for (const [i, c] of node[part].entries()) {
        const at = pointer(pointer(path, part), i);
        condition(c, { ...scope, policy: true }, at);
        if (part === "permit") continue;
        nullableRead(
          c,
          scope,
          at,
          (v) =>
            `"${v}" can be null. The comparison is then unknown, and an unknown forbid denies everyone. Check "${v}" with is_null in the same forbid, so that it is true or false.`,
        );
      }
    }
  }

  /** NULLABLE_IN_FORBID, for the two places where an unknown condition stops the caller. */
  function nullableRead(node, scope, path, message) {
    for (const [v, sub] of readVariables(node)) {
      const [root, name] = v.split(".");
      const field = has(scope.fields, root) && has(scope.fields[root], name) ? scope.fields[root][name] : null;
      // An input with a default is filled in before access is checked, so it is never missing.
      const missing = field?.optional && field.default === undefined;
      if (root !== "actor" && (field?.nullable || missing)) warn("NULLABLE_IN_FORBID", path + sub, message(v));
    }
  }

  // --- Clients that are always denied -----------------------------------------------------------

  const OUTCOMES = [true, false, null];
  const ANY = Symbol("any value, also null");
  const SOME = Symbol("a value that is not null");
  const and3 = (a, b) => (a === false || b === false ? false : a === null || b === null ? null : true);
  const or3 = (a, b) => (a === true || b === true ? true : a === null || b === null ? null : false);

  /** What the document alone says about every caller from a client, or null when the client is in error. */
  function callerFrom(name) {
    const client = has(doc.clients, name) ? doc.clients[name] : null;
    if (!client || (client.auth === "none") !== (client.actor_kind === "anonymous")) return null;
    const anonymous = client.actor_kind === "anonymous";
    // A caller that is not anonymous is a User, so it has an id. Its role is not known here.
    return { anonymous, id: anonymous ? null : SOME, role: anonymous ? null : ANY, kind: client.actor_kind };
  }

  /**
   * The outcomes a condition can have for such a caller: true, false and null for unknown.
   * Rows, params, input, target, request.now and request.today can be anything, each on its own, so the answer never
   * leaves out an outcome that can happen. A comparison with a value that is known to be null is unknown.
   */
  function outcomes(node, caller) {
    if (has(node, "lit")) return [node.lit];
    if (node.args) {
      const join = node.op === "and" ? and3 : or3;
      return node.args
        .map((a) => outcomes(a, caller))
        .reduce((xs, ys) => [...new Set(xs.flatMap((x) => ys.map((y) => join(x, y))))]);
    }
    if (node.op === "not") return outcomes(node.arg, caller).map((v) => (v === null ? null : !v));
    if (node.op === "exists") return OUTCOMES;
    const value = (side) => {
      if (has(side, "lit")) return side.lit;
      const [root, name] = side.var.split(".");
      return root === "actor" && has(caller, name) && name !== "anonymous" ? caller[name] : ANY;
    };
    if (node.op === "is_null") {
      const v = value(node.arg);
      return v === ANY ? OUTCOMES : [v === null];
    }
    const left = value(node.left);
    const right = value(node.right);
    if (left === null || right === null) {
      // This also holds for "in" with an empty list.
      return [null];
    }
    if (typeof left === "symbol" || typeof right === "symbol") return OUTCOMES;
    if (node.op === "eq") return [left === right];
    if (node.op === "neq") return [left !== right];
    if (node.op === "in" && Array.isArray(right)) return [right.includes(left)];
    return OUTCOMES;
  }

  /** True when no stored row, input or time can make the policy say yes to this caller. */
  const alwaysDenies = (node, caller) =>
    !node.permit.some((c) => outcomes(c, caller).includes(true)) ||
    node.forbid.some((c) => !outcomes(c, caller).includes(false));

  function deniedClients(names, node, path, rule, effect) {
    // EMPTY_PERMIT already says that nobody is let through.
    if (node.permit.length === 0) return;
    for (const [i, name] of names.entries()) {
      const caller = callerFrom(name);
      if (!caller || !alwaysDenies(node, caller)) continue;
      const who = caller.anonymous
        ? `is anonymous: actor.id and actor.role are null, and actor.kind is "anonymous"`
        : `has actor.kind "${caller.kind}", and an actor.id that is not null`;
      warn(
        "CLIENT_ALWAYS_DENIED",
        pointer(path, i),
        `A caller from "${name}" ${who}. ${rule} can never say yes to such a caller, whatever is stored or sent, so ${effect}. Remove the client here, or change the rule.`,
      );
    }
  }

  const base = { actor: ACTOR, request: hasZone ? { ...REQUEST, ...TODAY } : REQUEST };
  const rowScope = (entity) => ({
    fields: { ...base, row: fieldsOf[entity] },
    entities: { row: entity },
    exists: true,
  });
  const filterScope = (entity, params = {}) => ({
    fields: { ...base, row: fieldsOf[entity], param: params },
    entities: { row: entity },
    exists: true,
    filter: true,
  });
  function filter(node, entity, params, path) {
    condition(node, filterScope(entity, params), path);
    for (const [v, sub] of readVariables(node)) {
      const [root, name] = v.split(".");
      const p = root === "param" && has(params, name) ? params[name] : null;
      if (p && ((p.optional && p.default === undefined) || p.nullable)) {
        warn(
          "OPTIONAL_PARAM_IN_FILTER",
          path + sub,
          `"${v}" can be ${p.nullable ? "null" : "left out"}. The comparison is then unknown, and matches no rows. To skip the filter instead, put the comparison in an "or" with an is_null of "${v}".`,
        );
      }
    }
  }

  // --- Clients, types and choice sets -----------------------------------------------------------

  for (const [name, c] of Object.entries(doc.clients)) {
    if ((c.auth === "none") !== (c.actor_kind === "anonymous")) {
      err(
        "CLIENT_AUTH_MISMATCH",
        pointer("/clients", name),
        'auth "none" and actor_kind "anonymous" belong together: use both or neither.',
      );
    }
  }
  for (const name of Object.keys(types)) {
    if (entities.includes(name)) {
      err("NAME_COLLISION", pointer("/types", name), `"${name}" is also the name of an entity.`);
    }
  }
  for (const [name, set] of Object.entries(choiceSets)) {
    const path = pointer("/choice_sets", name);
    knownClients(set.clients, pointer(path, "clients"));
    for (const [i, r] of set.managed_by_roles.entries()) {
      knownRole(r, pointer(pointer(path, "managed_by_roles"), i));
    }
    const keys = new Set();
    for (const [i, { key }] of (set.options ?? []).entries()) {
      if (keys.has(key)) {
        err("NAME_COLLISION", pointer(pointer(pointer(path, "options"), i), "key"), `There is already an option with the key "${key}".`);
      }
      keys.add(key);
    }
  }

  /** What a field that has no order is called, or null. */
  const unsortable = (def) => (def.array ? "list" : NOT_SORTABLE.has(def.type) ? def.type : null);

  // --- Entities ---------------------------------------------------------------------------------

  if (!entities.includes("User")) {
    err("MISSING_USER", "/entities", 'There must be an entity named "User". actor.id is the id of a User row.');
  }

  for (const [name, entity] of Object.entries(doc.entities)) {
    const path = pointer("/entities", name);
    const fieldPath = pointer(path, "fields");
    for (const [f, def] of Object.entries(entity.fields)) {
      const at = pointer(fieldPath, f);
      if (SYSTEM_FIELD_NAMES.includes(f)) {
        err("RESERVED_NAME", at, `Every entity has "${f}" already. Remove it here.`);
        continue;
      }
      checkField(def, at, { stored: true, filled: true });
      if ((def.references || def.choice_set) && !def.array && !/._id$/.test(f)) {
        err("INVALID_REFERENCE", at, `The name must end with "_id". The part before it names the relation.`);
      }
      if (def.references) knownEntity(def.references, pointer(at, "references"));
      if (def.on_delete && !def.references) {
        err("INVALID_ON_DELETE", pointer(at, "on_delete"), 'Only a field with "references" can have "on_delete".');
      }
      if (def.on_delete === "set_null" && !def.nullable) {
        err("INVALID_ON_DELETE", pointer(at, "on_delete"), '"set_null" needs a nullable field.');
      }
      if (def.unique && NOT_SORTABLE.has(def.type)) {
        err("UNSORTABLE_FIELD", pointer(at, "unique"), `A ${def.type} field cannot be unique.`);
      }
    }
    const implied = Object.keys(relationsOf[name]).filter((r) => !has(entity.relations, r));
    for (const r of [...Object.keys(entity.relations ?? {}), ...implied]) {
      const at = has(entity.relations, r) ? pointer(pointer(path, "relations"), r) : pointer(fieldPath, `${r}_id`);
      const twice = has(entity.relations, r) && has(fieldsOf[name], `${r}_id`) && fieldsOf[name][`${r}_id`];
      if (has(fieldsOf[name], r) || twice?.references || twice?.choice_set) {
        err("NAME_COLLISION", at, `The relation "${r}" has the same name as something else on ${name}.`);
      }
    }
    for (const [r, def] of Object.entries(entity.relations ?? {})) {
      const at = pointer(pointer(path, "relations"), r);
      if (!knownEntity(def.target, pointer(at, "target"))) continue;
      if (!knownField(def.target, def.foreign_key, pointer(at, "foreign_key"))) continue;
      if (fieldsOf[def.target][def.foreign_key].references !== name) {
        err("INVALID_RELATION", pointer(at, "foreign_key"), `${def.target}.${def.foreign_key} does not refer to ${name}.`);
      }
    }
    for (const [i, index] of (entity.indexes ?? []).entries()) {
      for (const [j, f] of index.fields.entries()) {
        const at = pointer(pointer(pointer(pointer(path, "indexes"), i), "fields"), j);
        if (!knownField(name, f, at)) continue;
        const what = unsortable(fieldsOf[name][f]);
        if (what) err("UNSORTABLE_FIELD", at, `A ${what} field cannot be part of an index.`);
      }
    }
    for (const [i, inv] of Object.entries(entity.invariants ?? {})) {
      condition(
        inv,
        { fields: { row: fieldsOf[name] }, entities: { row: name }, exists: false },
        pointer(pointer(path, "invariants"), i),
      );
    }
    const vis = pointer(path, "visibility");
    policy(entity.visibility.row, rowScope(name), pointer(vis, "row"));
    for (const [i, f] of entity.visibility.open.entries()) {
      const at = pointer(pointer(vis, "open"), i);
      if (!knownField(name, f, at)) continue;
      if (f === "id") err("VISIBILITY_CONFLICT", at, '"id" is always readable. Remove it here.');
      if (has(entity.visibility.fields, f)) {
        err("VISIBILITY_CONFLICT", at, `"${f}" is both open and under a rule in visibility.fields. Keep one.`);
      }
    }
    for (const [f, p] of Object.entries(entity.visibility.fields ?? {})) {
      const at = pointer(pointer(vis, "fields"), f);
      if (!knownField(name, f, at)) continue;
      if (f === "id") err("VISIBILITY_CONFLICT", at, '"id" is always readable. Remove it here.');
      policy(p, rowScope(name), at);
    }
  }

  // Rows in a circle of required references can never be created.
  const finished = new Set();
  const walk = (name, trail) => {
    if (finished.has(name)) return;
    for (const [f, def] of Object.entries(doc.entities[name].fields)) {
      if (!def.references || def.nullable || !entities.includes(def.references)) continue;
      const start = trail.indexOf(def.references);
      const next = [...trail, def.references];
      if (start !== -1) {
        err(
          "REFERENCE_CYCLE",
          pointer(pointer(pointer("/entities", name), "fields"), f),
          `These rows all need each other first: ${next.slice(start).join(" -> ")}. Make one of the fields nullable.`,
        );
      } else walk(def.references, next);
    }
    finished.add(name);
  };
  for (const name of entities) walk(name, [name]);

  // --- Views ------------------------------------------------------------------------------------

  function sortable(entity, field, path) {
    if (!knownField(entity, field, path) || !visible(entity, field, path, "The view sorts by")) return;
    const what = unsortable(fieldsOf[entity][field]);
    if (what) err("UNSORTABLE_FIELD", path, `A ${what} field cannot be sorted by.`);
  }

  /** The fields and totals of a view or an include that counts rows instead of listing them. */
  function grouped(node, entity, path) {
    for (const [i, f] of node.fields.entries()) {
      const at = pointer(pointer(path, "fields"), i);
      if (!knownField(entity, f, at) || !visible(entity, f, at, "The view groups by")) continue;
      const def = fieldsOf[entity][f];
      const why =
        f === "id"
          ? '"id" is different in every row, so every group would be one row.'
          : !doc.entities[entity].visibility.open.includes(f)
            ? `"${f}" has a rule of its own on ${entity}, and a group of those that the caller cannot read would mislead. Rows are only grouped by fields in visibility.open.`
            : unsortable(def)
              ? `Rows cannot be grouped by a ${unsortable(def)} field.`
              : null;
      if (why) err("INVALID_TOTAL", at, why);
    }
    for (const [name, total] of Object.entries(node.totals)) {
      const at = pointer(pointer(path, "totals"), name);
      if (has(fieldsOf[entity], name) || SYSTEM_FIELD_NAMES.includes(name) || has(node.include, name)) {
        err("NAME_COLLISION", at, `"${name}" is already the name of a field of ${entity}, or of an include here. Give the total another name.`);
      }
      if (total.op === "count") continue;
      const field = pointer(at, "field");
      if (!knownField(entity, total.field, field) || !visible(entity, total.field, field, "The view sums")) continue;
      const def = fieldsOf[entity][total.field];
      if (def.array || (def.type !== "int" && def.type !== "decimal")) {
        err(
          "INVALID_TOTAL",
          field,
          `"${total.field}" is ${def.array ? "a list" : def.type}. Only int and decimal fields can be summed.${def.type === "float" ? " The sum of floats depends on the order they are added in." : ""}`,
        );
      }
    }
    for (const name of Object.keys(node.include ?? {})) {
      const relation = has(relationsOf[entity], name) ? relationsOf[entity][name] : null;
      if (!relation) continue;
      const at = pointer(pointer(path, "include"), name);
      if (relation.kind === "many") {
        err("INVALID_TOTAL", at, `"${name}" gives many rows. Something with totals can only include a relation to one row, or an option.`);
      } else if (!node.fields.includes(relation.foreign_key)) {
        err("INVALID_TOTAL", at, `The rows are not grouped by "${relation.foreign_key}", so there is no single "${name}". Add it to "fields".`);
      }
    }
  }

  /** Groups are sorted by what they have: the fields they are made of, and their totals. */
  function sortableGroup(node, entity, name, path) {
    if (has(node.totals, name)) return;
    if (
      known("UNKNOWN_FIELD", "field or total in these groups", name, [...node.fields, ...Object.keys(node.totals)], path, "They have")
    ) {
      sortable(entity, name, path);
    }
  }

  function includes(node, entity, params, path) {
    for (const [name, inc] of Object.entries(node ?? {})) {
      const at = pointer(path, name);
      const relation = has(relationsOf[entity], name) ? relationsOf[entity][name] : null;
      if (!relation) {
        err(
          "UNKNOWN_RELATION",
          at,
          `${entity} has no relation "${name}".${choose(name, Object.keys(relationsOf[entity]), "Its relations are")}`,
        );
        continue;
      }
      if (relation.kind !== "many") visible(entity, relation.foreign_key, at, "The view follows");
      const toOne = relation.kind !== "many";
      const single = toOne || (inc.totals !== undefined && inc.fields.length === 0);
      if (toOne && inc.totals) {
        err("INVALID_TOTAL", pointer(at, "totals"), `"${name}" gives at most one row, so there is nothing to count or sum.`);
      }
      for (const key of ["limit", "sort_by"]) {
        if (single && inc[key] !== undefined) {
          err("INVALID_LIMIT", pointer(at, key), `"${name}" gives at most one row, so "${key}" has no meaning.`);
        }
      }
      if (relation.kind === "choice") {
        for (const [i, f] of inc.fields.entries()) {
          known(
            "UNKNOWN_FIELD",
            "field on an option",
            f,
            Object.keys(CHOICE_FIELDS),
            pointer(pointer(at, "fields"), i),
            "The fields of an option are",
          );
        }
        for (const key of ["where", "include"]) {
          if (inc[key]) err("UNKNOWN_RELATION", pointer(at, key), `An option cannot have "${key}".`);
        }
        continue;
      }
      const target = relation.target;
      if (!entities.includes(target)) continue;
      if (!toOne && has(fieldsOf[target], relation.foreign_key)) {
        visible(target, relation.foreign_key, at, "The view follows");
      }
      if (inc.totals && !toOne) grouped(inc, target, at);
      else selected(inc.fields, target, pointer(at, "fields"));
      if (inc.where) filter(inc.where, target, params, pointer(at, "where"));
      for (const [i, s] of (single ? [] : (inc.sort_by ?? [])).entries()) {
        const field = pointer(pointer(pointer(at, "sort_by"), i), "field");
        if (inc.totals) sortableGroup(inc, target, s.field, field);
        else sortable(target, s.field, field);
      }
      includes(inc.include, target, params, pointer(at, "include"));
    }
  }

  /** The params that a condition reads, anywhere in a view: in its "where" and in those of its includes. */
  function paramsRead(node, found = new Set()) {
    if (node === null || typeof node !== "object") return found;
    if (typeof node.var === "string" && node.var.startsWith("param.")) found.add(node.var.slice("param.".length));
    for (const v of Object.values(node)) paramsRead(v, found);
    return found;
  }

  function selected(fields, entity, path) {
    for (const [i, f] of fields.entries()) {
      const at = pointer(path, i);
      if (knownField(entity, f, at)) visible(entity, f, at, "The view returns");
    }
  }

  for (const [name, view] of Object.entries(doc.views)) {
    const path = pointer("/views", name);
    knownClients(view.clients, pointer(path, "clients"));
    const read = paramsRead([view.where, view.include]);
    for (const [p, def] of Object.entries(view.params ?? {})) {
      const at = pointer(pointer(path, "params"), p);
      checkValue(def, at, { filled: true });
      if (def.type === "file") err("INVALID_TYPE_OPTIONS", at, "A view cannot take a file.");
      // A param has no other use than the conditions of its view.
      else if (!read.has(p)) {
        warn(
          "UNUSED_PARAM",
          at,
          `No condition of the view reads "param.${p}", so its value changes no answer as long as it is valid. Read it in a "where", of the view or of an include, or remove it.`,
        );
      }
    }
    const single = view.totals !== undefined && view.fields.length === 0;
    if (single) {
      for (const key of ["sort_by", "default_limit", "max_limit"]) {
        if (view[key] === undefined || view[key].length === 0) continue;
        err("INVALID_LIMIT", pointer(path, key), `A view with totals and no fields gives one row, so "${key}" has no meaning.`);
      }
    } else if ((view.default_limit ?? 25) > (view.max_limit ?? 100)) {
      const { default_limit: first, max_limit: most } = view;
      err(
        "INVALID_LIMIT",
        path,
        first === undefined
          ? `default_limit is 25 when it is not given, which is larger than max_limit (${most}). Set default_limit to ${most} or less.`
          : most === undefined
            ? `default_limit (${first}) is larger than max_limit, which is 100 when it is not given. Set max_limit to ${first} or more.`
            : `default_limit (${first}) is larger than max_limit (${most}).`,
      );
    }
    if (!knownEntity(view.from, pointer(path, "from"))) continue;
    deniedClients(
      view.clients,
      doc.entities[view.from].visibility.row,
      pointer(path, "clients"),
      `visibility.row of ${view.from}`,
      "the view never gives a row there",
    );
    if (view.totals) grouped(view, view.from, path);
    else selected(view.fields, view.from, pointer(path, "fields"));
    for (const [i, f] of (single ? [] : (view.sort_by ?? [])).entries()) {
      const at = pointer(pointer(path, "sort_by"), i);
      if (view.totals) sortableGroup(view, view.from, f, at);
      else sortable(view.from, f, at);
    }
    if (view.where) filter(view.where, view.from, view.params ?? {}, pointer(path, "where"));
    includes(view.include, view.from, view.params ?? {}, pointer(path, "include"));
  }

  // --- Commands, events and ports ---------------------------------------------------------------

  const statuses = new Map();
  for (const [name, command] of Object.entries(doc.commands)) {
    const path = pointer("/commands", name);
    knownClients(command.clients, pointer(path, "clients"));
    checkValueFields(command.input, pointer(path, "input"), { filled: true });
    checkValueFields(command.output, pointer(path, "output"));
    if (has(command.input, "expected_version")) {
      err(
        "RESERVED_NAME",
        pointer(pointer(path, "input"), "expected_version"),
        'Set target.check_version instead. It adds "expected_version" to the input.',
      );
    }
    for (const [f, def] of Object.entries(command.input)) {
      const anonymous = command.clients.some((c) => has(doc.clients, c) && doc.clients[c].auth === "none");
      if (def.type === "file" && anonymous) {
        err(
          "ANONYMOUS_FILE",
          pointer(pointer(path, "input"), f),
          "An uploaded file belongs to the caller who uploaded it, so an anonymous client cannot send files.",
        );
      }
    }
    for (const [code, given] of Object.entries(command.errors)) {
      const status = typeof given === "object" ? given.status : given;
      const at = pointer(pointer(path, "errors"), code);
      if (RESERVED_ERROR_CODES.includes(code)) {
        err("RESERVED_NAME", at, `"${code}" is part of the standard and is always available. Remove it here.`);
      }
      const first = statuses.get(code);
      if (first && first.status !== status) {
        err("ERROR_STATUS_CONFLICT", at, `"${code}" is ${status} here, but ${first.status} in "${first.name}".`);
      }
      if (!first) statuses.set(code, { status, name });
    }

    const scope = { fields: { ...base, input: commandInput(doc, name) }, entities: {}, exists: true };
    if (command.target) {
      const { entity, by, field = "id", check_version } = command.target;
      const at = pointer(path, "target");
      if (knownEntity(entity, pointer(at, "entity"))) {
        scope.fields.target = fieldsOf[entity];
        scope.entities.target = entity;
        const input = has(command.input, by) ? command.input[by] : null;
        if (!input) {
          err(
            "INVALID_TARGET",
            pointer(at, "by"),
            `The input has no field "${by}".${choose(by, Object.keys(command.input), "It has")}`,
          );
        } else if (input.array || input.optional || input.nullable) {
          err("INVALID_TARGET", pointer(at, "by"), `"${by}" must be a single, required value.`);
        }
        if (knownField(entity, field, pointer(at, "field"))) {
          const def = fieldsOf[entity][field];
          const idOf = field === "id" ? entity : def.references;
          if (input?.references && idOf && entities.includes(input.references) && input.references !== idOf) {
            err(
              "INVALID_TARGET",
              pointer(at, "by"),
              `"${by}" refers to ${input.references}, and ${field === "id" ? `the target is found by the id of ${entity}` : `${entity}.${field} refers to ${idOf}`}.`,
            );
          }
          const unique =
            def.unique ||
            (doc.entities[entity].indexes ?? []).some((x) => x.unique && x.fields.join() === field);
          if (!unique) err("INVALID_TARGET", pointer(at, "field"), `${entity}.${field} is not unique.`);
          else if (input && kind(input) !== kind(def)) {
            err("TYPE_MISMATCH", pointer(at, "by"), `"${by}" is ${input.type}, but ${entity}.${field} is ${def.type}.`);
          }
        }
        if (check_version && !command.writes[entity]) {
          err(
            "INVALID_TARGET",
            pointer(at, "check_version"),
            `The command does not write to ${entity}, so there is no version to check. Leave check_version out, or let the command write to ${entity}.`,
          );
        }
      }
    }
    policy(command.access, scope, pointer(path, "access"));
    for (const [code, given] of Object.entries(command.errors)) {
      if (typeof given !== "object") continue;
      const at = pointer(pointer(pointer(path, "errors"), code), "when");
      condition(given.when, scope, at);
      nullableRead(
        given.when,
        scope,
        at,
        (v) =>
          `"${v}" can be null. The comparison is then unknown, and the command stops with ${code}. To let a null through, write { "op": "and", "args": [{ "op": "not", "arg": { "op": "is_null", "arg": { "var": "${v}" } } }, ...] } around it.`,
      );
    }
    deniedClients(command.clients, command.access, pointer(path, "clients"), "The access of the command", "it can never be run from there");

    for (const [i, e] of command.reads.entries()) knownEntity(e, pointer(pointer(path, "reads"), i));
    for (const [e, write] of Object.entries(command.writes)) {
      const at = pointer(pointer(path, "writes"), e);
      if (!knownEntity(e, at)) continue;
      for (const part of ["create", "update"]) {
        for (const [i, f] of (write[part] ?? []).entries()) {
          const here = pointer(pointer(at, part), i);
          if (SYSTEM_FIELD_NAMES.includes(f)) {
            err("INVALID_WRITE", here, `"${f}" is set by the server and cannot be written.`);
          } else knownField(e, f, here);
        }
      }
      if (!write.create) continue;
      for (const [f, def] of Object.entries(doc.entities[e].fields)) {
        if (SYSTEM_FIELD_NAMES.includes(f)) continue;
        if (!def.nullable && !def.array && def.default === undefined && !write.create.includes(f)) {
          err("INVALID_WRITE", pointer(at, "create"), `A new ${e} needs "${f}", so it must be in the list.`);
        }
      }
    }
    for (const [i, e] of command.emits.entries()) {
      known("UNKNOWN_EVENT", "event", e, Object.keys(doc.events ?? {}), pointer(pointer(path, "emits"), i), "The events are");
    }
    for (const [i, p] of (command.uses_ports ?? []).entries()) {
      known("UNKNOWN_PORT", "port", p, Object.keys(doc.ports ?? {}), pointer(pointer(path, "uses_ports"), i), "The ports are");
    }
  }
  for (const [name, e] of Object.entries(doc.events ?? {})) {
    checkValueFields(e.payload, pointer(pointer("/events", name), "payload"));
  }
  for (const [name, port] of Object.entries(doc.ports ?? {})) {
    for (const [m, def] of Object.entries(port.methods)) {
      const at = pointer(pointer(pointer("/ports", name), "methods"), m);
      checkValueFields(def.input, pointer(at, "input"));
      checkValueFields(def.output, pointer(at, "output"));
    }
  }

  // "task.create" and "taskCreate" would become the same name in generated code.
  for (const part of ["views", "commands"]) {
    const seen = new Map();
    for (const name of Object.keys(doc[part])) {
      const key = name.replace(".", "").toLowerCase();
      if (seen.has(key)) {
        err("NAME_COLLISION", pointer(`/${part}`, name), `Too close to "${seen.get(key)}": they give the same name in code.`);
      } else seen.set(key, name);
    }
  }
  return out;
}
