import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { getDbConnection } from "./db.ts";
import {
  createDefaultInitialState,
  hasLocationQueryParam,
  loadInitialState,
  type InitialAppState,
} from "./initialState.ts";

// 尽早启动 DuckDB-WASM 与 Parquet 加载，与 URL 解码并行
void getDbConnection().catch(() => {});

const root = createRoot(document.getElementById("root")!);

function renderApp(initial: InitialAppState) {
  root.render(
    <StrictMode>
      <App initial={initial} />
    </StrictMode>,
  );
}

if (hasLocationQueryParam()) {
  void loadInitialState().then(renderApp);
} else {
  renderApp(createDefaultInitialState());
}
