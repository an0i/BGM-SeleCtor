import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { getDbConnection } from "./db.ts";

// 尽早启动 DuckDB-WASM 与 Parquet 加载，与 React 首次渲染并行
void getDbConnection().catch(() => {});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
