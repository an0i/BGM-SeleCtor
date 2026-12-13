import { useEffect, useMemo, useState } from "react";
import { FilterControls } from "./components/FilterControls.tsx";
import { SubjectList, type SubjectStats } from "./components/SubjectList.tsx";
import { runSql, type SubjectRow } from "./db.ts";
import {
  astToEditorState,
  createDefaultAst,
  editorStateToAst,
  type EditorQueryState,
} from "./editorState.ts";
import { astToSql, astToUrl, urlToAst, type QueryAst } from "./query/index.ts";

const PAGE_SIZE = 50;

const EMPTY_STATS: SubjectStats = {
  total: 0,
  rank: null,
  score: null,
  scoreTotal: null,
  favoriteTotal: null,
};

type PagedSubjectRow = SubjectRow & {
  _total: number;
  _avg_rank: number | null;
  _med_rank: number | null;
  _avg_score: number | null;
  _med_score: number | null;
  _avg_score_total: number | null;
  _med_score_total: number | null;
  _avg_favorite_total: number | null;
  _med_favorite_total: number | null;
};

function toStatPair(avg: number | null, median: number | null) {
  return avg !== null && median !== null ? { avg, median } : null;
}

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
  const [statsEnabled, setStatsEnabled] = useState(false);
  const [queryState, setQueryState] = useState<{
    sql: string | null;
    rows: SubjectRow[];
    hasNext: boolean;
    stats: SubjectStats | null;
    elapsedMs: number;
    error: string | null;
  }>({ sql: null, rows: [], hasNext: false, stats: null, elapsedMs: 0, error: null });

  const { ast: rawAst, warnings } = useMemo(() => editorStateToAst(editorState), [editorState]);
  const astJson = JSON.stringify(rawAst);
  const ast = useMemo(() => JSON.parse(astJson) as QueryAst, [astJson]);
  const sql = useMemo(() => astToSql(ast), [ast]);

  const [pageState, setPageState] = useState<{ sql: string; page: number }>({ sql, page: 1 });
  const page = pageState.sql === sql ? pageState.page : 1;
  const offset = (page - 1) * PAGE_SIZE;
  const pagedSql = statsEnabled
    ? `SELECT *,
  COUNT(*) OVER ()::INTEGER AS _total,
  AVG(rank) OVER () AS _avg_rank,
  MEDIAN(rank) OVER () AS _med_rank,
  AVG(score) OVER () AS _avg_score,
  MEDIAN(score) OVER () AS _med_score,
  AVG(score_total) OVER () AS _avg_score_total,
  MEDIAN(score_total) OVER () AS _med_score_total,
  AVG(favorite_total) OVER () AS _avg_favorite_total,
  MEDIAN(favorite_total) OVER () AS _med_favorite_total
FROM (
${sql}
)
LIMIT ${PAGE_SIZE} OFFSET ${offset}`
    : `SELECT *
FROM (
${sql}
)
LIMIT ${PAGE_SIZE + 1} OFFSET ${offset}`;
  const loading = queryState.sql !== pagedSql;

  useEffect(() => {
    let cancelled = false;

    runSql<PagedSubjectRow>(pagedSql)
      .then((res) => {
        if (cancelled) return;
        if (statsEnabled) {
          const first = res.rows[0];
          const stats: SubjectStats = first
            ? {
                total: first._total,
                rank: toStatPair(first._avg_rank, first._med_rank),
                score: toStatPair(first._avg_score, first._med_score),
                scoreTotal: toStatPair(first._avg_score_total, first._med_score_total),
                favoriteTotal: toStatPair(first._avg_favorite_total, first._med_favorite_total),
              }
            : EMPTY_STATS;
          setQueryState({
            sql: pagedSql,
            rows: res.rows,
            hasNext: page * PAGE_SIZE < stats.total,
            stats,
            elapsedMs: res.elapsedMs,
            error: null,
          });
        } else {
          const hasNext = res.rows.length > PAGE_SIZE;
          setQueryState({
            sql: pagedSql,
            rows: hasNext ? res.rows.slice(0, PAGE_SIZE) : res.rows,
            hasNext,
            stats: null,
            elapsedMs: res.elapsedMs,
            error: null,
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setQueryState((prev) => ({
          ...prev,
          sql: pagedSql,
          error: err instanceof Error ? err.message : "查询执行失败",
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [pagedSql, statsEnabled, page]);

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

      <SubjectList
        rows={queryState.rows}
        stats={queryState.stats}
        statsEnabled={statsEnabled}
        onStatsEnabledChange={setStatsEnabled}
        page={page}
        pageSize={PAGE_SIZE}
        hasNext={queryState.hasNext}
        onPageChange={(nextPage) => setPageState({ sql, page: Math.max(1, nextPage) })}
        elapsedMs={queryState.elapsedMs}
        loading={loading}
        error={loading ? null : queryState.error}
      />
    </main>
  );
}
