import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Play } from "@phosphor-icons/react";
import { countSubjects, querySubjects, type SubjectRow } from "../db.ts";
import { SUBJECT_TYPE_LABEL_MAP } from "../editorState.ts";
import { getSubjectSubTypeLabel, type QueryAst } from "../query/index.ts";

interface SubjectResultsProps {
  ast: QueryAst;
}

const TEMP_MAX_ROWS = 200;

export function SubjectResults({ ast }: SubjectResultsProps) {
  const [rows, setRows] = useState<SubjectRow[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [truncated, setTruncated] = useState(false);
  const requestIdRef = useRef(0);

  const runQuery = useCallback(async (targetAst: QueryAst) => {
    const currentId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    const startedAt = performance.now();
    let hasExplicitLimit: boolean;
    let execAst: QueryAst;
    if (targetAst.steps && targetAst.steps.length > 0) {
      let lastActiveIdx = -1;
      for (let i = targetAst.steps.length - 1; i >= 0; i -= 1) {
        if (!targetAst.steps[i].disabled) {
          lastActiveIdx = i;
          break;
        }
      }
      if (lastActiveIdx === -1) {
        hasExplicitLimit = false;
        execAst = { limit: TEMP_MAX_ROWS };
      } else {
        hasExplicitLimit = targetAst.steps[lastActiveIdx].limit !== undefined;
        execAst = hasExplicitLimit
          ? targetAst
          : {
              steps: targetAst.steps.map((step, idx) =>
                idx === lastActiveIdx ? { ...step, limit: TEMP_MAX_ROWS } : step,
              ),
            };
      }
    } else {
      hasExplicitLimit = targetAst.limit !== undefined;
      execAst = hasExplicitLimit ? targetAst : { ...targetAst, limit: TEMP_MAX_ROWS };
    }

    try {
      const [queryRes, total] = await Promise.all([
        querySubjects(execAst),
        countSubjects(targetAst),
      ]);
      if (requestIdRef.current !== currentId) return;

      setRows(queryRes.rows);
      setTotalCount(total);
      setTruncated(!hasExplicitLimit && total > TEMP_MAX_ROWS);
      setElapsedMs(Math.round(performance.now() - startedAt));
    } catch (err) {
      if (requestIdRef.current !== currentId) return;
      setError(err instanceof Error ? err.message : "查询失败");
      setRows([]);
      setTotalCount(null);
      setElapsedMs(null);
    } finally {
      if (requestIdRef.current === currentId) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void runQuery(ast);
    }, 120);
    return () => clearTimeout(timer);
  }, [ast, runQuery]);

  return (
    <section className="flex flex-col gap-2 rounded bg-surface-1 p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-ink">条目展示</span>
          {!loading && !error && (
            <span className="text-sm text-ink-subtle">
              {totalCount !== null && totalCount !== rows.length
                ? `显示 ${rows.length} / 共 ${totalCount.toLocaleString()} 条`
                : `共 ${rows.length} 条`}
              {truncated ? `（临时上限 ${TEMP_MAX_ROWS} 条）` : ""}
              {elapsedMs !== null ? ` · ${elapsedMs} ms` : ""}
            </span>
          )}
          {loading && <span className="text-sm text-ink-subtle">查询中…</span>}
        </div>

        <Button
          type="button"
          disabled={loading}
          onClick={() => void runQuery(ast)}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded bg-focus px-3 text-sm text-white hover:opacity-90 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Play size={14} />
          <span>查询</span>
        </Button>
      </div>

      {error && <div className="rounded bg-danger/10 px-2.5 py-2 text-sm text-danger">{error}</div>}

      {!loading && !error && rows.length === 0 && (
        <p className="m-0 py-4 text-center text-sm text-ink-subtle">暂无匹配条目</p>
      )}

      {rows.length > 0 && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {rows.map((item) => {
            const title = item.name_cn || item.name || `#${item.id}`;
            const subtitle = item.name_cn && item.name ? item.name : null;
            const typeLabel = SUBJECT_TYPE_LABEL_MAP.get(item.type) ?? String(item.type);
            const subTypeLabel = getSubjectSubTypeLabel(item.type, item.platform);

            return (
              <div
                key={item.id}
                className="flex gap-2.5 rounded border border-line/60 bg-canvas/40 p-2"
              >
                <a
                  href={`https://bgm.tv/subject/${item.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0"
                >
                  <img
                    src={`https://api.bgm.tv/v0/subjects/${item.id}/image?type=medium`}
                    alt={title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-24 w-[68px] rounded bg-surface-2 object-cover"
                  />
                </a>

                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <a
                      href={`https://bgm.tv/subject/${item.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-sm font-medium text-ink hover:text-focus"
                    >
                      {title}
                    </a>
                    {item.score !== null && (
                      <span className="shrink-0 text-sm font-medium text-focus">
                        {item.score.toFixed(1)}
                      </span>
                    )}
                  </div>

                  {subtitle && <div className="truncate text-sm text-ink-subtle">{subtitle}</div>}

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink-muted">
                    <span>{subTypeLabel ?? typeLabel}</span>
                    <span>#{item.id}</span>
                    {item.date && <span>{item.date}</span>}
                    {item.rank !== null && <span>排名 {item.rank}</span>}
                    <span>{item.score_total.toLocaleString()} 人评分</span>
                    <span>收藏 {item.favorite_total.toLocaleString()}</span>
                    {item.nsfw && <span className="text-danger">NSFW</span>}
                  </div>

                  {(item.meta_tags.length > 0 || item.tags.length > 0) && (
                    <div className="mt-auto flex flex-wrap gap-1 pt-0.5">
                      {item.meta_tags.slice(0, 3).map((mt) => (
                        <span
                          key={`m-${mt}`}
                          className="rounded bg-surface-2 px-1.5 py-0.5 text-sm text-ink-muted"
                        >
                          {mt}
                        </span>
                      ))}
                      {item.tags.slice(0, 4).map((t) => (
                        <span
                          key={`t-${t.name}`}
                          className="rounded border border-line/60 bg-surface-1 px-1.5 py-0.5 text-sm text-ink-muted"
                        >
                          {t.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
