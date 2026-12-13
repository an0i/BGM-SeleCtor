import {
  FIELDS,
  OPERATORS_BY_TYPE,
  QueryAstSchema,
  getWindowResultType,
  isConditionGroup,
  type ConditionValue,
  type FieldName,
  type FieldType,
  type Logic,
  type NullsOrder,
  type Operator,
  type OrderByItem,
  type QualifyCondition,
  type QualifyGroup,
  type QueryAst,
  type QueryStep,
  type ScalarFieldName,
  type ScalarValue,
  type SortDirection,
  type WhereCondition,
  type WhereGroup,
  type WindowExpr,
  type WindowFn,
} from "./query/index.ts";

export interface EditorOrderByItem {
  id: string;
  field: ScalarFieldName;
  direction: SortDirection;
  nulls: NullsOrder | "";
  disabled?: boolean;
}

export interface EditorWhereCondition {
  id: string;
  kind: "condition";
  field: FieldName;
  op: Operator;
  value: string;
  valueEnd?: string;
  disabled?: boolean;
}

export interface EditorQualifyCondition {
  id: string;
  kind: "condition";
  fn: WindowFn;
  field?: ScalarFieldName;
  partitionBy: ScalarFieldName[];
  orderBy: EditorOrderByItem[];
  op: Operator;
  value: string;
  valueEnd?: string;
  disabled?: boolean;
}

export interface EditorConditionGroup<TCondition> {
  id: string;
  kind: "group";
  logic: Logic;
  not: boolean;
  disabled?: boolean;
  items: Array<TCondition | EditorConditionGroup<TCondition>>;
}

export type EditorConditionNode<TCondition> = TCondition | EditorConditionGroup<TCondition>;

export interface EditorQueryStep {
  id: string;
  name: string;
  disabled?: boolean;
  where: EditorConditionGroup<EditorWhereCondition>;
  qualify: EditorConditionGroup<EditorQualifyCondition>;
  orderBy: EditorOrderByItem[];
  limit: number | null;
  offset: number | null;
}

export interface EditorQueryState {
  steps: EditorQueryStep[];
}

export const SUBJECT_TYPE_OPTIONS = [
  { value: "1", label: "书籍" },
  { value: "2", label: "动画" },
  { value: "3", label: "音乐" },
  { value: "4", label: "游戏" },
  { value: "6", label: "三次元" },
] as const;

export const SUBJECT_TYPE_LABEL_MAP = new Map<number, string>(
  SUBJECT_TYPE_OPTIONS.map((opt) => [Number(opt.value), opt.label]),
);

export const NULLABLE_FIELDS = new Set<FieldName>([
  "name_cn",
  "platform",
  "score",
  "rank",
  "date",
  "year",
  "month",
]);

const IN_OP_FIELDS = new Set<FieldName>(["type", "sub_type", "platform", "year", "month"]);

export const NULLARY_OPS = new Set<Operator>([
  "is_null",
  "is_not_null",
  "is_empty",
  "is_not_empty",
]);

export const ARRAY_OPS = new Set<Operator>(["in", "not_in", "has_any", "has_all"]);

export const OPERATOR_LABELS: Record<Operator, string> = {
  "=": "=",
  "!=": "≠",
  ">": ">",
  ">=": "≥",
  "<": "<",
  "<=": "≤",
  between: "介于",
  in: "属于",
  not_in: "不属于",
  is_null: "为空",
  is_not_null: "不为空",
  contains: "包含",
  not_contains: "不包含",
  starts_with: "开头为",
  ends_with: "结尾为",
  has: "包含",
  not_has: "不包含",
  has_any: "包含任一",
  has_all: "包含全部",
  is_empty: "为空",
  is_not_empty: "不为空",
};

export interface WindowFnOption {
  value: WindowFn;
  label: string;
  needsField: boolean;
  optionalField?: boolean;
  numericOnly?: boolean;
}

export const WINDOW_FN_OPTIONS: ReadonlyArray<WindowFnOption> = [
  { value: "row_number", label: "行号", needsField: false },
  { value: "rank", label: "并列跳跃排名", needsField: false },
  { value: "dense_rank", label: "并列连续排名", needsField: false },
  { value: "percent_rank", label: "百分比排名", needsField: false },
  { value: "cume_dist", label: "累积分布", needsField: false },
  { value: "count", label: "计数", needsField: false, optionalField: true },
  { value: "sum", label: "求和", needsField: true, numericOnly: true },
  { value: "avg", label: "平均值", needsField: true, numericOnly: true },
  { value: "min", label: "最小值", needsField: true },
  { value: "max", label: "最大值", needsField: true },
];

export const WINDOW_FN_MAP: Record<WindowFn, WindowFnOption> = Object.fromEntries(
  WINDOW_FN_OPTIONS.map((opt) => [opt.value, opt]),
) as Record<WindowFn, WindowFnOption>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

let idCounter = 0;

export function createId(prefix = "node"): string {
  idCounter += 1;
  return `${prefix}_${idCounter}`;
}

export function getOperatorsForField(
  field: FieldName,
  currentOp?: Operator,
): Array<{ value: Operator; label: string }> {
  const fieldType = FIELDS[field].type;
  const nullable = NULLABLE_FIELDS.has(field);
  const allOps = OPERATORS_BY_TYPE[fieldType] as readonly Operator[];

  const preferredOrder =
    field === "sub_type"
      ? (["=", "!=", "in", "not_in"] as const)
      : fieldType === "string"
        ? ([
            "contains",
            "not_contains",
            "=",
            "!=",
            "starts_with",
            "ends_with",
            "in",
            "not_in",
            "is_null",
            "is_not_null",
          ] as const)
        : fieldType === "string_list" || fieldType === "tag_list"
          ? (["has_any", "has_all", "not_has", "has", "is_not_empty", "is_empty"] as const)
          : allOps;

  const listToFilter: readonly Operator[] =
    currentOp && !preferredOrder.includes(currentOp as never)
      ? [...preferredOrder, currentOp]
      : preferredOrder;

  return listToFilter
    .filter((op) => {
      if (op === currentOp) return true;
      if (!nullable && (op === "is_null" || op === "is_not_null")) {
        return false;
      }
      if ((op === "in" || op === "not_in") && !IN_OP_FIELDS.has(field)) {
        return false;
      }
      if (
        (fieldType === "string_list" || fieldType === "tag_list") &&
        op !== "has_any" &&
        op !== "has_all" &&
        op !== "not_has"
      ) {
        return false;
      }
      if (
        (field === "type" || field === "platform") &&
        (op === ">" || op === ">=" || op === "<" || op === "<=" || op === "between")
      ) {
        return false;
      }
      return true;
    })
    .map((op) => ({ value: op, label: OPERATOR_LABELS[op] }));
}

export function getOperatorsForWindowType(
  resultType: FieldType,
): Array<{ value: Operator; label: string }> {
  const ops = OPERATORS_BY_TYPE[resultType] as readonly Operator[];
  const preferredOrder =
    resultType === "number"
      ? (["<=", "<", "=", "!=", ">", ">=", "between", "in", "not_in", "is_null", "is_not_null"] as const)
      : ops;
  return preferredOrder.map((op) => ({ value: op, label: OPERATOR_LABELS[op] }));
}

export function getDefaultOpForField(field: FieldName): Operator {
  return getOperatorsForField(field)[0].value;
}

export function getDefaultValueForField(field: FieldName): string {
  if (field === "sub_type") return "动画 · TV";
  const type = FIELDS[field].type;
  switch (type) {
    case "boolean":
      return "false";
    case "date":
      return "2020-01-01";
    case "number":
      if (field === "type") return "2";
      if (field === "score") return "7.5";
      if (field === "year") return "2025";
      if (field === "month") return "1";
      return "0";
    default:
      return "";
  }
}

export function getDefaultValueForType(type: FieldType): string {
  switch (type) {
    case "boolean":
      return "false";
    case "date":
      return "2020-01-01";
    case "number":
      return "10";
    default:
      return "";
  }
}

export function createDefaultOrderByItem(
  field: ScalarFieldName = "rank",
  direction: SortDirection = "asc",
): EditorOrderByItem {
  return {
    id: createId("order"),
    field,
    direction,
    nulls: NULLABLE_FIELDS.has(field) ? "last" : "",
  };
}

export function createDefaultWhereCondition(field: FieldName = "type"): EditorWhereCondition {
  return {
    id: createId("where"),
    kind: "condition",
    field,
    op: getDefaultOpForField(field),
    value: getDefaultValueForField(field),
  };
}

export function createDefaultQualifyCondition(
  fn: WindowFn = "row_number",
): EditorQualifyCondition {
  const fnMeta = WINDOW_FN_MAP[fn];
  const field: ScalarFieldName | undefined = fnMeta.needsField ? "score" : undefined;
  const resultType = getWindowResultType({ fn, field });
  return {
    id: createId("qualify"),
    kind: "condition",
    fn,
    ...(field ? { field } : {}),
    partitionBy: ["year"],
    orderBy: [createDefaultOrderByItem("rank", "asc")],
    op: getOperatorsForWindowType(resultType)[0].value,
    value: getDefaultValueForType(resultType),
  };
}

export function createDefaultGroup<TCondition>(
  logic: Logic = "and",
  items: Array<EditorConditionNode<TCondition>> = [],
  not = false,
): EditorConditionGroup<TCondition> {
  return {
    id: createId("group"),
    kind: "group",
    logic,
    not,
    items,
  };
}

export function createDefaultQueryStep(index = 1): EditorQueryStep {
  return {
    id: createId("step"),
    name: `step_${index}`,
    where: createDefaultGroup<EditorWhereCondition>("and", []),
    qualify: createDefaultGroup<EditorQualifyCondition>("and", []),
    orderBy: [],
    limit: null,
    offset: null,
  };
}

export function createEmptyEditorState(): EditorQueryState {
  return {
    steps: [createDefaultQueryStep(1)],
  };
}

export function createDefaultAst(): QueryAst {
  return {
    where: {
      logic: "and",
      items: [
        { field: "type", op: "=", value: 2 },
        { field: "nsfw", op: "=", value: false },
      ],
    },
    orderBy: [{ field: "rank", direction: "asc", nulls: "last" }],
  };
}

export function createPresetAst(): QueryAst {
  return {
    steps: [
      {
        name: "yearly_top",
        where: {
          logic: "and",
          items: [
            { field: "sub_type", op: "in", value: ["动画 · TV", "动画 · 剧场版"] },
            { field: "nsfw", op: "=", value: false },
            { field: "year", op: "between", value: [2016, 2025] },
            { field: "score_total", op: ">=", value: 2000 },
            {
              logic: "or",
              items: [
                { field: "meta_tags", op: "has_any", value: ["原创", "科幻"] },
                { field: "tags", op: "has_any", value: ["悬疑", "奇幻"] },
              ],
            },
            { field: "meta_tags", op: "has_all", value: ["原创"], disabled: true },
          ],
        },
        qualify: {
          logic: "and",
          items: [
            {
              window: {
                fn: "row_number",
                partitionBy: ["year"],
                orderBy: [{ field: "rank", direction: "asc", nulls: "last" }],
              },
              op: "<=",
              value: 3,
            },
          ],
        },
      },
      {
        where: {
          logic: "and",
          items: [{ field: "score", op: ">=", value: 7.8 }],
        },
        orderBy: [
          { field: "year", direction: "desc", nulls: "last" },
          { field: "rank", direction: "asc", nulls: "last" },
        ],
      },
    ],
  };
}

function splitListDraft(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function isValidIsoDate(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseScalar(type: FieldType, raw: string): ScalarValue | null {
  const trimmed = raw.trim();
  switch (type) {
    case "number": {
      if (trimmed === "") return null;
      const num = Number(trimmed);
      return Number.isFinite(num) ? num : null;
    }
    case "boolean":
      if (trimmed === "true") return true;
      if (trimmed === "false") return false;
      return null;
    case "date":
      return isValidIsoDate(trimmed) ? trimmed : null;
    case "string":
    case "string_list":
    case "tag_list":
      return trimmed.length > 0 ? trimmed : null;
  }
}

function compileValue(
  type: FieldType,
  op: Operator,
  rawValue: string,
  rawValueEnd: string | undefined,
  label: string,
  warnings: string[],
): { ok: true; value?: ConditionValue } | { ok: false } {
  if (NULLARY_OPS.has(op)) {
    return { ok: true };
  }

  if (op === "between") {
    const start = parseScalar(type, rawValue);
    const end = parseScalar(type, rawValueEnd ?? "");
    if (start === null || end === null) {
      warnings.push(`「${label}」的范围值未填写完整，已忽略该条件`);
      return { ok: false };
    }
    return { ok: true, value: [start, end] };
  }

  if (ARRAY_OPS.has(op)) {
    const parts = splitListDraft(rawValue);
    const parsed: ScalarValue[] = [];
    for (const part of parts) {
      const val = parseScalar(type, part);
      if (val !== null) {
        parsed.push(val);
      }
    }
    if (parsed.length === 0) {
      warnings.push(`「${label}」尚未选择或输入有效值，已忽略该条件`);
      return { ok: false };
    }
    return { ok: true, value: parsed };
  }

  const scalar = parseScalar(type, rawValue);
  if (scalar === null) {
    warnings.push(`「${label}」的值无效或为空，已忽略该条件`);
    return { ok: false };
  }
  return { ok: true, value: scalar };
}

function compileOrderBy(items: ReadonlyArray<EditorOrderByItem>): OrderByItem[] {
  return items.map((item) => {
    const out: OrderByItem = {
      field: item.field,
      direction: item.direction,
    };
    if (item.nulls) {
      out.nulls = item.nulls;
    }
    if (item.disabled) {
      out.disabled = true;
    }
    return out;
  });
}

function compileWhereGroup(
  group: EditorConditionGroup<EditorWhereCondition>,
  warnings: string[],
  parentDisabled = false,
): WhereGroup | undefined {
  const groupDisabled = parentDisabled || Boolean(group.disabled);
  const compiledItems: WhereGroup["items"] = [];

  for (const item of group.items) {
    if (item.kind === "group") {
      const sub = compileWhereGroup(item, warnings, groupDisabled);
      if (sub) {
        compiledItems.push(sub);
      }
    } else {
      const fieldDef = FIELDS[item.field];
      const itemWarnings = groupDisabled || item.disabled ? [] : warnings;
      const res = compileValue(
        fieldDef.type,
        item.op,
        item.value,
        item.valueEnd,
        fieldDef.label,
        itemWarnings,
      );
      if (res.ok) {
        const cond: WhereCondition = {
          field: item.field,
          op: item.op,
          ...(res.value !== undefined ? { value: res.value } : {}),
          ...(item.disabled ? { disabled: true } : {}),
        };
        compiledItems.push(cond);
      }
    }
  }

  if (compiledItems.length === 0) {
    return undefined;
  }

  return {
    logic: group.logic,
    ...(group.not ? { not: true } : {}),
    ...(group.disabled ? { disabled: true } : {}),
    items: compiledItems,
  };
}

function compileQualifyGroup(
  group: EditorConditionGroup<EditorQualifyCondition>,
  warnings: string[],
  parentDisabled = false,
): QualifyGroup | undefined {
  const groupDisabled = parentDisabled || Boolean(group.disabled);
  const compiledItems: QualifyGroup["items"] = [];

  for (const item of group.items) {
    if (item.kind === "group") {
      const sub = compileQualifyGroup(item, warnings, groupDisabled);
      if (sub) {
        compiledItems.push(sub);
      }
    } else {
      const fnMeta = WINDOW_FN_MAP[item.fn];
      const windowExpr: WindowExpr = {
        fn: item.fn,
        ...(fnMeta.needsField || (fnMeta.optionalField && item.field)
          ? { field: item.field ?? "score" }
          : {}),
        ...(item.partitionBy.length > 0 ? { partitionBy: [...item.partitionBy] } : {}),
        ...(item.orderBy.length > 0 ? { orderBy: compileOrderBy(item.orderBy) } : {}),
      };
      const resultType = getWindowResultType(windowExpr);
      const itemWarnings = groupDisabled || item.disabled ? [] : warnings;
      const res = compileValue(
        resultType,
        item.op,
        item.value,
        item.valueEnd,
        `窗口函数 ${fnMeta.label}`,
        itemWarnings,
      );
      if (res.ok) {
        const cond: QualifyCondition = {
          window: windowExpr,
          op: item.op,
          ...(res.value !== undefined ? { value: res.value } : {}),
          ...(item.disabled ? { disabled: true } : {}),
        };
        compiledItems.push(cond);
      }
    }
  }

  if (compiledItems.length === 0) {
    return undefined;
  }

  return {
    logic: group.logic,
    ...(group.not ? { not: true } : {}),
    ...(group.disabled ? { disabled: true } : {}),
    items: compiledItems,
  };
}

function sanitizeCteName(
  raw: string,
  index: number,
  usedNames: Set<string>,
  warnings: string[],
): string {
  const trimmed = raw.trim();
  let candidate = trimmed.replace(/[^a-zA-Z0-9_]/g, "_");
  if (!candidate || /^[0-9]/.test(candidate) || candidate.toLowerCase() === "subject") {
    candidate = `step_${index + 1}`;
  }
  let finalName = candidate;
  let suffix = 2;
  while (usedNames.has(finalName.toLowerCase())) {
    finalName = `${candidate}_${suffix}`;
    suffix += 1;
  }
  if (trimmed !== finalName) {
    warnings.push(`步骤 ${index + 1} 标识已规范化为「${finalName}」`);
  }
  usedNames.add(finalName.toLowerCase());
  return finalName;
}

function compileEditorStep(step: EditorQueryStep, warnings: string[]): QueryStep {
  const stepDisabled = Boolean(step.disabled);
  const where = compileWhereGroup(step.where, warnings, stepDisabled);
  const qualify = compileQualifyGroup(step.qualify, warnings, stepDisabled);
  const orderBy = compileOrderBy(step.orderBy);

  const out: QueryStep = {};
  if (stepDisabled) out.disabled = true;
  if (where) out.where = where;
  if (qualify) out.qualify = qualify;
  if (orderBy.length > 0) out.orderBy = orderBy;
  if (step.limit !== null) out.limit = step.limit;
  if (step.offset !== null && step.offset > 0) out.offset = step.offset;
  return out;
}

export function editorStateToAst(state: EditorQueryState): {
  ast: QueryAst;
  warnings: string[];
} {
  const warnings: string[] = [];

  if (state.steps.length === 0) {
    return { ast: {}, warnings };
  }

  if (state.steps.length === 1 && !state.steps[0].disabled) {
    const step = compileEditorStep(state.steps[0], warnings);
    return { ast: QueryAstSchema.parse(step), warnings };
  }

  const usedNames = new Set<string>();
  const compiledSteps: QueryStep[] = state.steps.map((step, index) => {
    const isLast = index === state.steps.length - 1;
    const compiled = compileEditorStep(step, warnings);
    if (!isLast) {
      const name = sanitizeCteName(step.name, index, usedNames, warnings);
      return { name, ...compiled };
    }
    return compiled;
  });

  return { ast: QueryAstSchema.parse({ steps: compiledSteps }), warnings };
}

function valueToStrings(
  op: Operator,
  value: ConditionValue | undefined,
): { value: string; valueEnd?: string } {
  if (NULLARY_OPS.has(op) || value === undefined) {
    return { value: "" };
  }
  if (op === "between" && Array.isArray(value)) {
    return {
      value: String(value[0] ?? ""),
      valueEnd: String(value[1] ?? ""),
    };
  }
  if (Array.isArray(value)) {
    return { value: value.map(String).join(", ") };
  }
  return { value: String(value) };
}

function orderByFromAst(items?: ReadonlyArray<OrderByItem>): EditorOrderByItem[] {
  if (!items) return [];
  return items.map((item) => ({
    id: createId("order"),
    field: item.field,
    direction: item.direction ?? "asc",
    nulls: item.nulls ?? "",
    ...(item.disabled ? { disabled: true } : {}),
  }));
}

function whereGroupFromAst(group?: WhereGroup): EditorConditionGroup<EditorWhereCondition> {
  if (!group) {
    return createDefaultGroup<EditorWhereCondition>("and", []);
  }
  return {
    id: createId("group"),
    kind: "group",
    logic: group.logic,
    not: Boolean(group.not),
    ...(group.disabled ? { disabled: true } : {}),
    items: group.items.map((node) => {
      if (isConditionGroup(node)) {
        return whereGroupFromAst(node);
      }
      const { value, valueEnd } = valueToStrings(node.op, node.value);
      return {
        id: createId("where"),
        kind: "condition",
        field: node.field,
        op: node.op,
        value,
        valueEnd,
        ...(node.disabled ? { disabled: true } : {}),
      };
    }),
  };
}

function qualifyGroupFromAst(group?: QualifyGroup): EditorConditionGroup<EditorQualifyCondition> {
  if (!group) {
    return createDefaultGroup<EditorQualifyCondition>("and", []);
  }
  return {
    id: createId("group"),
    kind: "group",
    logic: group.logic,
    not: Boolean(group.not),
    ...(group.disabled ? { disabled: true } : {}),
    items: group.items.map((node) => {
      if (isConditionGroup(node)) {
        return qualifyGroupFromAst(node);
      }
      const { value, valueEnd } = valueToStrings(node.op, node.value);
      return {
        id: createId("qualify"),
        kind: "condition",
        fn: node.window.fn,
        field: node.window.field,
        partitionBy: node.window.partitionBy ? [...node.window.partitionBy] : [],
        orderBy: orderByFromAst(node.window.orderBy),
        op: node.op,
        value,
        valueEnd,
        ...(node.disabled ? { disabled: true } : {}),
      };
    }),
  };
}

function stepFromAst(step: QueryStep, index: number): EditorQueryStep {
  return {
    id: createId("step"),
    name: step.name ?? `step_${index + 1}`,
    ...(step.disabled ? { disabled: true } : {}),
    where: whereGroupFromAst(step.where),
    qualify: qualifyGroupFromAst(step.qualify),
    orderBy: orderByFromAst(step.orderBy),
    limit: step.limit ?? null,
    offset: step.offset ?? null,
  };
}

export function astToEditorState(ast: QueryAst): EditorQueryState {
  const parsed = QueryAstSchema.parse(ast);
  if (parsed.steps && parsed.steps.length > 0) {
    return {
      steps: parsed.steps.map((step, idx) => stepFromAst(step, idx)),
    };
  }
  return {
    steps: [stepFromAst(parsed, 0)],
  };
}
