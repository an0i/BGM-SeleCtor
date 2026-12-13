import * as duckdb from "@duckdb/duckdb-wasm";
import ehWorkerUrl from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import mvpWorkerUrl from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import ehWasmUrl from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import mvpWasmUrl from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import { astToSql, type QueryAst } from "./query/index.ts";
import subjectParquetUrl from "./subject.parquet?url";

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

export interface QueryResult<T> {
  sql: string;
  rows: T[];
  elapsedMs: number;
}

const BUNDLES: duckdb.DuckDBBundles = {
  mvp: {
    mainModule: mvpWasmUrl,
    mainWorker: mvpWorkerUrl,
  },
  eh: {
    mainModule: ehWasmUrl,
    mainWorker: ehWorkerUrl,
  },
};

const PARQUET_FILE_NAME = "subject.parquet";

let connPromise: Promise<duckdb.AsyncDuckDBConnection> | null = null;

async function createConnection(): Promise<duckdb.AsyncDuckDBConnection> {
  const bundle = await duckdb.selectBundle(BUNDLES);
  if (!bundle.mainWorker) {
    throw new Error("Failed to resolve DuckDB-WASM worker bundle");
  }

  const worker = new Worker(bundle.mainWorker);
  const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
  const db = new duckdb.AsyncDuckDB(logger, worker);

  const parquetPromise = fetch(subjectParquetUrl).then(async (res) => {
    if (!res.ok) {
      throw new Error(`Failed to fetch ${PARQUET_FILE_NAME}: ${res.status}`);
    }
    return new Uint8Array(await res.arrayBuffer());
  });

  const [, parquetBytes] = await Promise.all([
    db.instantiate(bundle.mainModule, bundle.pthreadWorker),
    parquetPromise,
  ]);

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
  if (typeof value === "bigint") {
    return Number(value);
  }
  if (key === "date") {
    if (typeof value === "number") {
      return new Date(value).toISOString().slice(0, 10);
    }
    if (value instanceof Date) {
      return value.toISOString().slice(0, 10);
    }
  }
  if (value instanceof Date) {
    return value.toISOString();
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

function tableToRows<T>(table: { toArray: () => Array<{ toJSON: () => Record<string, unknown> }> }): T[] {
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
              idx === activeSteps.length - 1
                ? { where: step.where, qualify: step.qualify }
                : step,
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
