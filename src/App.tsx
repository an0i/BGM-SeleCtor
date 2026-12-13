import { useEffect, useMemo, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import { ArrowSquareOut, Key, X } from "@phosphor-icons/react";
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
  const [coverToken, setCoverToken] = useState("");
  const [tokenDialogOpen, setTokenDialogOpen] = useState(false);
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
      try {
        window.history.replaceState(null, "", nextUrl);
      } catch {
        // ignore history errors under file://
      }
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
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h1 className="m-0 text-lg font-medium text-ink">条目筛选</h1>
          <span className="text-sm text-ink-subtle">{__APP_VERSION__}</span>
        </div>
        <Button
          type="button"
          onClick={() => setTokenDialogOpen(true)}
          className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded border px-2.5 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
            coverToken.trim()
              ? "border-focus bg-focus/10 text-focus"
              : "border-line bg-control text-ink hover:bg-control-hover"
          }`}
        >
          <Key size={15} />
          <span>封面令牌</span>
        </Button>
      </header>

      <Dialog.Root open={tokenDialogOpen} onOpenChange={setTokenDialogOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-40 bg-ink/40" />
          <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-md bg-surface-1 p-4 shadow-lg focus:outline-none">
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title className="m-0 text-base font-medium text-ink">封面令牌</Dialog.Title>
              <Dialog.Close
                aria-label="关闭"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-control-hover hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                <X size={16} />
              </Dialog.Close>
            </div>
            <p className="m-0 text-sm text-ink-muted">
              用于请求 Bangumi API 加载 NSFW 条目封面，仅保存在当前页面内存中。
            </p>
            <div className="flex items-center gap-1.5">
              <Input
                aria-label="封面令牌"
                type="password"
                placeholder="输入 Bangumi Access Token"
                value={coverToken}
                onValueChange={setCoverToken}
                className="h-8 flex-1 rounded border border-line bg-surface-1 px-2.5 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              />
              {coverToken && (
                <Button
                  type="button"
                  onClick={() => setCoverToken("")}
                  aria-label="清空封面令牌"
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-control-hover hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                  <X size={15} />
                </Button>
              )}
            </div>
            <div className="flex items-center justify-between">
              <a
                href="https://next.bgm.tv/demo/access-token"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm text-focus no-underline hover:underline"
              >
                <span>获取令牌</span>
                <ArrowSquareOut size={14} />
              </a>
              <Dialog.Close className="inline-flex h-8 cursor-pointer items-center rounded bg-focus px-3 text-sm text-white hover:opacity-90 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
                完成
              </Dialog.Close>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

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
        coverToken={coverToken}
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
