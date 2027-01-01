/** The value of `format` in every vard/1 document. */
export const FORMAT: "vard/1";

/** One finding of the validator. */
export interface Diagnostic {
  /** An error makes the document invalid. A warning does not. */
  severity: "error" | "warning";
  /** See spec/5-rules.md. */
  code: string;
  /** JSON Pointer (RFC 6901) to the place in the document. */
  path: string;
  /** For people. The wording may change between versions. */
  message: string;
}

export interface ValidationResult {
  /** True when `errors` is empty. */
  valid: boolean;
  errors: Diagnostic[];
  warnings: Diagnostic[];
}

/**
 * Checks a parsed vard/1 document. Accepts anything and never throws.
 * A view or a command with a mistake in its structure is not checked further, but the rest of the
 * document is. With such a mistake anywhere else, only the mistakes in the structure are reported.
 */
export function validate(doc: unknown): ValidationResult;

/** A field as it is written in a document: on an entity, or in a param, an input, an output or a payload. */
export interface FieldLike {
  /** A scalar type, see `SCALAR_TYPES`, or the name of an enum under `types`. */
  type: string;
  nullable?: boolean;
  optional?: boolean;
  array?: boolean;
  /** The number of decimals of a `decimal`. */
  scale?: number;
  constraints?: {
    min_len?: number;
    max_len?: number;
    /** A number, or a text for a `decimal`. */
    min?: number | string;
    max?: number | string;
    /** An I-Regexp (RFC 9485) that the whole value must match. */
    pattern?: string;
  };
  [key: string]: unknown;
}

/**
 * A relation of an entity. `one` follows a reference, and `many` is declared under `relations`.
 * `choice` leads to an option of a choice set: it has a `choice_set` and no `target`, so check
 * `kind` before reading `target`.
 */
export type Relation =
  | { kind: "one"; target: string; foreign_key: string }
  | { kind: "many"; target: string; foreign_key: string }
  | { kind: "choice"; choice_set: string; foreign_key: string };

/** The functions below expect a document that `validate` has accepted. */
export type VardDocument = Record<string, any>;

/** The fields every entity has: `id`, `created_at`, `updated_at`, `version` and `created_by_id`. */
export const SYSTEM_FIELD_NAMES: readonly string[];
/** The fields of an option that an include can list. `id` is not among them. */
export const CHOICE_FIELDS: Readonly<Record<string, FieldLike>>;
/** The error codes of the standard. A command cannot declare them as its own. */
export const RESERVED_ERROR_CODES: readonly string[];
/** The types that are not enums: `uuid`, `string`, `int` and the rest. */
export const SCALAR_TYPES: readonly string[];

/** All fields of an entity: the system fields first, then the declared ones. */
export function entityFields(doc: VardDocument, entity: string): Record<string, FieldLike>;
/** All relations of an entity by name: from its references, its options, and `relations`. */
export function entityRelations(doc: VardDocument, entity: string): Record<string, Relation>;
/** The input of a command, with `expected_version` when the target has `check_version`. */
export function commandInput(doc: VardDocument, command: string): Record<string, FieldLike>;
/** The entities that can change what a view returns. */
export function viewDependencies(doc: VardDocument, view: string): Set<string>;
/** The entities a command can change, also through `cascade` and `set_null` when it deletes. */
export function commandChanges(doc: VardDocument, command: string): Set<string>;
/** The views in `invalidates` of every answer from a command, sorted by name. */
export function invalidatedViews(doc: VardDocument, command: string): string[];

/**
 * Checks one JSON value against a field, and gives its canonical form.
 * It does not use `default` or `optional`: a missing value (`undefined`) is always an error, so the
 * caller fills in the default or skips the field first. For a `file` field it accepts a UUID, the id
 * from the upload, and does not look at `accept` or `max_bytes`.
 * `types` is `types` of the document, and is needed for enums.
 */
export function parseValue(
  field: FieldLike,
  value: unknown,
  types?: Record<string, { values: string[] }>,
): { ok: true; value: unknown } | { ok: false; message: string };
/** Orders two decimal texts by value, without floats. */
export function compareDecimals(a: string, b: string): -1 | 0 | 1;
/** A `RegExp` that matches the whole value, from an I-Regexp (RFC 9485). Throws when it is not one. */
export function compilePattern(pattern: string): RegExp;
/** What is wrong with a pattern, or `null` when it is an I-Regexp. */
export function patternProblem(pattern: string): string | null;
/**
 * A valid name close to an invalid one, or `null`.
 * `rule` is `SnakeName`, `PascalName`, `CamelName`, `OperationName` or `EnumValue`.
 */
export function suggestName(rule: string, name: string): string | null;
