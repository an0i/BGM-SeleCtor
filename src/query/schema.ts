import {
  FIELD_NAMES,
  FIELDS,
  OPERATORS_BY_TYPE,
  SCALAR_FIELD_NAMES,
  type FieldName,
  type FieldType,
  type Operator,
  type ScalarFieldName,
} from "./fields.ts";

export const LOGIC_VALUES = ["and", "or"] as const;
export type Logic = (typeof LOGIC_VALUES)[number];

export const SORT_DIRECTIONS = ["asc", "desc"] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export const NULLS_ORDERS = ["first", "last"] as const;
export type NullsOrder = (typeof NULLS_ORDERS)[number];

export const RANK_WINDOW_FNS = [
  "row_number",
  "rank",
  "dense_rank",
  "percent_rank",
  "cume_dist",
] as const;

export const AGG_WINDOW_FNS = ["count", "sum", "avg", "min", "max"] as const;
const WINDOW_FNS = [...RANK_WINDOW_FNS, ...AGG_WINDOW_FNS] as const;
export type WindowFn = (typeof WINDOW_FNS)[number];

export type ScalarValue = number | string | boolean;
export type ConditionValue = ScalarValue | ScalarValue[];

export interface OrderByItem {
  field: ScalarFieldName;
  direction?: SortDirection;
  nulls?: NullsOrder;
  disabled?: boolean;
}

export interface WindowExpr {
  fn: WindowFn;
  field?: ScalarFieldName;
  partitionBy?: ScalarFieldName[];
  orderBy?: OrderByItem[];
}

export interface WhereCondition {
  field: FieldName;
  op: Operator;
  value?: ConditionValue;
  disabled?: boolean;
}

export interface QualifyCondition {
  window: WindowExpr;
  op: Operator;
  value?: ConditionValue;
  disabled?: boolean;
}

export interface ConditionGroup<TCondition> {
  logic: Logic;
  not?: boolean;
  disabled?: boolean;
  items: Array<TCondition | ConditionGroup<TCondition>>;
}

export type WhereGroup = ConditionGroup<WhereCondition>;
export type QualifyGroup = ConditionGroup<QualifyCondition>;

export interface QueryStep {
  name?: string;
  disabled?: boolean;
  where?: WhereGroup;
  qualify?: QualifyGroup;
  orderBy?: OrderByItem[];
  limit?: number;
  offset?: number;
}

export interface QueryAst {
  where?: WhereGroup;
  qualify?: QualifyGroup;
  orderBy?: OrderByItem[];
  limit?: number;
  offset?: number;
  steps?: QueryStep[];
}

export const NULLARY_OPS = new Set<Operator>([
  "is_null",
  "is_not_null",
  "is_empty",
  "is_not_empty",
]);

export const ARRAY_OPS = new Set<Operator>(["in", "not_in", "has_any", "has_all"]);

const FIELD_NAME_SET = new Set<string>(FIELD_NAMES);
const SCALAR_FIELD_NAME_SET = new Set<string>(SCALAR_FIELD_NAMES);
const LOGIC_SET = new Set<string>(LOGIC_VALUES);
const SORT_DIRECTION_SET = new Set<string>(SORT_DIRECTIONS);
const NULLS_ORDER_SET = new Set<string>(NULLS_ORDERS);
const WINDOW_FN_SET = new Set<string>(WINDOW_FNS);
const RANK_FN_SET = new Set<WindowFn>(RANK_WINDOW_FNS);
const NUMERIC_AGG_FN_SET = new Set<WindowFn>(["sum", "avg"]);
const CTE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(raw: unknown): raw is string {
  if (typeof raw !== "string" || !ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isConditionGroup<T>(node: T | ConditionGroup<T>): node is ConditionGroup<T> {
  return typeof node === "object" && node !== null && "logic" in node;
}

export function getWindowResultType(expr: WindowExpr): FieldType {
  if ((expr.fn === "min" || expr.fn === "max") && expr.field !== undefined) {
    return FIELDS[expr.field].type;
  }
  return "number";
}

function asRecord(input: unknown, path: string): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error(`${path}: expected an object`);
  }
  return input as Record<string, unknown>;
}

function parseOptionalBoolean(value: unknown, path: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new Error(`${path}: expected a boolean`);
  }
  return value;
}

function parseOptionalNonNegInt(value: unknown, path: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${path}: expected a non-negative integer`);
  }
  return value;
}

function parseScalarField(value: unknown, path: string): ScalarFieldName {
  if (typeof value !== "string" || !SCALAR_FIELD_NAME_SET.has(value)) {
    throw new Error(`${path}: invalid scalar field "${String(value)}"`);
  }
  return value as ScalarFieldName;
}

function isValidScalarForType(type: FieldType, value: unknown): value is ScalarValue {
  switch (type) {
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "date":
      return isValidIsoDate(value);
    case "string":
    case "string_list":
    case "tag_list":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
  }
}

function parseOpAndValue(
  type: FieldType,
  rawOp: unknown,
  rawValue: unknown,
  path: string,
): { op: Operator; value?: ConditionValue } {
  const allowedOps = OPERATORS_BY_TYPE[type] as readonly string[];
  if (typeof rawOp !== "string" || !allowedOps.includes(rawOp)) {
    throw new Error(`${path}.op: operator "${String(rawOp)}" is not supported for type "${type}"`);
  }
  const op = rawOp as Operator;

  if (NULLARY_OPS.has(op)) {
    if (rawValue !== undefined) {
      throw new Error(`${path}.value: operator "${op}" must not have a value`);
    }
    return { op };
  }

  if (op === "between") {
    if (
      !Array.isArray(rawValue) ||
      rawValue.length !== 2 ||
      !isValidScalarForType(type, rawValue[0]) ||
      !isValidScalarForType(type, rawValue[1])
    ) {
      throw new Error(`${path}.value: operator "between" requires a [${type}, ${type}] tuple`);
    }
    return { op, value: [rawValue[0], rawValue[1]] };
  }

  if (ARRAY_OPS.has(op)) {
    if (
      !Array.isArray(rawValue) ||
      rawValue.length === 0 ||
      !rawValue.every((v) => isValidScalarForType(type, v))
    ) {
      throw new Error(`${path}.value: operator "${op}" requires a non-empty array of ${type}`);
    }
    return { op, value: [...rawValue] };
  }

  if (!isValidScalarForType(type, rawValue)) {
    throw new Error(`${path}.value: operator "${op}" requires a valid ${type} value`);
  }
  return { op, value: rawValue };
}

function parseOrderByItem(input: unknown, path: string): OrderByItem {
  const obj = asRecord(input, path);
  const out: OrderByItem = {
    field: parseScalarField(obj.field, `${path}.field`),
  };
  if (obj.direction !== undefined) {
    if (typeof obj.direction !== "string" || !SORT_DIRECTION_SET.has(obj.direction)) {
      throw new Error(`${path}.direction: invalid sort direction`);
    }
    out.direction = obj.direction as SortDirection;
  }
  if (obj.nulls !== undefined) {
    if (typeof obj.nulls !== "string" || !NULLS_ORDER_SET.has(obj.nulls)) {
      throw new Error(`${path}.nulls: invalid nulls order`);
    }
    out.nulls = obj.nulls as NullsOrder;
  }
  const disabled = parseOptionalBoolean(obj.disabled, `${path}.disabled`);
  if (disabled !== undefined) out.disabled = disabled;
  return out;
}

function parseOptionalOrderBy(input: unknown, path: string): OrderByItem[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) {
    throw new Error(`${path}: expected an array`);
  }
  return input.map((item, idx) => parseOrderByItem(item, `${path}[${idx}]`));
}

function parseWindowExpr(input: unknown, path: string): WindowExpr {
  const obj = asRecord(input, path);
  if (typeof obj.fn !== "string" || !WINDOW_FN_SET.has(obj.fn)) {
    throw new Error(`${path}.fn: invalid window function "${String(obj.fn)}"`);
  }
  const fn = obj.fn as WindowFn;
  const field = obj.field !== undefined ? parseScalarField(obj.field, `${path}.field`) : undefined;

  if (RANK_FN_SET.has(fn) && field !== undefined) {
    throw new Error(`${path}.field: window function "${fn}" does not take a field`);
  }
  if (!RANK_FN_SET.has(fn) && fn !== "count" && field === undefined) {
    throw new Error(`${path}.field: window function "${fn}" requires a field`);
  }
  if (NUMERIC_AGG_FN_SET.has(fn) && field !== undefined && FIELDS[field].type !== "number") {
    throw new Error(`${path}.field: window function "${fn}" requires a numeric field`);
  }

  let partitionBy: ScalarFieldName[] | undefined;
  if (obj.partitionBy !== undefined) {
    if (!Array.isArray(obj.partitionBy)) {
      throw new Error(`${path}.partitionBy: expected an array`);
    }
    partitionBy = obj.partitionBy.map((f, idx) =>
      parseScalarField(f, `${path}.partitionBy[${idx}]`),
    );
  }

  const orderBy = parseOptionalOrderBy(obj.orderBy, `${path}.orderBy`);
  return {
    fn,
    ...(field !== undefined ? { field } : {}),
    ...(partitionBy !== undefined ? { partitionBy } : {}),
    ...(orderBy !== undefined ? { orderBy } : {}),
  };
}

function parseWhereCondition(input: unknown, path: string): WhereCondition {
  const obj = asRecord(input, path);
  if (typeof obj.field !== "string" || !FIELD_NAME_SET.has(obj.field)) {
    throw new Error(`${path}.field: invalid field "${String(obj.field)}"`);
  }
  const field = obj.field as FieldName;
  const { op, value } = parseOpAndValue(FIELDS[field].type, obj.op, obj.value, path);
  const disabled = parseOptionalBoolean(obj.disabled, `${path}.disabled`);
  return {
    field,
    op,
    ...(value !== undefined ? { value } : {}),
    ...(disabled !== undefined ? { disabled } : {}),
  };
}

function parseQualifyCondition(input: unknown, path: string): QualifyCondition {
  const obj = asRecord(input, path);
  const window = parseWindowExpr(obj.window, `${path}.window`);
  const { op, value } = parseOpAndValue(getWindowResultType(window), obj.op, obj.value, path);
  const disabled = parseOptionalBoolean(obj.disabled, `${path}.disabled`);
  return {
    window,
    op,
    ...(value !== undefined ? { value } : {}),
    ...(disabled !== undefined ? { disabled } : {}),
  };
}

function parseConditionGroup<T>(
  input: unknown,
  parseLeaf: (item: unknown, path: string) => T,
  path: string,
): ConditionGroup<T> {
  const obj = asRecord(input, path);
  if (typeof obj.logic !== "string" || !LOGIC_SET.has(obj.logic)) {
    throw new Error(`${path}.logic: expected "and" or "or"`);
  }
  if (!Array.isArray(obj.items)) {
    throw new Error(`${path}.items: expected an array`);
  }
  const not = parseOptionalBoolean(obj.not, `${path}.not`);
  const disabled = parseOptionalBoolean(obj.disabled, `${path}.disabled`);
  const items = obj.items.map((item, idx) => {
    const itemPath = `${path}.items[${idx}]`;
    if (typeof item === "object" && item !== null && !Array.isArray(item) && "logic" in item) {
      return parseConditionGroup(item, parseLeaf, itemPath);
    }
    return parseLeaf(item, itemPath);
  });
  return {
    logic: obj.logic as Logic,
    ...(not !== undefined ? { not } : {}),
    ...(disabled !== undefined ? { disabled } : {}),
    items,
  };
}

function parseStepFields(
  obj: Record<string, unknown>,
  path: string,
): Omit<QueryStep, "name" | "disabled"> {
  const where =
    obj.where !== undefined
      ? parseConditionGroup(obj.where, parseWhereCondition, `${path}.where`)
      : undefined;
  const qualify =
    obj.qualify !== undefined
      ? parseConditionGroup(obj.qualify, parseQualifyCondition, `${path}.qualify`)
      : undefined;
  const orderBy = parseOptionalOrderBy(obj.orderBy, `${path}.orderBy`);
  const limit = parseOptionalNonNegInt(obj.limit, `${path}.limit`);
  const offset = parseOptionalNonNegInt(obj.offset, `${path}.offset`);
  return {
    ...(where !== undefined ? { where } : {}),
    ...(qualify !== undefined ? { qualify } : {}),
    ...(orderBy !== undefined ? { orderBy } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(offset !== undefined ? { offset } : {}),
  };
}

function parseQueryStep(input: unknown, path: string): QueryStep {
  const obj = asRecord(input, path);
  let name: string | undefined;
  if (obj.name !== undefined) {
    if (typeof obj.name !== "string" || !CTE_NAME_RE.test(obj.name)) {
      throw new Error(
        `${path}.name: CTE name must be a valid identifier (letters, digits, underscores)`,
      );
    }
    if (obj.name.toLowerCase() === "subject") {
      throw new Error(`${path}.name: CTE name cannot be "subject"`);
    }
    name = obj.name;
  }
  const disabled = parseOptionalBoolean(obj.disabled, `${path}.disabled`);
  return {
    ...(name !== undefined ? { name } : {}),
    ...(disabled !== undefined ? { disabled } : {}),
    ...parseStepFields(obj, path),
  };
}

export function parseQueryAst(input: unknown): QueryAst {
  const obj = asRecord(input, "query");
  const topFields = parseStepFields(obj, "query");

  if (obj.steps === undefined) {
    return topFields;
  }

  if (!Array.isArray(obj.steps) || obj.steps.length === 0) {
    throw new Error("query.steps: must be a non-empty array");
  }
  if (Object.keys(topFields).length > 0) {
    throw new Error(
      'query.steps: cannot combine "steps" with top-level where/qualify/orderBy/limit/offset',
    );
  }

  const steps = obj.steps.map((step, idx) => parseQueryStep(step, `query.steps[${idx}]`));
  const seenNames = new Set<string>();
  for (let i = 0; i < steps.length - 1; i += 1) {
    const rawName = steps[i].name ?? `step_${i + 1}`;
    const key = rawName.toLowerCase();
    if (seenNames.has(key)) {
      throw new Error(`query.steps[${i}].name: duplicate CTE name "${rawName}"`);
    }
    seenNames.add(key);
  }
  return { steps };
}
