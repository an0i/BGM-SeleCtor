import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import {
  FIELD_NAMES,
  FIELDS,
  OPERATORS_BY_TYPE,
  SCALAR_FIELD_NAMES,
  type FieldName,
  type FieldType,
} from "../src/query/fields.ts";
import { SUBJECT_SUB_TYPE_GROUPS, SUB_TYPE_SQL_EXPR } from "../src/query/platforms.ts";
import {
  AGG_WINDOW_FNS,
  LOGIC_VALUES,
  NULLS_ORDERS,
  RANK_WINDOW_FNS,
  SORT_DIRECTIONS,
  type QueryAst,
} from "../src/query/schema.ts";

const DEFAULT_PARQUET_PATH = path.join("src", "subject.parquet");
const DEFAULT_META_PATH = path.join("src", "subject.meta.json");
const DEFAULT_OUTPUT_PATH = path.join("src", "subject.prompt.md");
const DEFAULT_SAMPLE_SIZE = 5;
const TOP_TAG_LIMIT = 30;

export interface DbColumnSchema {
  column_name: string;
  column_type: string;
}

export interface DbValueCount {
  value: string;
  count: number;
}

export interface DbNumericColumnStats {
  kind: "number";
  column: string;
  nullCount: number;
  nullRate: number;
  min: number | null;
  p10: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  p90: number | null;
  p99: number | null;
  max: number | null;
  avg: number | null;
  isFloat?: boolean;
}

export interface DbDateColumnStats {
  kind: "date";
  column: string;
  nullCount: number;
  nullRate: number;
  min: string | null;
  p10: string | null;
  p25: string | null;
  p50: string | null;
  p75: string | null;
  p90: string | null;
  max: string | null;
}

export interface DbBooleanColumnStats {
  kind: "boolean";
  column: string;
  nullCount: number;
  nullRate: number;
  trueCount: number;
  falseCount: number;
}

export interface DbStringColumnStats {
  kind: "string";
  column: string;
  nullCount: number;
  nullRate: number;
  distinctCount: number;
  minLen: number | null;
  p50Len: number | null;
  maxLen: number | null;
}

export interface DbEnumColumnStats {
  kind: "enum";
  column: string;
  nullCount: number;
  nullRate: number;
  distinctCount: number;
  values: ReadonlyArray<DbValueCount>;
}

export interface DbListColumnStats {
  kind: "list";
  column: string;
  emptyCount: number;
  emptyRate: number;
  minLen: number;
  p50Len: number;
  p90Len: number;
  maxLen: number;
  distinctItemCount: number;
  topValues: ReadonlyArray<DbValueCount>;
}

export type DbColumnStats =
  | DbNumericColumnStats
  | DbDateColumnStats
  | DbBooleanColumnStats
  | DbStringColumnStats
  | DbEnumColumnStats
  | DbListColumnStats;

export interface DbPromptContext {
  tableName?: string;
  archiveCreatedAt?: string;
  rowCount: number;
  columns: ReadonlyArray<DbColumnSchema>;
  columnStats: ReadonlyArray<DbColumnStats>;
  sampleRows: ReadonlyArray<Record<string, unknown>>;
}

const SUBJECT_TYPE_LABELS: Readonly<Record<number, string>> = {
  1: "书籍",
  2: "动画",
  3: "音乐",
  4: "游戏",
  6: "三次元",
};

const FIELD_NOTES: Partial<Record<FieldName, string>> = {
  id: "Bangumi 条目 ID",
  type: "条目类型枚举：1=书籍, 2=动画, 3=音乐, 4=游戏, 6=三次元",
  sub_type: "虚拟派生字段，按 (type, platform) 映射为「条目类型 · 细分类型」，音乐(3) 为 NULL",
  name: "原名",
  name_cn: "中文名（缺失率较高，按标题搜索建议用 OR 同时匹配 name 与 name_cn）",
  platform: "平台编号（需结合 type 理解；NULL 表示其他）",
  nsfw: "是否 NSFW / R18（false=全年龄, true=NSFW）",
  tags: "用户标签数组 [{ name, count }]，筛选时直接传标签名字符串（精确匹配 name）",
  meta_tags: "Bangumi 公共标签字符串数组（精确匹配，约 1/3 条目为空数组）",
  score: "综合评分（0~10 浮点数，可为空）",
  score_total: "评分总人数（score_1 ~ score_10 之和）",
  rank: "站内排名（各 type 内独立排名，越小越靠前，无排名为 NULL）",
  date: "发售/放送日期（ISO YYYY-MM-DD，含少量早期/远期占位日期）",
  year: "年份（由 date 派生）",
  month: "月份 1~12（由 date 派生）",
  favorite_total: "收藏总人数（wish/done/doing/on_hold/dropped 之和）",
  series: "是否为系列条目（如漫画单行本系列）",
};

export const EXAMPLE_SINGLE_STEP_AST: QueryAst = {
  where: {
    logic: "and",
    items: [
      { field: "sub_type", op: "in", value: ["动画 · TV", "动画 · 剧场版"] },
      { field: "nsfw", op: "=", value: false },
      { field: "year", op: ">=", value: 2020 },
      { field: "score", op: ">=", value: 7.8 },
      { field: "score_total", op: ">=", value: 1000 },
      {
        logic: "or",
        items: [
          { field: "meta_tags", op: "has_any", value: ["原创", "科幻"] },
          { field: "tags", op: "has_any", value: ["悬疑", "奇幻"] },
        ],
      },
    ],
  },
  orderBy: [{ field: "rank", direction: "asc", nulls: "last" }],
  limit: 20,
};

export const EXAMPLE_MULTI_STEP_AST: QueryAst = {
  steps: [
    {
      name: "yearly_top",
      where: {
        logic: "and",
        items: [
          { field: "type", op: "=", value: 2 },
          { field: "nsfw", op: "=", value: false },
          { field: "year", op: "between", value: [2020, 2025] },
          { field: "rank", op: "is_not_null" },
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

function isKnownField(name: string): name is FieldName {
  return Object.prototype.hasOwnProperty.call(FIELDS, name);
}

function fmtPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function fmtNum(value: number | null, isFloat = false, plainInt = false): string {
  if (value === null || !Number.isFinite(value)) return "-";
  if (isFloat) {
    return Number(value.toFixed(2)).toString();
  }
  const rounded = Math.round(value);
  return plainInt ? String(rounded) : rounded.toLocaleString("en-US");
}

function formatStatsSummary(stats: DbColumnStats | undefined, totalRows: number): {
  nullCell: string;
  distCell: string;
} {
  if (!stats) {
    return { nullCell: "-", distCell: "-" };
  }

  switch (stats.kind) {
    case "number": {
      const isFloat = Boolean(stats.isFloat);
      const plainInt = stats.column === "year" || stats.column === "id";
      const parts = [
        `范围 ${fmtNum(stats.min, isFloat, plainInt)} ~ ${fmtNum(stats.max, isFloat, plainInt)}`,
        `P10 ${fmtNum(stats.p10, isFloat, plainInt)}`,
        `P25 ${fmtNum(stats.p25, isFloat, plainInt)}`,
        `P50 ${fmtNum(stats.p50, isFloat, plainInt)}`,
        `P75 ${fmtNum(stats.p75, isFloat, plainInt)}`,
        `P90 ${fmtNum(stats.p90, isFloat, plainInt)}`,
        `P99 ${fmtNum(stats.p99, isFloat, plainInt)}`,
      ];
      if (stats.avg !== null) {
        parts.push(`均值 ${fmtNum(stats.avg, true)}`);
      }
      return {
        nullCell: stats.nullCount === 0 ? "0%" : fmtPercent(stats.nullRate),
        distCell: parts.join("；"),
      };
    }
    case "date": {
      const parts = [
        `范围 ${stats.min ?? "-"} ~ ${stats.max ?? "-"}`,
        `P10 ${stats.p10 ?? "-"}`,
        `P25 ${stats.p25 ?? "-"}`,
        `P50 ${stats.p50 ?? "-"}`,
        `P75 ${stats.p75 ?? "-"}`,
        `P90 ${stats.p90 ?? "-"}`,
      ];
      return {
        nullCell: stats.nullCount === 0 ? "0%" : fmtPercent(stats.nullRate),
        distCell: parts.join("；"),
      };
    }
    case "boolean": {
      const denom = Math.max(1, totalRows);
      return {
        nullCell: stats.nullCount === 0 ? "0%" : fmtPercent(stats.nullRate),
        distCell: `false: ${stats.falseCount.toLocaleString("en-US")} (${fmtPercent(stats.falseCount / denom)})；true: ${stats.trueCount.toLocaleString("en-US")} (${fmtPercent(stats.trueCount / denom)})`,
      };
    }
    case "string": {
      return {
        nullCell: stats.nullCount === 0 ? "0%" : fmtPercent(stats.nullRate),
        distCell: `唯一值 ${stats.distinctCount.toLocaleString("en-US")}；字符长度 ${fmtNum(stats.minLen)} ~ ${fmtNum(stats.maxLen)}（P50 ${fmtNum(stats.p50Len)}）`,
      };
    }
    case "enum": {
      const top = stats.values
        .slice(0, 8)
        .map((v) => `${v.value}: ${v.count.toLocaleString("en-US")}`)
        .join("，");
      const suffix = stats.values.length > 8 ? ` 等共 ${stats.distinctCount} 种` : "";
      return {
        nullCell: stats.nullCount === 0 ? "0%" : fmtPercent(stats.nullRate),
        distCell: `${top}${suffix}`,
      };
    }
    case "list": {
      return {
        nullCell: `空数组 ${fmtPercent(stats.emptyRate)}`,
        distCell: `元素数 ${stats.minLen} ~ ${stats.maxLen}（P50 ${fmtNum(stats.p50Len)}，P90 ${fmtNum(stats.p90Len)}）；去重标签 ${stats.distinctItemCount.toLocaleString("en-US")} 个`,
      };
    }
  }
}

function formatDatabaseOverview(
  context: DbPromptContext,
  statsMap: ReadonlyMap<string, DbColumnStats>,
): string {
  const tableName = context.tableName ?? "subject";
  const lines: string[] = [
    `- 表名：\`${tableName}\`（DuckDB）`,
    `- 总条目数：${context.rowCount.toLocaleString("en-US")}`,
  ];

  if (context.archiveCreatedAt) {
    lines.push(`- 数据快照时间：${context.archiveCreatedAt.slice(0, 10)}`);
  }

  const dateStats = statsMap.get("date");
  if (dateStats && dateStats.kind === "date" && (dateStats.min || dateStats.max)) {
    lines.push(
      `- 日期范围：${dateStats.min ?? "?"} ~ ${dateStats.max ?? "?"}（中位数 ${dateStats.p50 ?? "?"}，缺失 ${fmtPercent(dateStats.nullRate)}）`,
    );
  }

  const typeStats = statsMap.get("type");
  if (typeStats && typeStats.kind === "enum" && typeStats.values.length > 0) {
    const denom = Math.max(1, context.rowCount);
    const breakdown = typeStats.values
      .map(
        (item) =>
          `${item.value}: ${item.count.toLocaleString("en-US")} (${fmtPercent(item.count / denom)})`,
      )
      .join(" | ");
    lines.push(`- 条目类型分布：${breakdown}`);
  }

  return lines.join("\n");
}

function formatSchemaTable(
  columns: ReadonlyArray<DbColumnSchema>,
  statsMap: ReadonlyMap<string, DbColumnStats>,
  totalRows: number,
): string {
  const physicalNames = new Set(columns.map((col) => col.column_name));
  const rows: string[] = [
    "| 字段名 | 数据库类型 | 查询类型 | 中文名 | 空值/空数组率 | 范围与数据分布 | 说明 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const col of columns) {
    const fieldName = col.column_name;
    const { nullCell, distCell } = formatStatsSummary(statsMap.get(fieldName), totalRows);
    if (isKnownField(fieldName)) {
      const def = FIELDS[fieldName];
      const note = FIELD_NOTES[fieldName] ?? "";
      rows.push(
        `| \`${fieldName}\` | \`${col.column_type}\` | \`${def.type}\` | ${def.label} | ${nullCell} | ${distCell} | ${note} |`,
      );
    } else {
      rows.push(
        `| \`${fieldName}\` | \`${col.column_type}\` | - | - | ${nullCell} | ${distCell} | 非可查询字段 |`,
      );
    }
  }

  for (const fieldName of FIELD_NAMES) {
    if (!physicalNames.has(fieldName)) {
      const def = FIELDS[fieldName];
      const note = FIELD_NOTES[fieldName] ?? "虚拟字段";
      const { nullCell, distCell } = formatStatsSummary(statsMap.get(fieldName), totalRows);
      rows.push(
        `| \`${fieldName}\` | *(虚拟字段)* | \`${def.type}\` | ${def.label} | ${nullCell} | ${distCell} | ${note} |`,
      );
    }
  }

  return rows.join("\n");
}

function formatSubTypeValues(statsMap: ReadonlyMap<string, DbColumnStats>): string {
  const subTypeStats = statsMap.get("sub_type");
  const countMap = new Map<string, number>();
  if (subTypeStats && subTypeStats.kind === "enum") {
    for (const item of subTypeStats.values) {
      countMap.set(item.value, item.count);
    }
  }

  return SUBJECT_SUB_TYPE_GROUPS.map((group) => {
    const items = group.options.map((opt) => {
      const cnt = countMap.get(opt.value);
      return cnt !== undefined
        ? `\`"${opt.value}"\`(${cnt.toLocaleString("en-US")})`
        : `\`"${opt.value}"\``;
    });
    return `- **${group.label}**：${items.join("、")}`;
  }).join("\n");
}

function formatTopTagsSection(statsMap: ReadonlyMap<string, DbColumnStats>): string {
  const lines: string[] = [];
  const metaStats = statsMap.get("meta_tags");
  if (metaStats && metaStats.kind === "list" && metaStats.topValues.length > 0) {
    lines.push(
      `- **高频 \`meta_tags\`（公共标签 Top ${metaStats.topValues.length}）**：${metaStats.topValues
        .map((item) => `\`"${item.value}"\`(${item.count.toLocaleString("en-US")})`)
        .join("、")}`,
    );
  }
  const tagStats = statsMap.get("tags");
  if (tagStats && tagStats.kind === "list" && tagStats.topValues.length > 0) {
    lines.push(
      `- **高频 \`tags\`（用户标签 Top ${tagStats.topValues.length}）**：${tagStats.topValues
        .map((item) => `\`"${item.value}"\`(${item.count.toLocaleString("en-US")})`)
        .join("、")}`,
    );
  }
  return lines.join("\n");
}

function formatOperatorsTable(): string {
  const fieldTypes = Object.keys(OPERATORS_BY_TYPE) as FieldType[];
  const rows: string[] = ["| 查询类型 | 允许的操作符 (`op`) |", "| --- | --- |"];
  for (const fieldType of fieldTypes) {
    const ops = OPERATORS_BY_TYPE[fieldType].map((op) => `\`"${op}"\``).join(", ");
    rows.push(`| \`${fieldType}\` | ${ops} |`);
  }
  return rows.join("\n");
}

export function buildLlmQueryPrompt(context: DbPromptContext): string {
  const statsMap = new Map<string, DbColumnStats>(
    context.columnStats.map((stat) => [stat.column, stat]),
  );
  const nonScalarFields = FIELD_NAMES.filter(
    (name) => FIELDS[name].type === "string_list" || FIELDS[name].type === "tag_list",
  );

  const schemaDefinition = `type Logic = ${LOGIC_VALUES.map((v) => `"${v}"`).join(" | ")};
type SortDirection = ${SORT_DIRECTIONS.map((v) => `"${v}"`).join(" | ")};
type NullsOrder = ${NULLS_ORDERS.map((v) => `"${v}"`).join(" | ")};
type RankWindowFn = ${RANK_WINDOW_FNS.map((v) => `"${v}"`).join(" | ")};
type AggWindowFn = ${AGG_WINDOW_FNS.map((v) => `"${v}"`).join(" | ")};
type WindowFn = RankWindowFn | AggWindowFn;

interface OrderByItem {
  field: ScalarFieldName;       // 仅支持标量字段（不能是 ${nonScalarFields.join(" / ")}）
  direction?: SortDirection;    // 默认 "asc"
  nulls?: NullsOrder;           // 可空字段建议 "last"
  disabled?: boolean;
}

interface WindowExpr {
  fn: WindowFn;
  field?: ScalarFieldName;      // 见下方窗口函数规则
  partitionBy?: ScalarFieldName[];
  orderBy?: OrderByItem[];
}

interface WhereCondition {
  field: FieldName;
  op: Operator;                 // 必须属于该字段查询类型允许的操作符
  value?: number | string | boolean | Array<number | string | boolean>;
  disabled?: boolean;
}

interface QualifyCondition {
  window: WindowExpr;
  op: Operator;                 // 按窗口函数结果类型校验
  value?: number | string | boolean | Array<number | string | boolean>;
  disabled?: boolean;
}

interface ConditionGroup<T> {
  logic: Logic;                 // "and" | "or"
  not?: boolean;                // 为 true 时对整个条件组取反 NOT (...)
  disabled?: boolean;
  items: Array<T | ConditionGroup<T>>; // 可任意层级嵌套
}

interface QueryStep {
  name?: string;                // 非最后一步的 CTE 名称：/^[a-zA-Z_][a-zA-Z0-9_]*$/，不能为 "subject"
  disabled?: boolean;
  where?: ConditionGroup<WhereCondition>;
  qualify?: ConditionGroup<QualifyCondition>;
  orderBy?: OrderByItem[];
  limit?: number;               // 非负整数
  offset?: number;              // 非负整数
}

// 顶层二选一：单步查询（直接使用 where/qualify/orderBy/limit/offset）
// 或多步 CTE 流水线（仅使用 steps，至少 1 步，后一步以上一步结果为输入）
interface QueryAst {
  where?: ConditionGroup<WhereCondition>;
  qualify?: ConditionGroup<QualifyCondition>;
  orderBy?: OrderByItem[];
  limit?: number;
  offset?: number;
  steps?: QueryStep[];
}`;

  const topTagsSection = formatTopTagsSection(statsMap);
  const sampleJson = JSON.stringify(context.sampleRows, null, 2);

  const sections: string[] = [
    "# 任务说明",
    "",
    "你是一个 Bangumi 条目筛选查询生成器。请根据用户提供的自然语言筛选需求，结合下方当前数据库信息、各列数据分布与范围、查询 JSON Schema 与随机抽样条目，生成一个严格合法的 `QueryAst` JSON 对象，使用户可以直接粘贴到工具的「查询预览 -> JSON」中并点击「应用 JSON」执行。",
    "",
    "## 1. 当前数据库信息与各列分布",
    "",
    formatDatabaseOverview(context, statsMap),
    "",
    "### 表结构、取值范围与数据分布",
    "",
    formatSchemaTable(context.columns, statsMap, context.rowCount),
    "",
    `> 标量字段（可用于 \`orderBy\`、\`window.field\`、\`window.partitionBy\`、\`window.orderBy\`）：共 ${SCALAR_FIELD_NAMES.length} 个（即全部可查询字段中排除 ${nonScalarFields.map((f) => `\`${f}\``).join("、")}）。设定「高分 / 热门 / 冷门 / 近年」等模糊阈值时，请参考上表分位数（P10~P99）给出合理区间。`,
    "",
    "### `sub_type`（细分类型）全部合法值与数量分布",
    "",
    "筛选 TV 动画、剧场版、漫画、轻小说等细分分类时，优先使用 `sub_type`（音乐 `type = 3` 无细分类型，为 `NULL`）：",
    "",
    formatSubTypeValues(statsMap),
  ];

  if (topTagsSection) {
    sections.push(
      "",
      "### 常见标签分布参考（精确匹配用）",
      "",
      "注意 `meta_tags`（官方公共标签，如 `\"漫画改\"`、`\"小说改\"`）与 `tags`（用户标签，如 `\"漫改\"`、`\"轻小说\"`）的命名习惯差异：",
      "",
      topTagsSection,
    );
  }

  sections.push(
    "",
    "## 2. 查询 JSON Schema",
    "",
    "```ts",
    schemaDefinition,
    "```",
    "",
    "### 各查询类型允许的操作符",
    "",
    formatOperatorsTable(),
    "",
    "### 严格校验规则（必须遵守，否则无法解析）",
    "",
    "1. **顶层互斥**：不能同时在顶层出现 `steps` 与 `where`/`qualify`/`orderBy`/`limit`/`offset`。单步查询用顶层字段；需要分阶段筛选/窗口后再过滤时使用 `steps`（至少 1 步）。",
    "2. **CTE 命名**：`steps` 中非最后一步若填写 `name`，必须匹配 `/^[a-zA-Z_][a-zA-Z0-9_]*$/`，不能是 `\"subject\"`（不区分大小写），且各非最后一步不能重名。",
    "3. **空操作数操作符**：`is_null`、`is_not_null`、`is_empty`、`is_not_empty` **必须省略 `value` 属性**（不要写 `\"value\": null` 或 `\"value\": \"\"`）。",
    "4. **`between` 值格式**：`value` 必须是长度为 2 的数组 `[start, end]`，两个元素都符合该字段标量类型（如 `[2020, 2025]` 或 `[\"2023-01-01\", \"2023-12-31\"]`）。",
    "5. **数组操作符**：`in`、`not_in`、`has_any`、`has_all` 的 `value` 必须是**非空数组**，元素符合该字段标量类型。",
    "6. **单值操作符**：`=`、`!=`、`>`、`>=`、`<`、`<=`、`contains`、`not_contains`、`starts_with`、`ends_with`、`has`、`not_has` 的 `value` 必须是单个标量值（不能是数组）。",
    "7. **值类型严格匹配**：`number` 必须用 JSON 数字（不要加引号）；`boolean` 必须用 `true`/`false`；`date` 必须是合法的 ISO 日期字符串 `\"YYYY-MM-DD\"`；`limit` 和 `offset` 必须是非负整数。",
    "8. **字符串与标签匹配语义**：`name`/`name_cn` 的 `contains`/`not_contains`/`starts_with`/`ends_with` 使用不区分大小写的模糊匹配（`ILIKE`）；`tags`/`meta_tags` 的 `has`/`not_has`/`has_any`/`has_all` 为**标签名精确匹配**。",
    "9. **窗口函数（`qualify`）规则**：",
    `   - 排名函数（${RANK_WINDOW_FNS.map((fn) => `\`${fn}\``).join("、")}）：**禁止**传 \`field\`，结果类型为 \`number\`。`,
    "   - `count`：`field` 可选（省略即 `COUNT(*)`），结果类型为 `number`。",
    "   - `sum`、`avg`：**必须**传 `number` 类型的 `field`，结果类型为 `number`。",
    "   - `min`、`max`：**必须**传标量 `field`，结果类型与该 `field` 类型一致。",
    "10. **排序与空值**：`rank` 越小越好（升序）、`score` 越高越好（降序）；按 `rank`、`score`、`date`、`year` 等可空字段排序时建议显式加上 `\"nulls\": \"last\"`。",
    "11. **清洁输出**：不要生成空条件组或未要求的 `disabled: true`。",
    "",
    "## 3. 查询 JSON 示例",
    "",
    "### 示例 A：单步多条件筛选",
    "",
    "```json",
    JSON.stringify(EXAMPLE_SINGLE_STEP_AST, null, 2),
    "```",
    "",
    "### 示例 B：多步 CTE + 窗口函数（每年排名前 3 且评分 ≥ 7.8 的非 NSFW 动画）",
    "",
    "```json",
    JSON.stringify(EXAMPLE_MULTI_STEP_AST, null, 2),
    "```",
    "",
    `## 4. 当前数据库随机抽样条目（${context.sampleRows.length} 条）`,
    "",
    "以下条目从当前 `subject` 表随机抽样，用于参考真实字段值格式、标签风格（`tags` 与 `meta_tags`）、评分/收藏量级与空值情况：",
    "",
    "```json",
    sampleJson,
    "```",
    "",
    "## 5. 输出要求",
    "",
    "- 仅输出一个可直接解析的合法 JSON 对象，并用 ```` ```json ```` 代码块包裹（禁止注释和尾随逗号）。",
    "- 输出前逐项自检：字段名是否存在、操作符是否允许、值类型与数组长度是否合法、窗口函数 `field` 是否合规、是否混用了 `steps` 与顶层查询字段。",
    "- 若用户需求包含当前 Schema 无法直接表达的运算（例如两列相除计算比例、自定义聚合输出列等），请先简短说明限制，再给出最接近的合法查询 JSON。",
    "",
    "## 6. 用户需求",
    "",
    "请根据以下自然语言描述生成对应的查询 JSON：",
    "",
    "（在此输入你的筛选需求）",
    "",
  );

  return sections.join("\n");
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function normalizeSampleRow(row: Record<string, unknown>): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...row };
  if (Array.isArray(normalized.tags)) {
    normalized.tags = normalized.tags.map((item) => {
      if (item && typeof item === "object") {
        const tag = item as Record<string, unknown>;
        return {
          name: asString(tag.name) ?? "",
          count: asNumber(tag.count) ?? 0,
        };
      }
      return item;
    });
  }
  return normalized;
}

async function queryNumericStats(
  conn: DuckDBConnection,
  column: string,
  totalRows: number,
  isFloat: boolean,
): Promise<DbColumnStats> {
  const ident = quoteIdent(column);
  const res = await conn.runAndReadAll(`
    SELECT
      SUM(CASE WHEN ${ident} IS NULL THEN 1 ELSE 0 END)::INTEGER AS null_count,
      MIN(${ident})::DOUBLE AS min_val,
      QUANTILE_DISC(${ident}, 0.1)::DOUBLE AS p10,
      QUANTILE_DISC(${ident}, 0.25)::DOUBLE AS p25,
      QUANTILE_DISC(${ident}, 0.5)::DOUBLE AS p50,
      QUANTILE_DISC(${ident}, 0.75)::DOUBLE AS p75,
      QUANTILE_DISC(${ident}, 0.9)::DOUBLE AS p90,
      QUANTILE_DISC(${ident}, 0.99)::DOUBLE AS p99,
      MAX(${ident})::DOUBLE AS max_val,
      AVG(${ident})::DOUBLE AS avg_val
    FROM subject
  `);
  const row = res.getRowObjectsJson()[0];
  const nullCount = asNumber(row?.null_count) ?? 0;
  return {
    kind: "number",
    column,
    nullCount,
    nullRate: totalRows > 0 ? nullCount / totalRows : 0,
    min: asNumber(row?.min_val),
    p10: asNumber(row?.p10),
    p25: asNumber(row?.p25),
    p50: asNumber(row?.p50),
    p75: asNumber(row?.p75),
    p90: asNumber(row?.p90),
    p99: asNumber(row?.p99),
    max: asNumber(row?.max_val),
    avg: asNumber(row?.avg_val),
    isFloat,
  };
}

async function queryDateStats(
  conn: DuckDBConnection,
  column: string,
  totalRows: number,
): Promise<DbColumnStats> {
  const ident = quoteIdent(column);
  const res = await conn.runAndReadAll(`
    SELECT
      SUM(CASE WHEN ${ident} IS NULL THEN 1 ELSE 0 END)::INTEGER AS null_count,
      MIN(${ident})::VARCHAR AS min_val,
      QUANTILE_DISC(${ident}, 0.1)::VARCHAR AS p10,
      QUANTILE_DISC(${ident}, 0.25)::VARCHAR AS p25,
      QUANTILE_DISC(${ident}, 0.5)::VARCHAR AS p50,
      QUANTILE_DISC(${ident}, 0.75)::VARCHAR AS p75,
      QUANTILE_DISC(${ident}, 0.9)::VARCHAR AS p90,
      MAX(${ident})::VARCHAR AS max_val
    FROM subject
  `);
  const row = res.getRowObjectsJson()[0];
  const nullCount = asNumber(row?.null_count) ?? 0;
  return {
    kind: "date",
    column,
    nullCount,
    nullRate: totalRows > 0 ? nullCount / totalRows : 0,
    min: asString(row?.min_val),
    p10: asString(row?.p10),
    p25: asString(row?.p25),
    p50: asString(row?.p50),
    p75: asString(row?.p75),
    p90: asString(row?.p90),
    max: asString(row?.max_val),
  };
}

async function queryBooleanStats(
  conn: DuckDBConnection,
  column: string,
  totalRows: number,
): Promise<DbColumnStats> {
  const ident = quoteIdent(column);
  const res = await conn.runAndReadAll(`
    SELECT
      SUM(CASE WHEN ${ident} IS NULL THEN 1 ELSE 0 END)::INTEGER AS null_count,
      SUM(CASE WHEN ${ident} = TRUE THEN 1 ELSE 0 END)::INTEGER AS true_count,
      SUM(CASE WHEN ${ident} = FALSE THEN 1 ELSE 0 END)::INTEGER AS false_count
    FROM subject
  `);
  const row = res.getRowObjectsJson()[0];
  const nullCount = asNumber(row?.null_count) ?? 0;
  return {
    kind: "boolean",
    column,
    nullCount,
    nullRate: totalRows > 0 ? nullCount / totalRows : 0,
    trueCount: asNumber(row?.true_count) ?? 0,
    falseCount: asNumber(row?.false_count) ?? 0,
  };
}

async function queryStringStats(
  conn: DuckDBConnection,
  column: string,
  totalRows: number,
): Promise<DbColumnStats> {
  const ident = quoteIdent(column);
  const res = await conn.runAndReadAll(`
    SELECT
      SUM(CASE WHEN ${ident} IS NULL THEN 1 ELSE 0 END)::INTEGER AS null_count,
      COUNT(DISTINCT ${ident})::INTEGER AS distinct_count,
      MIN(length(${ident}))::INTEGER AS min_len,
      QUANTILE_DISC(length(${ident}), 0.5)::INTEGER AS p50_len,
      MAX(length(${ident}))::INTEGER AS max_len
    FROM subject
  `);
  const row = res.getRowObjectsJson()[0];
  const nullCount = asNumber(row?.null_count) ?? 0;
  return {
    kind: "string",
    column,
    nullCount,
    nullRate: totalRows > 0 ? nullCount / totalRows : 0,
    distinctCount: asNumber(row?.distinct_count) ?? 0,
    minLen: asNumber(row?.min_len),
    p50Len: asNumber(row?.p50_len),
    maxLen: asNumber(row?.max_len),
  };
}

async function queryEnumStats(
  conn: DuckDBConnection,
  column: string,
  sqlExpr: string,
  totalRows: number,
  formatLabel?: (raw: string) => string,
): Promise<DbColumnStats> {
  const res = await conn.runAndReadAll(`
    SELECT
      (${sqlExpr})::VARCHAR AS val,
      COUNT(*)::INTEGER AS cnt
    FROM subject
    GROUP BY 1
    ORDER BY cnt DESC, val ASC
  `);

  let nullCount = 0;
  const values: DbValueCount[] = [];
  for (const row of res.getRowObjectsJson()) {
    const raw = asString(row.val);
    const count = asNumber(row.cnt) ?? 0;
    if (raw === null) {
      nullCount += count;
    } else {
      values.push({
        value: formatLabel ? formatLabel(raw) : raw,
        count,
      });
    }
  }

  return {
    kind: "enum",
    column,
    nullCount,
    nullRate: totalRows > 0 ? nullCount / totalRows : 0,
    distinctCount: values.length,
    values,
  };
}

async function queryListStats(
  conn: DuckDBConnection,
  column: "tags" | "meta_tags",
  totalRows: number,
): Promise<DbColumnStats> {
  const ident = quoteIdent(column);
  const lenRes = await conn.runAndReadAll(`
    SELECT
      SUM(CASE WHEN len(COALESCE(${ident}, [])) = 0 THEN 1 ELSE 0 END)::INTEGER AS empty_count,
      MIN(len(COALESCE(${ident}, [])))::INTEGER AS min_len,
      QUANTILE_DISC(len(COALESCE(${ident}, [])), 0.5)::INTEGER AS p50_len,
      QUANTILE_DISC(len(COALESCE(${ident}, [])), 0.9)::INTEGER AS p90_len,
      MAX(len(COALESCE(${ident}, [])))::INTEGER AS max_len
    FROM subject
  `);
  const lenRow = lenRes.getRowObjectsJson()[0];
  const emptyCount = asNumber(lenRow?.empty_count) ?? 0;

  const itemExpr = column === "tags" ? "item.name" : "item";
  const distinctRes = await conn.runAndReadAll(`
    SELECT COUNT(DISTINCT ${itemExpr})::INTEGER AS distinct_cnt
    FROM (SELECT unnest(${ident}) AS item FROM subject)
  `);
  const distinctItemCount = asNumber(distinctRes.getRowObjectsJson()[0]?.distinct_cnt) ?? 0;

  const topRes = await conn.runAndReadAll(`
    SELECT
      ${itemExpr}::VARCHAR AS val,
      COUNT(*)::INTEGER AS cnt
    FROM (SELECT unnest(${ident}) AS item FROM subject)
    GROUP BY 1
    ORDER BY cnt DESC, val ASC
    LIMIT ${TOP_TAG_LIMIT}
  `);
  const topValues: DbValueCount[] = topRes.getRowObjectsJson().map((row) => ({
    value: asString(row.val) ?? "",
    count: asNumber(row.cnt) ?? 0,
  }));

  return {
    kind: "list",
    column,
    emptyCount,
    emptyRate: totalRows > 0 ? emptyCount / totalRows : 0,
    minLen: asNumber(lenRow?.min_len) ?? 0,
    p50Len: asNumber(lenRow?.p50_len) ?? 0,
    p90Len: asNumber(lenRow?.p90_len) ?? 0,
    maxLen: asNumber(lenRow?.max_len) ?? 0,
    distinctItemCount,
    topValues,
  };
}

export async function collectPromptContext(
  conn: DuckDBConnection,
  options: { archiveCreatedAt?: string; sampleSize?: number } = {},
): Promise<DbPromptContext> {
  const sampleSize = Math.max(1, Math.floor(options.sampleSize ?? DEFAULT_SAMPLE_SIZE));

  const countRes = await conn.runAndReadAll("SELECT COUNT(*)::INTEGER AS total FROM subject");
  const rowCount = asNumber(countRes.getRowObjectsJson()[0]?.total) ?? 0;

  const descRes = await conn.runAndReadAll("DESCRIBE subject");
  const columns: DbColumnSchema[] = descRes.getRowObjectsJson().map((row) => ({
    column_name: asString(row.column_name) ?? "",
    column_type: asString(row.column_type) ?? "",
  }));

  const columnStats: DbColumnStats[] = [];
  for (const col of columns) {
    const name = col.column_name;
    const typeUpper = col.column_type.toUpperCase();

    if (name === "type") {
      columnStats.push(
        await queryEnumStats(conn, name, quoteIdent(name), rowCount, (raw) => {
          const code = Number(raw);
          const label = SUBJECT_TYPE_LABELS[code];
          return label ? `${raw}(${label})` : raw;
        }),
      );
    } else if (name === "platform") {
      columnStats.push(await queryEnumStats(conn, name, quoteIdent(name), rowCount));
    } else if (name === "tags" || name === "meta_tags") {
      columnStats.push(await queryListStats(conn, name, rowCount));
    } else if (typeUpper === "BOOLEAN") {
      columnStats.push(await queryBooleanStats(conn, name, rowCount));
    } else if (typeUpper === "DATE" || typeUpper.startsWith("TIMESTAMP")) {
      columnStats.push(await queryDateStats(conn, name, rowCount));
    } else if (typeUpper === "VARCHAR") {
      columnStats.push(await queryStringStats(conn, name, rowCount));
    } else {
      const isFloat =
        typeUpper === "DOUBLE" || typeUpper === "FLOAT" || typeUpper.startsWith("DECIMAL");
      columnStats.push(await queryNumericStats(conn, name, rowCount, isFloat));
    }
  }

  // Virtual derived field: sub_type
  columnStats.push(await queryEnumStats(conn, "sub_type", SUB_TYPE_SQL_EXPR, rowCount));

  const sampleRes = await conn.runAndReadAll(
    `SELECT * FROM subject ORDER BY random() LIMIT ${sampleSize}`,
  );
  const sampleRows = sampleRes.getRowObjectsJson().map(normalizeSampleRow);

  return {
    tableName: "subject",
    archiveCreatedAt: options.archiveCreatedAt,
    rowCount,
    columns,
    columnStats,
    sampleRows,
  };
}

export async function buildSubjectPromptFile(options?: {
  parquetPath?: string;
  metaPath?: string;
  outputPath?: string;
  sampleSize?: number;
}): Promise<{ outputPath: string; length: number; rowCount: number }> {
  const parquetPath = options?.parquetPath ?? DEFAULT_PARQUET_PATH;
  const metaPath = options?.metaPath ?? DEFAULT_META_PATH;
  const outputPath = options?.outputPath ?? DEFAULT_OUTPUT_PATH;

  let archiveCreatedAt: string | undefined;
  try {
    const rawMeta = JSON.parse(await fs.readFile(metaPath, "utf8")) as {
      archiveCreatedAt?: unknown;
    };
    if (typeof rawMeta.archiveCreatedAt === "string") {
      archiveCreatedAt = rawMeta.archiveCreatedAt;
    }
  } catch {
    // Optional metadata file
  }

  const instance = await DuckDBInstance.create(":memory:");
  const conn = await instance.connect();
  try {
    const escapedPath = parquetPath.replaceAll("'", "''");
    await conn.run(`CREATE TABLE subject AS SELECT * FROM read_parquet('${escapedPath}')`);
    const context = await collectPromptContext(conn, {
      archiveCreatedAt,
      sampleSize: options?.sampleSize,
    });
    const prompt = buildLlmQueryPrompt(context);
    await fs.writeFile(outputPath, prompt, "utf8");
    return { outputPath, length: prompt.length, rowCount: context.rowCount };
  } finally {
    conn.closeSync();
    instance.closeSync();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const result = await buildSubjectPromptFile();
  console.log(
    `Generated ${result.outputPath} (${result.length.toLocaleString("en-US")} chars, ${result.rowCount.toLocaleString("en-US")} rows)`,
  );
}
