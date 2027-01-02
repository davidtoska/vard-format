// What the document implies without saying it: system fields, relations and invalidation.

const SYSTEM_FIELDS = {
  id: { type: "uuid", unique: true },
  created_at: { type: "timestamp" },
  updated_at: { type: "timestamp" },
  version: { type: "int" },
};
const CREATOR_FIELD = {
  created_by_id: { type: "uuid", nullable: true, references: "User", on_delete: "set_null" },
};

export const SYSTEM_FIELD_NAMES = [...Object.keys(SYSTEM_FIELDS), "created_by_id"];

/** The fields an entry of a choice set shows in views. */
export const CHOICE_FIELDS = {
  key: { type: "string" },
  label: { type: "string" },
  color: { type: "string", nullable: true },
  sort_order: { type: "int" },
  active: { type: "bool" },
};

/** What the document has under this name. Every object has a `constructor`, and a view can be named `toString`. */
const named = (o, name) => (Object.hasOwn(o, name) ? o[name] : undefined);

/** All fields of an entity: the system fields first, then the declared ones. */
export function entityFields(doc, name) {
  const entity = named(doc.entities, name);
  return {
    ...SYSTEM_FIELDS,
    ...(entity.track_creator === false ? {} : CREATOR_FIELD),
    ...entity.fields,
  };
}

/**
 * All relations of an entity.
 * kind "one": follows a reference. kind "choice": an entry of a choice set. kind "many": declared.
 */
export function entityRelations(doc, name) {
  const out = {};
  for (const [field, def] of Object.entries(entityFields(doc, name))) {
    if (!field.endsWith("_id")) continue;
    const relation = field.slice(0, -3);
    if (def.references) out[relation] = { kind: "one", target: def.references, foreign_key: field };
    else if (def.choice_set) {
      out[relation] = { kind: "choice", choice_set: def.choice_set, foreign_key: field };
    }
  }
  for (const [relation, def] of Object.entries(doc.entities[name].relations ?? {})) {
    out[relation] = { kind: "many", target: def.target, foreign_key: def.foreign_key };
  }
  return out;
}

/** The totals of a view or an include, by name, as fields. */
export function totalFields(doc, entity, node) {
  const fields = entityFields(doc, entity);
  return Object.fromEntries(
    Object.entries(node.totals ?? {}).map(([name, { op, field }]) => {
      if (op === "count") return [name, { type: "int" }];
      const { type, scale, unit } = fields[field];
      return [name, { type, ...(scale === undefined ? {} : { scale }), ...(unit === undefined ? {} : { unit }) }];
    }),
  );
}

/** The input of a command, with expected_version when the target checks it. */
export function commandInput(doc, name) {
  const command = named(doc.commands, name);
  return command.target?.check_version
    ? { ...command.input, expected_version: { type: "int" } }
    : command.input;
}

function conditionEntities(doc, condition, scope, found) {
  if (!condition) return;
  if (condition.args) for (const a of condition.args) conditionEntities(doc, a, scope, found);
  else if (condition.op === "not") conditionEntities(doc, condition.arg, scope, found);
  else if (condition.op === "exists") {
    let entity = scope[condition.root];
    for (const hop of condition.relation.split(".")) {
      entity = entityRelations(doc, entity)[hop].target;
      found.add(entity);
    }
    conditionEntities(doc, condition.where, { ...scope, [condition.alias]: entity }, found);
  }
}

/** Every entity whose rows can change what a view returns. */
export function viewDependencies(doc, viewName) {
  const found = new Set();
  const withPolicies = new Set();
  const add = (condition, entity) => conditionEntities(doc, condition, { row: entity }, found);
  const level = (entity, node) => {
    found.add(entity);
    withPolicies.add(entity);
    if (node.where) {
      const filtered = new Set();
      conditionEntities(doc, node.where, { row: entity }, filtered);
      for (const e of filtered) {
        found.add(e);
        withPolicies.add(e);
      }
    }
    const relations = entityRelations(doc, entity);
    for (const [name, inner] of Object.entries(node.include ?? {})) {
      if (relations[name].kind !== "choice") level(relations[name].target, inner);
    }
  };
  const view = named(doc.views, viewName);
  level(view.from, view);
  for (const entity of withPolicies) {
    const { row, fields = {} } = doc.entities[entity].visibility;
    for (const policy of [row, ...Object.values(fields)]) {
      for (const c of [...policy.permit, ...policy.forbid]) add(c, entity);
    }
  }
  return found;
}

/** Every entity a command can change, including rows changed by on_delete. */
export function commandChanges(doc, commandName) {
  const changed = new Set();
  const deleted = [];
  for (const [entity, write] of Object.entries(named(doc.commands, commandName).writes)) {
    changed.add(entity);
    if (write.delete) deleted.push(entity);
  }
  const done = new Set();
  while (deleted.length) {
    const gone = deleted.pop();
    if (done.has(gone)) continue;
    done.add(gone);
    for (const name of Object.keys(doc.entities)) {
      for (const def of Object.values(entityFields(doc, name))) {
        if (def.references !== gone) continue;
        if (def.on_delete === "cascade") deleted.push(name);
        if (def.on_delete === "cascade" || def.on_delete === "set_null") changed.add(name);
      }
    }
  }
  return changed;
}

/** The views whose result may be out of date after a command, sorted by name. */
export function invalidatedViews(doc, commandName) {
  const changed = commandChanges(doc, commandName);
  return Object.keys(doc.views)
    .filter((v) => [...viewDependencies(doc, v)].some((e) => changed.has(e)))
    .sort();
}
