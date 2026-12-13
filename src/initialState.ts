import { astToEditorState, createDefaultAst, type EditorQueryState } from "./editorState.ts";
import { urlToAst } from "./query/index.ts";

export interface InitialAppState {
  state: EditorQueryState;
  urlError: string | null;
}

function hasLocationQueryParam(): boolean {
  if (new URLSearchParams(window.location.search).has("q")) {
    return true;
  }
  const hash = window.location.hash.replace(/^#/, "").replace(/^\?/, "");
  return hash.length > 0 && new URLSearchParams(hash).has("q");
}

export async function loadInitialState(): Promise<InitialAppState> {
  if (!hasLocationQueryParam()) {
    return { state: astToEditorState(createDefaultAst()), urlError: null };
  }
  try {
    const ast = await urlToAst(window.location.href);
    return { state: astToEditorState(ast), urlError: null };
  } catch (err) {
    return {
      state: astToEditorState(createDefaultAst()),
      urlError: err instanceof Error ? `URL 查询参数解析失败：${err.message}` : "URL 查询参数无效",
    };
  }
}
