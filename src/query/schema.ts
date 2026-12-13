import { z } from "zod";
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
export const WINDOW_FNS = [...RANK_WINDOW_FNS, ...AGG_WINDOW_FNS] as const;
export type WindowFn = (typeof WINDOW_FNS)[number];

export const ALL_OPERATORS = [
  "=",
  "!=",
  ">",
  ">=",
  "<",
  "<=",
  "between",
  "in",
  "not_in",
  "is_null",
  "is_not_null",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
  "has",
  "not_has",
  "has_any",
  "has_all",
  "is_empty",
  "is_not_empty",
] as const satisfies readonly Operator[];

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

export function isConditionGroup<T>(node: T | ConditionGroup<T>): node is ConditionGroup<T> {
  return typeof node === "object" && node !== null && "logic" in node;
}

const NULLARY_OPS = new Set<Operator>(["is_null", "is_not_null", "is_empty", "is_not_empty"]);
const ARRAY_OPS = new Set<Operator>(["in", "not_in", "has_any", "has_all"]);
const IsoDateSchema = z.iso.date();

function isValidScalarForType(type: FieldType, value: unknown): boolean {
  switch (type) {
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "date":
      return IsoDateSchema.safeParse(value).success;
    case "string":
    case "string_list":
    case "tag_list":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
  }
}

export function getWindowResultType(expr: WindowExpr): FieldType {
  if ((expr.fn === "min" || expr.fn === "max") && expr.field !== undefined) {
    return FIELDS[expr.field].type;
  }
  return "number";
}

function validateOpAndValue(
  type: FieldType,
  op: Operator,
  value: unknown,
  ctx: z.RefinementCtx,
): void {
  const allowedOps = OPERATORS_BY_TYPE[type] as readonly string[];
  if (!allowedOps.includes(op)) {
    ctx.addIssue({
      code: "custom",
      path: ["op"],
      message: `Operator "${op}" is not supported for type "${type}"`,
    });
    return;
  }

  if (NULLARY_OPS.has(op)) {
    if (value !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: `Operator "${op}" must not have a value`,
      });
    }
    return;
  }

  if (op === "between") {
    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      !isValidScalarForType(type, value[0]) ||
      !isValidScalarForType(type, value[1])
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: `Operator "between" requires a 2-element [${type}, ${type}] tuple`,
      });
    }
    return;
  }

  if (ARRAY_OPS.has(op)) {
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      !value.every((v) => isValidScalarForType(type, v))
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: `Operator "${op}" requires a non-empty array of ${type} values`,
      });
    }
    return;
  }

  if (!isValidScalarForType(type, value)) {
    ctx.addIssue({
      code: "custom",
      path: ["value"],
      message: `Operator "${op}" requires a valid ${type} value`,
    });
  }
}

const FieldNameSchema = z.enum(FIELD_NAMES);
const ScalarFieldNameSchema = z.enum(SCALAR_FIELD_NAMES);
const LogicSchema = z.enum(LOGIC_VALUES);
const OperatorSchema = z.enum(ALL_OPERATORS);
const ScalarValueSchema = z.union([z.number().finite(), z.string(), z.boolean()]);

export const OrderByItemSchema: z.ZodType<OrderByItem> = z.object({
  field: ScalarFieldNameSchema,
  direction: z.enum(SORT_DIRECTIONS).optional(),
  nulls: z.enum(NULLS_ORDERS).optional(),
  disabled: z.boolean().optional(),
});

const RANK_FN_SET = new Set<WindowFn>(RANK_WINDOW_FNS);
const NUMERIC_AGG_FN_SET = new Set<WindowFn>(["sum", "avg"]);

export const WindowExprSchema: z.ZodType<WindowExpr> = z
  .object({
    fn: z.enum(WINDOW_FNS),
    field: ScalarFieldNameSchema.optional(),
    partitionBy: z.array(ScalarFieldNameSchema).optional(),
    orderBy: z.array(OrderByItemSchema).optional(),
  })
  .superRefine((expr, ctx) => {
    if (RANK_FN_SET.has(expr.fn) && expr.field !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["field"],
        message: `Window function "${expr.fn}" does not take a field`,
      });
      return;
    }

    if (!RANK_FN_SET.has(expr.fn) && expr.fn !== "count" && expr.field === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["field"],
        message: `Window function "${expr.fn}" requires a field`,
      });
      return;
    }

    if (
      NUMERIC_AGG_FN_SET.has(expr.fn) &&
      expr.field !== undefined &&
      FIELDS[expr.field].type !== "number"
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["field"],
        message: `Window function "${expr.fn}" requires a numeric field`,
      });
    }
  });

export const WhereConditionSchema: z.ZodType<WhereCondition> = z
  .object({
    field: FieldNameSchema,
    op: OperatorSchema,
    value: z.union([ScalarValueSchema, z.array(ScalarValueSchema)]).optional(),
    disabled: z.boolean().optional(),
  })
  .superRefine((cond, ctx) => {
    validateOpAndValue(FIELDS[cond.field].type, cond.op, cond.value, ctx);
  });

export const QualifyConditionSchema: z.ZodType<QualifyCondition> = z
  .object({
    window: WindowExprSchema,
    op: OperatorSchema,
    value: z.union([ScalarValueSchema, z.array(ScalarValueSchema)]).optional(),
    disabled: z.boolean().optional(),
  })
  .superRefine((cond, ctx) => {
    validateOpAndValue(getWindowResultType(cond.window), cond.op, cond.value, ctx);
  });

function createConditionGroupSchema<T>(
  conditionSchema: z.ZodType<T>,
): z.ZodType<ConditionGroup<T>> {
  const groupSchema: z.ZodType<ConditionGroup<T>> = z.lazy(() =>
    z.object({
      logic: LogicSchema,
      not: z.boolean().optional(),
      disabled: z.boolean().optional(),
      items: z.array(z.union([conditionSchema, groupSchema])),
    }),
  );
  return groupSchema;
}

export const WhereGroupSchema = createConditionGroupSchema(WhereConditionSchema);
export const QualifyGroupSchema = createConditionGroupSchema(QualifyConditionSchema);

const CTE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export const QueryStepSchema: z.ZodType<QueryStep> = z.object({
  name: z
    .string()
    .regex(CTE_NAME_RE, "CTE name must be a valid identifier (letters, digits, underscores)")
    .refine((name) => name.toLowerCase() !== "subject", 'CTE name cannot be "subject"')
    .optional(),
  disabled: z.boolean().optional(),
  where: WhereGroupSchema.optional(),
  qualify: QualifyGroupSchema.optional(),
  orderBy: z.array(OrderByItemSchema).optional(),
  limit: z.int().nonnegative().optional(),
  offset: z.int().nonnegative().optional(),
});

export const QueryAstSchema: z.ZodType<QueryAst> = z
  .object({
    where: WhereGroupSchema.optional(),
    qualify: QualifyGroupSchema.optional(),
    orderBy: z.array(OrderByItemSchema).optional(),
    limit: z.int().nonnegative().optional(),
    offset: z.int().nonnegative().optional(),
    steps: z.array(QueryStepSchema).min(1).optional(),
  })
  .superRefine((ast, ctx) => {
    if (!ast.steps) return;

    if (
      ast.where !== undefined ||
      ast.qualify !== undefined ||
      ast.orderBy !== undefined ||
      ast.limit !== undefined ||
      ast.offset !== undefined
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["steps"],
        message: 'Cannot combine "steps" with top-level where/qualify/orderBy/limit/offset',
      });
    }

    const seenNames = new Set<string>();
    for (let i = 0; i < ast.steps.length - 1; i += 1) {
      const cteName = (ast.steps[i].name ?? `step_${i + 1}`).toLowerCase();
      if (seenNames.has(cteName)) {
        ctx.addIssue({
          code: "custom",
          path: ["steps", i, "name"],
          message: `Duplicate CTE name "${ast.steps[i].name ?? `step_${i + 1}`}"`,
        });
      }
      seenNames.add(cteName);
    }
  });
