import { useEffect, useMemo, useState } from "react";
import { FilterControls } from "./components/FilterControls.tsx";
import { SubjectResults } from "./components/SubjectResults.tsx";
import {
  astToEditorState,
  createDefaultAst,
  editorStateToAst,
  type EditorQueryState,
} from "./editorState.ts";
import { astToSql, astToUrl, urlToAst, type QueryAst } from "./query/index.ts";

function loadInitialState(): { state: EditorQueryState; urlError: string | null } {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("q")) {
    return { state: astToEditorState(createDefaultAst()), urlError: null };
  }
  try {
    const ast = urlToAst(window.location.search);
    return { state: astToEditorState(ast), urlError: null };
  } catch (err) {
    return {
      state: astToEditorState(createDefaultAst()),
      urlError: err instanceof Error ? `URL 查询参数解析失败：${err.message}` : "URL 查询参数无效",
    };
  }
}

export default function App() {
  const [initial] = useState(loadInitialState);
  const [editorState, setEditorState] = useState<EditorQueryState>(initial.state);
  const [urlError, setUrlError] = useState<string | null>(initial.urlError);

  const { ast: rawAst, warnings } = useMemo(() => editorStateToAst(editorState), [editorState]);
  const astJson = JSON.stringify(rawAst);
  const ast = useMemo(() => JSON.parse(astJson) as QueryAst, [astJson]);
  const sql = useMemo(() => astToSql(ast), [ast]);

  useEffect(() => {
    const nextUrl = astToUrl(ast, window.location.href);
    if (nextUrl !== window.location.href) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [ast]);

  useEffect(() => {
    const handlePopState = () => {
      const next = loadInitialState();
      setEditorState(next.state);
      setUrlError(next.urlError);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const handleStateChange = (nextState: EditorQueryState) => {
    setUrlError(null);
    setEditorState(nextState);
  };

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-3 p-4">
      <header className="flex items-baseline justify-between">
        <h1 className="m-0 text-lg font-medium text-ink">条目筛选</h1>
      </header>

      {urlError && (
        <div className="rounded bg-danger/10 px-2.5 py-2 text-sm text-danger">{urlError}</div>
      )}

      <FilterControls
        state={editorState}
        ast={ast}
        sql={sql}
        warnings={warnings}
        onChange={handleStateChange}
      />

      <SubjectResults ast={ast} />
    </main>
  );
}
