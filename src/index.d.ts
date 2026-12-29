export const FORMAT: "vard/1";

export interface Diagnostic {
  severity: "error" | "warning";
  /** See spec/5-rules.md. */
  code: string;
  /** JSON Pointer (RFC 6901) to the place in the document. */
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Diagnostic[];
  warnings: Diagnostic[];
}

export function validate(doc: unknown): ValidationResult;

export interface FieldLike {
  type: string;
  nullable?: boolean;
  optional?: boolean;
  array?: boolean;
  scale?: number;
  constraints?: {
    min_len?: number;
    max_len?: number;
    min?: number | string;
    max?: number | string;
    pattern?: string;
  };
  [key: string]: unknown;
}

export type Relation =
  | { kind: "one"; target: string; foreign_key: string }
  | { kind: "many"; target: string; foreign_key: string }
  | { kind: "choice"; choice_set: string; foreign_key: string };

/** The functions below expect a document that `validate` has accepted. */
export type VardDocument = Record<string, any>;

export const SYSTEM_FIELD_NAMES: readonly string[];
export const CHOICE_FIELDS: Readonly<Record<string, FieldLike>>;
export const RESERVED_ERROR_CODES: readonly string[];
export const SCALAR_TYPES: readonly string[];

export function entityFields(doc: VardDocument, entity: string): Record<string, FieldLike>;
export function entityRelations(doc: VardDocument, entity: string): Record<string, Relation>;
export function commandInput(doc: VardDocument, command: string): Record<string, FieldLike>;
export function viewDependencies(doc: VardDocument, view: string): Set<string>;
export function commandChanges(doc: VardDocument, command: string): Set<string>;
export function invalidatedViews(doc: VardDocument, command: string): string[];

export function parseValue(
  field: FieldLike,
  value: unknown,
  types?: Record<string, { values: string[] }>,
): { ok: true; value: unknown } | { ok: false; message: string };
export function compareDecimals(a: string, b: string): -1 | 0 | 1;
export function compilePattern(pattern: string): RegExp;
export function patternProblem(pattern: string): string | null;
export function suggestName(rule: string, name: string): string | null;
