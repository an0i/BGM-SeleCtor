import type * as duckdb from "@duckdb/duckdb-wasm";
import { astToSql, type QueryAst, type QueryStep } from "./query/index.ts";

export interface SubjectTag {
  name: string;
  count: number;
}

export interface SubjectRow {
  id: number;
  type: number;
  name: string | null;
  name_cn: string | null;
  platform: number | null;
  nsfw: boolean;
  tags: SubjectTag[];
  meta_tags: string[];
  score: number | null;
  score_1: number;
  score_2: number;
  score_3: number;
  score_4: number;
  score_5: number;
  score_6: number;
  score_7: number;
  score_8: number;
  score_9: number;
  score_10: number;
  score_total: number;
  rank: number | null;
  date: string | null;
  year: number | null;
  month: number | null;
  favorite_wish: number;
  favorite_done: number;
  favorite_doing: number;
  favorite_on_hold: number;
  favorite_dropped: number;
  favorite_total: number;
  series: boolean;
}

export interface SubjectStatsRow {
  total: number;
  min_rank: number | null;
  avg_rank: number | null;
  med_rank: number | null;
  max_rank: number | null;
  min_score: number | null;
  avg_score: number | null;
  med_score: number | null;
  max_score: number | null;
  min_score_total: number | null;
  avg_score_total: number | null;
  med_score_total: number | null;
  max_score_total: number | null;
  min_favorite_total: number | null;
  avg_favorite_total: number | null;
  med_favorite_total: number | null;
  max_favorite_total: number | null;
}

export interface QueryResult<T> {
  sql: string;
  rows: T[];
  elapsedMs: number;
}

const PARQUET_FILE_NAME = "subject.parquet";

let connPromise: Promise<duckdb.AsyncDuckDBConnection> | null = null;

async function createConnection(): Promise<duckdb.AsyncDuckDBConnection> {
  const { initDuckDbAndParquet } = await import("./dbRuntime.ts");
  const { db, parquetBytes } = await initDuckDbAndParquet();

  await db.registerFileBuffer(PARQUET_FILE_NAME, parquetBytes);
  const conn = await db.connect();

  try {
    await conn.query(`CREATE TABLE subject AS SELECT * FROM read_parquet('${PARQUET_FILE_NAME}')`);
  } finally {
    await db.dropFile(PARQUET_FILE_NAME);
  }

  return conn;
}

export function getDbConnection(): Promise<duckdb.AsyncDuckDBConnection> {
  connPromise ??= createConnection().catch((err: unknown) => {
    connPromise = null;
    throw err;
  });
  return connPromise;
}

function normalizeValue(value: unknown, key?: string): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return key === "date" ? new Date(value).toISOString().slice(0, 10) : value;
  }
  if (typeof value === "bigint") {
    return Number(value);
  }
  if (value instanceof Date) {
    return key === "date" ? value.toISOString().slice(0, 10) : value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeValue(item));
  }
  if (typeof value === "object") {
    const record = value as { toArray?: () => unknown[]; toJSON?: () => unknown };
    if (typeof record.toJSON === "function") {
      const json = record.toJSON();
      if (json !== value) {
        return normalizeValue(json, key);
      }
    }
    if (typeof record.toArray === "function") {
      return Array.from(record.toArray(), (item) => normalizeValue(item));
    }
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      result[k] = normalizeValue(v, k);
    }
    return result;
  }
  return value;
}

function tableToRows<T>(table: {
  toArray: () => Array<{ toJSON: () => Record<string, unknown> }>;
}): T[] {
  return table.toArray().map((row) => normalizeValue(row.toJSON()) as T);
}

export async function runSql<T = Record<string, unknown>>(sql: string): Promise<QueryResult<T>> {
  const conn = await getDbConnection();
  const start = performance.now();
  const table = await conn.query(sql);
  const rows = tableToRows<T>(table);
  return {
    sql,
    rows,
    elapsedMs: performance.now() - start,
  };
}

export function querySubjects(ast: QueryAst): Promise<QueryResult<SubjectRow>> {
  return runSql<SubjectRow>(astToSql(ast));
}

function stripRedundantFinalOrderBy(step: QueryStep): QueryStep {
  if (step.limit !== undefined || step.offset !== undefined || !step.orderBy) {
    return step;
  }
  const { orderBy: _, ...rest } = step;
  return rest;
}

export function buildStatsSql(ast: QueryAst, skipValidation = false): string {
  let statsAst: QueryAst;
  if (ast.steps && ast.steps.length > 0) {
    const activeSteps = ast.steps.filter((step) => !step.disabled);
    statsAst =
      activeSteps.length === 0
        ? {}
        : {
            steps: activeSteps.map((step, idx) =>
              idx === activeSteps.length - 1 ? stripRedundantFinalOrderBy(step) : step,
            ),
          };
  } else {
    statsAst = stripRedundantFinalOrderBy(ast);
  }

  const innerSql = astToSql(statsAst, {
    select: "rank, score, score_total, favorite_total",
    skipValidation,
  });
  return `SELECT
  COUNT(*)::INTEGER AS total,
  MIN(rank) AS min_rank,
  AVG(rank) AS avg_rank,
  MEDIAN(rank) AS med_rank,
  MAX(rank) AS max_rank,
  MIN(score) AS min_score,
  AVG(score) AS avg_score,
  MEDIAN(score) AS med_score,
  MAX(score) AS max_score,
  MIN(score_total) AS min_score_total,
  AVG(score_total) AS avg_score_total,
  MEDIAN(score_total) AS med_score_total,
  MAX(score_total) AS max_score_total,
  MIN(favorite_total) AS min_favorite_total,
  AVG(favorite_total) AS avg_favorite_total,
  MEDIAN(favorite_total) AS med_favorite_total,
  MAX(favorite_total) AS max_favorite_total
FROM (
${innerSql}
)`;
}

export async function countSubjects(
  ast: Pick<QueryAst, "where" | "qualify" | "steps">,
): Promise<number> {
  let countAst: QueryAst;
  if (ast.steps && ast.steps.length > 0) {
    const activeSteps = ast.steps.filter((step) => !step.disabled);
    countAst =
      activeSteps.length === 0
        ? {}
        : {
            steps: activeSteps.map((step, idx) =>
              idx === activeSteps.length - 1 ? { where: step.where, qualify: step.qualify } : step,
            ),
          };
  } else {
    countAst = { where: ast.where, qualify: ast.qualify };
  }
  const innerSql = astToSql(countAst, { select: "1" });
  const { rows } = await runSql<{ total: number }>(
    `SELECT count(*)::INTEGER AS total FROM (${innerSql})`,
  );
  return rows[0]?.total ?? 0;
}
