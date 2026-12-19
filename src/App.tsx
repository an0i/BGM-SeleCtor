import { useEffect, useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import { ArrowSquareOut, Key, ShareNetwork, X } from "./components/ui/icons.ts";
import { FilterControls } from "./components/FilterControls.tsx";
import { ShareDialog } from "./components/ShareDialog.tsx";
import { SubjectList, type StatSummary, type SubjectStats } from "./components/SubjectList.tsx";
import { loadCoverToken, normalizeCoverToken, saveCoverToken } from "./cover.ts";
import { buildStatsSql, runSql, type SubjectRow, type SubjectStatsRow } from "./db.ts";
import { astToEditorState, editorStateToAst, type EditorQueryState } from "./editorState.ts";
import { loadInitialState, type InitialAppState } from "./initialState.ts";
import { astJsonToUrl, astToSql } from "./query/index.ts";
import { setBoundedMapEntry } from "./utils.ts";

const PAGE_SIZE = 50;
const FILTER_QUERY_DEBOUNCE_MS = 120;
const HISTORY_SYNC_DEBOUNCE_MS = 150;
const MAX_STATS_CACHE_SIZE = 50;

const EMPTY_STATS: SubjectStats = {
  total: 0,
  rank: null,
  score: null,
  scoreTotal: null,
  favoriteTotal: null,
};

const statsCache = new Map<string, SubjectStats>();

function toStatSummary(
  min: number | null,
  avg: number | null,
  median: number | null,
  max: number | null,
): StatSummary | null {
  return min !== null && avg !== null && median !== null && max !== null
    ? { min, avg, median, max }
    : null;
}

function toSubjectStats(row: SubjectStatsRow | undefined): SubjectStats {
  if (!row || row.total === 0) return EMPTY_STATS;
  return {
    total: row.total,
    rank: toStatSummary(row.min_rank, row.avg_rank, row.med_rank, row.max_rank),
    score: toStatSummary(row.min_score, row.avg_score, row.med_score, row.max_score),
    scoreTotal: toStatSummary(
      row.min_score_total,
      row.avg_score_total,
      row.med_score_total,
      row.max_score_total,
    ),
    favoriteTotal: toStatSummary(
      row.min_favorite_total,
      row.avg_favorite_total,
      row.med_favorite_total,
      row.max_favorite_total,
    ),
  };
}

interface AppProps {
  initial: InitialAppState;
}

export default function App({ initial }: AppProps) {
  const [editorState, setEditorState] = useState<EditorQueryState>(initial.state);
  const [urlError, setUrlError] = useState<string | null>(initial.urlError);
  const [coverToken, setCoverToken] = useState(loadCoverToken);
  const [coverTokenDraft, setCoverTokenDraft] = useState(coverToken);
  const [tokenDialogOpen, setTokenDialogOpen] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [statsEnabled, setStatsEnabled] = useState(false);
  const [queryState, setQueryState] = useState<{
    requestKey: string | null;
    rows: SubjectRow[];
    hasNext: boolean;
    stats: SubjectStats | null;
    elapsedMs: number;
    error: string | null;
  }>({ requestKey: null, rows: [], hasNext: false, stats: null, elapsedMs: 0, error: null });

  const { ast, warnings } = editorStateToAst(editorState);
  const astJson = JSON.stringify(ast);
  const sql = astToSql(ast, { skipValidation: true });
  const statsSql = statsEnabled ? buildStatsSql(ast) : null;

  const [pageState, setPageState] = useState<{ sql: string; page: number }>({ sql, page: 1 });
  const page = pageState.sql === sql ? pageState.page : 1;
  const offset = (page - 1) * PAGE_SIZE;
  const pagedSql = `SELECT *
FROM (
${sql}
)
LIMIT ${PAGE_SIZE + 1} OFFSET ${offset}`;
  const requestKey = `${pagedSql}::${statsEnabled ? "1" : "0"}`;
  const loading = queryState.requestKey !== requestKey;
  const prevSqlRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const isSqlChange = prevSqlRef.current !== null && prevSqlRef.current !== sql;
    prevSqlRef.current = sql;
    const delayMs = isSqlChange ? FILTER_QUERY_DEBOUNCE_MS : 0;

    const execute = () => {
      const cachedStats = statsEnabled ? statsCache.get(sql) : undefined;
      const rowsPromise = runSql<SubjectRow>(pagedSql);
      const statsPromise =
        statsEnabled && cachedStats === undefined && statsSql !== null
          ? runSql<SubjectStatsRow>(statsSql)
          : null;

      Promise.all([rowsPromise, statsPromise])
        .then(([rowsRes, statsRes]) => {
          if (cancelled) return;
          const hasNext = rowsRes.rows.length > PAGE_SIZE;
          const pageRows = hasNext ? rowsRes.rows.slice(0, PAGE_SIZE) : rowsRes.rows;

          let stats: SubjectStats | null = null;
          let elapsedMs = rowsRes.elapsedMs;
          if (statsEnabled) {
            if (cachedStats !== undefined) {
              stats = cachedStats;
            } else if (statsRes) {
              stats = toSubjectStats(statsRes.rows[0]);
              setBoundedMapEntry(statsCache, sql, stats, MAX_STATS_CACHE_SIZE);
              elapsedMs += statsRes.elapsedMs;
            }
          }

          setQueryState({
            requestKey,
            rows: pageRows,
            hasNext: stats !== null ? page * PAGE_SIZE < stats.total : hasNext,
            stats,
            elapsedMs,
            error: null,
          });
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setQueryState((prev) => ({
            ...prev,
            requestKey,
            error: err instanceof Error ? err.message : "查询执行失败",
          }));
        });
    };

    if (delayMs === 0) {
      execute();
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setTimeout(execute, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [requestKey, pagedSql, sql, statsSql, statsEnabled, page]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void astJsonToUrl(astJson, window.location.href).then((nextUrl) => {
        if (cancelled || nextUrl === window.location.href) return;
        try {
          window.history.replaceState(null, "", nextUrl);
        } catch {
          // ignore history errors under file://
        }
      });
    }, HISTORY_SYNC_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [astJson]);

  useEffect(() => {
    let reqId = 0;
    const handleLocationChange = () => {
      reqId += 1;
      const currentReq = reqId;
      void loadInitialState().then((next) => {
        if (currentReq !== reqId) return;
        setEditorState(next.state);
        setUrlError(next.urlError);
      });
    };
    window.addEventListener("popstate", handleLocationChange);
    window.addEventListener("hashchange", handleLocationChange);
    return () => {
      reqId += 1;
      window.removeEventListener("popstate", handleLocationChange);
      window.removeEventListener("hashchange", handleLocationChange);
    };
  }, []);

  const handleStateChange = (nextState: EditorQueryState) => {
    setUrlError(null);
    setEditorState(nextState);
  };

  const commitCoverToken = (rawToken: string) => {
    const normalized = normalizeCoverToken(rawToken);
    setCoverTokenDraft(normalized);
    if (normalized !== coverToken) {
      setCoverToken(normalized);
      saveCoverToken(normalized);
    }
  };

  const handleTokenDialogOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setCoverTokenDraft(coverToken);
    } else {
      commitCoverToken(coverTokenDraft);
    }
    setTokenDialogOpen(nextOpen);
  };

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-3 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h1 className="m-0 text-lg font-medium text-ink">条目筛选</h1>
          <a
            href="https://github.com/an0i/BGM-SeleCtor"
            target="_blank"
            rel="noreferrer"
            className="text-sm text-ink-subtle no-underline"
          >
            {__APP_VERSION__}
          </a>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            onClick={() => setShareDialogOpen(true)}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <ShareNetwork size={15} />
            <span>分享 / 导入</span>
          </Button>
          <Button
            type="button"
            onClick={() => handleTokenDialogOpenChange(true)}
            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded border px-2.5 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
              coverToken.trim()
                ? "border-focus bg-focus/10 text-focus"
                : "border-line bg-control text-ink hover:bg-control-hover"
            }`}
          >
            <Key size={15} />
            <span>封面令牌</span>
          </Button>
        </div>
      </header>

      <ShareDialog
        open={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
        ast={ast}
        onImport={(importedAst) => handleStateChange(astToEditorState(importedAst))}
      />

      <Dialog.Root open={tokenDialogOpen} onOpenChange={handleTokenDialogOpenChange}>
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
              用于请求 Bangumi API 加载 NSFW 条目封面，仅保存在当前标签页会话中，关闭后自动清除。
            </p>
            <div className="flex items-center gap-1.5">
              <Input
                aria-label="封面令牌"
                type="password"
                placeholder="输入 Bangumi Access Token"
                value={coverTokenDraft}
                onValueChange={setCoverTokenDraft}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleTokenDialogOpenChange(false);
                  }
                }}
                className="h-8 flex-1 rounded border border-line bg-surface-1 px-2.5 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              />
              {coverTokenDraft && (
                <Button
                  type="button"
                  onClick={() => setCoverTokenDraft("")}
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
