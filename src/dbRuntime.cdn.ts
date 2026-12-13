import * as duckdb from "@duckdb/duckdb-wasm";
import { readEmbeddedBytes } from "./dbInlineDecode.ts";

export async function initDuckDbAndParquet(): Promise<{
  db: duckdb.AsyncDuckDB;
  parquetBytes: Uint8Array;
}> {
  const parquetBytes = readEmbeddedBytes("__bgm_parquet__");
  const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
  if (!bundle.mainWorker) {
    throw new Error("Failed to resolve DuckDB-WASM CDN worker bundle");
  }

  const worker = await duckdb.createWorker(bundle.mainWorker);
  const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
  const db = new duckdb.AsyncDuckDB(logger, worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  return { db, parquetBytes };
}
