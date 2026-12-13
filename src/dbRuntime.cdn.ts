import * as duckdb from "@duckdb/duckdb-wasm";
import { readEmbeddedBytes } from "./dbInlineDecode.ts";

export async function initDuckDbAndParquet(): Promise<{
  db: duckdb.AsyncDuckDB;
  parquetBytes: Uint8Array<ArrayBuffer>;
}> {
  const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
  if (!bundle.mainWorker) {
    throw new Error("Failed to resolve DuckDB-WASM CDN worker bundle");
  }

  // 在拉取 CDN Worker 与 WASM 的同时并行解码内嵌 Parquet
  const parquetPromise = new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(readEmbeddedBytes("__bgm_parquet__"));
      } catch (err) {
        reject(err);
      }
    }, 0);
  });

  const worker = await duckdb.createWorker(bundle.mainWorker);
  const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
  const db = new duckdb.AsyncDuckDB(logger, worker);

  const [, parquetBytes] = await Promise.all([
    db.instantiate(bundle.mainModule, bundle.pthreadWorker),
    parquetPromise,
  ]);

  return { db, parquetBytes };
}
