import { FIELDS, type FieldName, type FieldType, type Operator } from "./fields.ts";
import { SUB_TYPE_BY_VALUE, SUB_TYPE_SQL_EXPR, type SubjectSubTypeEntry } from "./platforms.ts";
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
  skipValidation?: boolean;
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

function compileFieldExpr(field: FieldName): string {
  if (field === "sub_type") {
    return `(${SUB_TYPE_SQL_EXPR})`;
  }
  return field;
}

function compileOrderByItem(item: OrderByItem): string {
  const dir = (item.direction ?? "asc").toUpperCase();
  const nulls = item.nulls ? ` NULLS ${item.nulls.toUpperCase()}` : "";
  return `${compileFieldExpr(item.field)} ${dir}${nulls}`;
}

function compileWindowExpr(expr: WindowExpr): string {
  const fn = expr.fn.toUpperCase();
  const arg = expr.field ? compileFieldExpr(expr.field) : expr.fn === "count" ? "*" : "";
  const overParts: string[] = [];

  if (expr.partitionBy && expr.partitionBy.length > 0) {
    overParts.push(`PARTITION BY ${expr.partitionBy.map(compileFieldExpr).join(", ")}`);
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
      if (type === "tag_list") {
        const safeTags = `COALESCE(${lhs}, [])`;
        if (op === "has") {
          return `len(list_filter(${safeTags}, lambda t: t.name = ${escapeString(String(value))})) > 0`;
        }
        if (op === "not_has") {
          return `len(list_filter(${safeTags}, lambda t: t.name = ${escapeString(String(value))})) = 0`;
        }
        const uniqueValues = [...new Set(value as string[])];
        if (uniqueValues.length === 1) {
          return `len(list_filter(${safeTags}, lambda t: t.name = ${escapeString(uniqueValues[0])})) > 0`;
        }
        const inList = uniqueValues.map(escapeString).join(", ");
        if (op === "has_any") {
          return `len(list_filter(${safeTags}, lambda t: t.name IN (${inList}))) > 0`;
        }
        return `len(list_distinct(list_transform(list_filter(${safeTags}, lambda t: t.name IN (${inList})), lambda t: t.name))) = ${uniqueValues.length}`;
      }
      const listExpr = `COALESCE(${lhs}, [])`;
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

function compileSubTypeMatch(entries: ReadonlyArray<SubjectSubTypeEntry>, nullSafe: boolean): string {
  const byType = new Map<number, number[]>();
  for (const entry of entries) {
    const list = byType.get(entry.subjectType) ?? [];
    if (!list.includes(entry.platform)) {
      list.push(entry.platform);
    }
    byType.set(entry.subjectType, list);
  }

  const groupClauses: string[] = [];
  for (const [subjectType, platforms] of byType) {
    const hasNull = platforms.includes(0);
    const nonNull = platforms.filter((p) => p !== 0);
    const platExpr = nullSafe ? "COALESCE(platform, 0)" : "platform";

    let platformCond: string;
    if (nullSafe) {
      platformCond =
        platforms.length === 1
          ? `${platExpr} = ${platforms[0]}`
          : `${platExpr} IN (${platforms.join(", ")})`;
    } else if (hasNull && nonNull.length === 0) {
      platformCond = "platform IS NULL";
    } else if (!hasNull && nonNull.length === 1) {
      platformCond = `platform = ${nonNull[0]}`;
    } else if (!hasNull) {
      platformCond = `platform IN (${nonNull.join(", ")})`;
    } else {
      const nonNullCond =
        nonNull.length === 1 ? `platform = ${nonNull[0]}` : `platform IN (${nonNull.join(", ")})`;
      platformCond = `(${nonNullCond} OR platform IS NULL)`;
    }

    groupClauses.push(`(type = ${subjectType} AND ${platformCond})`);
  }

  return groupClauses.length === 1 ? groupClauses[0] : `(${groupClauses.join(" OR ")})`;
}

function compileSubTypeCondition(op: Operator, value: ConditionValue | undefined): string {
  if (op === "is_null") {
    return "type NOT IN (1, 2, 4, 6)";
  }
  if (op === "is_not_null") {
    return "type IN (1, 2, 4, 6)";
  }
  if (op === "=" || op === "!=") {
    const entry = SUB_TYPE_BY_VALUE.get(String(value));
    if (entry) {
      if (op === "=") {
        return compileSubTypeMatch([entry], false);
      }
      return `(type IN (1, 2, 4, 6) AND NOT ${compileSubTypeMatch([entry], true)})`;
    }
  }
  if (op === "in" || op === "not_in") {
    const rawValues = value as string[];
    const entries = rawValues
      .map((v) => SUB_TYPE_BY_VALUE.get(v))
      .filter((e): e is SubjectSubTypeEntry => e !== undefined);
    if (entries.length === rawValues.length && entries.length > 0) {
      if (op === "in") {
        return compileSubTypeMatch(entries, false);
      }
      return `(type IN (1, 2, 4, 6) AND NOT ${compileSubTypeMatch(entries, true)})`;
    }
  }
  return compileOperator(compileFieldExpr("sub_type"), "string", op, value);
}

function compileWhereCondition(cond: WhereCondition): string {
  if (cond.field === "sub_type") {
    return compileSubTypeCondition(cond.op, cond.value);
  }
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
  const parsed = options.skipValidation ? ast : QueryAstSchema.parse(ast);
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
