import * as duckdb from "@duckdb/duckdb-wasm";
import { decompressGzipBytes, readEmbeddedBytes } from "./dbInlineDecode.ts";

const VIRTUAL_WASM_URL = "https://bgm.local/duckdb.wasm";

// 在 file:// 下，Chrome 禁止 blob:null Worker 内 fetch 另一个 blob:null URL。
// 这里通过 Transferable 直接把 gzip 压缩后的 WASM ArrayBuffer 传给 Worker，
// 并拦截该虚拟 URL 的 fetch，流式解压后交给 WebAssembly.instantiateStreaming。
const WORKER_SHIM = `
(() => {
  let wasmGzipBytes = null;
  const origFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === ${JSON.stringify(VIRTUAL_WASM_URL)} && wasmGzipBytes) {
      const stream = new Response(wasmGzipBytes).body.pipeThrough(new DecompressionStream("gzip"));
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: {
            "content-type": "application/wasm",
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
            wasmGzipBytes = new Uint8Array(event.data.__bgmWasmBuffer);
            return;
          }
          if (event.data && event.data.__bgmReleaseWasm === true) {
            wasmGzipBytes = null;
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
  parquetBytes: Uint8Array<ArrayBuffer>;
}> {
  const [workerBytes, wasmGzipBytes] = await Promise.all([
    decompressGzipBytes(readEmbeddedBytes("__bgm_worker__")),
    Promise.resolve().then(() => readEmbeddedBytes("__bgm_wasm__")),
  ]);

  const workerUrl = URL.createObjectURL(
    new Blob([WORKER_SHIM, "\n", workerBytes], { type: "text/javascript" }),
  );

  try {
    const worker = new Worker(workerUrl);
    worker.postMessage({ __bgmWasmBuffer: wasmGzipBytes.buffer }, [wasmGzipBytes.buffer]);
    const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
    const db = new duckdb.AsyncDuckDB(logger, worker);

    // 启动 Worker 端流式解压 + WASM 编译的同时，在主线程并行解码 Parquet
    const instantiatePromise = db.instantiate(VIRTUAL_WASM_URL);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const parquetBytes = readEmbeddedBytes("__bgm_parquet__");

    try {
      await instantiatePromise;
    } finally {
      worker.postMessage({ __bgmReleaseWasm: true });
    }
    return { db, parquetBytes };
  } finally {
    URL.revokeObjectURL(workerUrl);
  }
}
