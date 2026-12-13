import * as duckdb from "@duckdb/duckdb-wasm";
import ehWorkerUrl from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import mvpWorkerUrl from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import ehWasmUrl from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import mvpWasmUrl from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import subjectParquetUrl from "./subject.parquet?url";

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

export async function initDuckDbAndParquet(): Promise<{
  db: duckdb.AsyncDuckDB;
  parquetBytes: Uint8Array;
}> {
  const bundle = await duckdb.selectBundle(BUNDLES);
  if (!bundle.mainWorker) {
    throw new Error("Failed to resolve DuckDB-WASM worker bundle");
  }

  const worker = new Worker(bundle.mainWorker);
  const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
  const db = new duckdb.AsyncDuckDB(logger, worker);

  const parquetPromise = fetch(subjectParquetUrl).then(async (res) => {
    if (!res.ok) {
      throw new Error(`Failed to fetch subject.parquet: ${res.status}`);
    }
    return new Uint8Array(await res.arrayBuffer());
  });

  const [, parquetBytes] = await Promise.all([
    db.instantiate(bundle.mainModule, bundle.pthreadWorker),
    parquetPromise,
  ]);

  return { db, parquetBytes };
}
