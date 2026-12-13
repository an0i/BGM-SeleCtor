import * as duckdb from "@duckdb/duckdb-wasm";
import { readEmbeddedBytes } from "./dbInlineDecode.ts";

const VIRTUAL_WASM_URL = "https://bgm.local/duckdb.wasm";

// 在 file:// 下，Chrome 禁止 blob:null Worker 内 fetch 另一个 blob:null URL。
// 这里通过 Transferable 直接把 WASM ArrayBuffer 传给 Worker，并拦截该虚拟 URL 的 fetch。
const WORKER_SHIM = `
(() => {
  let wasmBytes = null;
  const origFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === ${JSON.stringify(VIRTUAL_WASM_URL)} && wasmBytes) {
      const bytes = wasmBytes;
      wasmBytes = null;
      return Promise.resolve(
        new Response(bytes, {
          status: 200,
          headers: {
            "content-type": "application/wasm",
            "content-length": String(bytes.byteLength),
          },
        }),
      );
    }
    return origFetch(input, init);
  };

  let duckdbHandler = null;
  let listenerAttached = false;
  Object.defineProperty(globalThis, "onmessage", {
    configurable: true,
    get: () => duckdbHandler,
    set: (fn) => {
      duckdbHandler = fn;
      if (!listenerAttached) {
        listenerAttached = true;
        globalThis.addEventListener("message", (event) => {
          if (event.data && event.data.__bgmWasmBuffer instanceof ArrayBuffer) {
            wasmBytes = new Uint8Array(event.data.__bgmWasmBuffer);
            return;
          }
          if (typeof duckdbHandler === "function") {
            duckdbHandler.call(globalThis, event);
          }
        });
      }
    },
  });
})();
`;

export async function initDuckDbAndParquet(): Promise<{
  db: duckdb.AsyncDuckDB;
  parquetBytes: Uint8Array;
}> {
  const workerBytes = readEmbeddedBytes("__bgm_worker__");
  const wasmBytes = readEmbeddedBytes("__bgm_wasm__");
  const parquetBytes = readEmbeddedBytes("__bgm_parquet__");

  const workerUrl = URL.createObjectURL(
    new Blob([WORKER_SHIM, "\n", workerBytes], { type: "text/javascript" }),
  );

  try {
    const worker = new Worker(workerUrl);
    worker.postMessage({ __bgmWasmBuffer: wasmBytes.buffer }, [wasmBytes.buffer]);
    const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
    const db = new duckdb.AsyncDuckDB(logger, worker);
    await db.instantiate(VIRTUAL_WASM_URL);
    return { db, parquetBytes };
  } finally {
    URL.revokeObjectURL(workerUrl);
  }
}
