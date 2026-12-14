import { astToEditorState, createDefaultAst, type EditorQueryState } from "./editorState.ts";
import { hasQueryParam, urlToAst } from "./query/index.ts";

export interface InitialAppState {
  state: EditorQueryState;
  urlError: string | null;
}

export function createDefaultInitialState(): InitialAppState {
  return { state: astToEditorState(createDefaultAst(), true), urlError: null };
}

export function hasLocationQueryParam(): boolean {
  return hasQueryParam(window.location.href);
}

export async function loadInitialState(): Promise<InitialAppState> {
  if (!hasLocationQueryParam()) {
    return createDefaultInitialState();
  }
  try {
    const ast = await urlToAst(window.location.href);
    return { state: astToEditorState(ast, true), urlError: null };
  } catch (err) {
    return {
      state: astToEditorState(createDefaultAst(), true),
      urlError: err instanceof Error ? `URL 查询参数解析失败：${err.message}` : "URL 查询参数无效",
    };
  }
}
