import { FIELDS, type FieldType, type Operator } from "./fields.ts";
import {
  QueryAstSchema,
  getWindowResultType,
  isConditionGroup,
  type ConditionGroup,
  type ConditionValue,
  type OrderByItem,
  type QualifyCondition,
  type QueryAst,
  type QueryStep,
  type ScalarValue,
  type WhereCondition,
  type WindowExpr,
} from "./schema.ts";

export interface CompileOptions {
  from?: string;
  select?: string;
}

function escapeString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function escapeLike(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function formatLiteral(type: FieldType, value: ScalarValue): string {
  switch (type) {
    case "number":
      return String(value);
    case "boolean":
      return value ? "TRUE" : "FALSE";
    case "date":
      return `DATE ${escapeString(String(value))}`;
    case "string":
    case "string_list":
    case "tag_list":
      return escapeString(String(value));
  }
}

function compileOrderByItem(item: OrderByItem): string {
  const dir = (item.direction ?? "asc").toUpperCase();
  const nulls = item.nulls ? ` NULLS ${item.nulls.toUpperCase()}` : "";
  return `${item.field} ${dir}${nulls}`;
}

function compileWindowExpr(expr: WindowExpr): string {
  const fn = expr.fn.toUpperCase();
  const arg = expr.field ?? (expr.fn === "count" ? "*" : "");
  const overParts: string[] = [];

  if (expr.partitionBy && expr.partitionBy.length > 0) {
    overParts.push(`PARTITION BY ${expr.partitionBy.join(", ")}`);
  }
  const activeOrderBy = expr.orderBy?.filter((item) => !item.disabled);
  if (activeOrderBy && activeOrderBy.length > 0) {
    overParts.push(`ORDER BY ${activeOrderBy.map(compileOrderByItem).join(", ")}`);
  }

  return `${fn}(${arg}) OVER (${overParts.join(" ")})`;
}

function compileOperator(
  lhs: string,
  type: FieldType,
  op: Operator,
  value: ConditionValue | undefined,
): string {
  switch (op) {
    case "is_null":
      return `${lhs} IS NULL`;
    case "is_not_null":
      return `${lhs} IS NOT NULL`;
    case "is_empty":
      return `len(COALESCE(${lhs}, [])) = 0`;
    case "is_not_empty":
      return `len(COALESCE(${lhs}, [])) > 0`;
    case "=":
    case "!=":
    case ">":
    case ">=":
    case "<":
    case "<=":
      return `${lhs} ${op} ${formatLiteral(type, value as ScalarValue)}`;
    case "between": {
      const [start, end] = value as [ScalarValue, ScalarValue];
      return `${lhs} BETWEEN ${formatLiteral(type, start)} AND ${formatLiteral(type, end)}`;
    }
    case "in":
    case "not_in": {
      const list = (value as ScalarValue[]).map((v) => formatLiteral(type, v)).join(", ");
      const keyword = op === "in" ? "IN" : "NOT IN";
      return `${lhs} ${keyword} (${list})`;
    }
    case "contains":
    case "not_contains": {
      const pattern = escapeString(`%${escapeLike(String(value))}%`);
      const keyword = op === "contains" ? "ILIKE" : "NOT ILIKE";
      return `${lhs} ${keyword} ${pattern} ESCAPE '\\'`;
    }
    case "starts_with": {
      const pattern = escapeString(`${escapeLike(String(value))}%`);
      return `${lhs} ILIKE ${pattern} ESCAPE '\\'`;
    }
    case "ends_with": {
      const pattern = escapeString(`%${escapeLike(String(value))}`);
      return `${lhs} ILIKE ${pattern} ESCAPE '\\'`;
    }
    case "has":
    case "not_has":
    case "has_any":
    case "has_all": {
      const listExpr =
        type === "tag_list"
          ? `list_transform(COALESCE(${lhs}, []), lambda t: t.name)`
          : `COALESCE(${lhs}, [])`;
      if (op === "has") {
        return `list_contains(${listExpr}, ${escapeString(String(value))})`;
      }
      if (op === "not_has") {
        return `NOT list_contains(${listExpr}, ${escapeString(String(value))})`;
      }
      const list = (value as string[]).map(escapeString).join(", ");
      const fn = op === "has_any" ? "list_has_any" : "list_has_all";
      return `${fn}(${listExpr}, [${list}])`;
    }
  }
}

function compileGroup<T extends { disabled?: boolean }>(
  group: ConditionGroup<T>,
  compileLeaf: (leaf: T) => string,
  isRoot = true,
): string | null {
  if (group.disabled) {
    return null;
  }

  const parts: string[] = [];

  for (const item of group.items) {
    if (isConditionGroup(item)) {
      const compiled = compileGroup(item, compileLeaf, false);
      if (compiled !== null) {
        parts.push(compiled);
      }
    } else if (!item.disabled) {
      parts.push(compileLeaf(item));
    }
  }

  if (parts.length === 0) {
    return null;
  }

  const joiner = ` ${group.logic.toUpperCase()} `;
  const joined = parts.join(joiner);

  if (group.not) {
    return `NOT (${joined})`;
  }
  if (!isRoot && parts.length > 1) {
    return `(${joined})`;
  }
  return joined;
}

function compileWhereCondition(cond: WhereCondition): string {
  return compileOperator(cond.field, FIELDS[cond.field].type, cond.op, cond.value);
}

function compileQualifyCondition(cond: QualifyCondition): string {
  const lhs = compileWindowExpr(cond.window);
  return compileOperator(lhs, getWindowResultType(cond.window), cond.op, cond.value);
}

function compileStepSql(
  step: QueryStep,
  select: string,
  from: string,
  indent = "",
): string {
  const clauses = [`SELECT ${select}`, `FROM ${from}`];

  if (step.where) {
    const whereSql = compileGroup(step.where, compileWhereCondition);
    if (whereSql !== null) {
      clauses.push(`WHERE ${whereSql}`);
    }
  }

  if (step.qualify) {
    const qualifySql = compileGroup(step.qualify, compileQualifyCondition);
    if (qualifySql !== null) {
      clauses.push(`QUALIFY ${qualifySql}`);
    }
  }

  const activeOrderBy = step.orderBy?.filter((item) => !item.disabled);
  if (activeOrderBy && activeOrderBy.length > 0) {
    clauses.push(`ORDER BY ${activeOrderBy.map(compileOrderByItem).join(", ")}`);
  }

  if (step.limit !== undefined) {
    clauses.push(`LIMIT ${step.limit}`);
  }

  if (step.offset !== undefined) {
    clauses.push(`OFFSET ${step.offset}`);
  }

  if (!indent) {
    return clauses.join("\n");
  }
  return clauses.map((line) => `${indent}${line}`).join("\n");
}

export function astToSql(ast: QueryAst, options: CompileOptions = {}): string {
  const parsed = QueryAstSchema.parse(ast);
  const select = options.select ?? "*";
  const from = options.from ?? "subject";

  if (!parsed.steps) {
    return compileStepSql(parsed, select, from);
  }

  const activeSteps = parsed.steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => !step.disabled);

  if (activeSteps.length === 0) {
    return `SELECT ${select}\nFROM ${from}`;
  }

  if (activeSteps.length === 1) {
    return compileStepSql(activeSteps[0].step, select, from);
  }

  const cteBlocks: string[] = [];
  let prevSource = from;

  for (let i = 0; i < activeSteps.length - 1; i += 1) {
    const { step, index } = activeSteps[i];
    const cteName = step.name ?? `step_${index + 1}`;
    const body = compileStepSql(step, "*", prevSource, "  ");
    cteBlocks.push(`${cteName} AS (\n${body}\n)`);
    prevSource = cteName;
  }

  const finalStep = activeSteps[activeSteps.length - 1].step;
  const finalSql = compileStepSql(finalStep, select, prevSource);
  return `WITH ${cteBlocks.join(",\n")}\n${finalSql}`;
}

export function jsonToSql(input: unknown, options?: CompileOptions): string {
  const raw: unknown = typeof input === "string" ? JSON.parse(input) : input;
  return astToSql(raw as QueryAst, options);
}
