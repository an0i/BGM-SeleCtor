import { useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Checkbox } from "@base-ui/react/checkbox";
import { Input } from "@base-ui/react/input";
import {
  BookmarkSimple,
  CalendarBlank,
  CaretLeft,
  CaretRight,
  Check,
  Star,
  Trophy,
  Users,
} from "@phosphor-icons/react";
import { SubjectDetailDialog } from "./SubjectDetailDialog.tsx";
import type { SubjectRow } from "../db.ts";
import { SUBJECT_TYPE_LABEL_MAP } from "../editorState.ts";
import { getSubjectSubTypeLabel } from "../query/index.ts";

export interface StatPair {
  avg: number;
  median: number;
}

export interface SubjectStats {
  total: number;
  rank: StatPair | null;
  score: StatPair | null;
  scoreTotal: StatPair | null;
  favoriteTotal: StatPair | null;
}

interface SubjectListProps {
  rows: ReadonlyArray<SubjectRow>;
  stats: SubjectStats | null;
  statsEnabled: boolean;
  onStatsEnabledChange: (enabled: boolean) => void;
  page: number;
  pageSize: number;
  hasNext: boolean;
  onPageChange: (page: number) => void;
  elapsedMs: number;
  loading: boolean;
  error: string | null;
}

const PAGE_BTN_CLASS =
  "inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-45";

const TYPE_BADGE_CLASS: Record<number, string> = {
  1: "bg-yellow-100/80 text-yellow-800",
  2: "bg-rose-100/80 text-rose-700",
  3: "bg-violet-100/80 text-violet-700",
  4: "bg-emerald-100/80 text-emerald-700",
  6: "bg-orange-100/80 text-orange-800",
};

function getCoverUrl(id: number): string {
  return `https://api.bgm.tv/v0/subjects/${id}/image?type=small`;
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function SubjectList({
  rows,
  stats,
  statsEnabled,
  onStatsEnabledChange,
  page,
  pageSize,
  hasNext,
  onPageChange,
  elapsedMs,
  loading,
  error,
}: SubjectListProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<SubjectRow | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const handleCopyTag = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1000);
    } catch {
      setCopiedKey(null);
    }
  };

  const totalPages = stats !== null ? Math.max(1, Math.ceil(stats.total / pageSize)) : null;
  const showPager = page > 1 || hasNext;
  const start = (page - 1) * pageSize + 1;
  const end = (page - 1) * pageSize + rows.length;

  const commitPageDraft = () => {
    if (pageDraft === null) return;
    const parsed = Number.parseInt(pageDraft.trim(), 10);
    setPageDraft(null);
    if (Number.isFinite(parsed)) {
      const clamped =
        totalPages !== null ? Math.min(totalPages, Math.max(1, parsed)) : Math.max(1, parsed);
      if (clamped !== page) {
        onPageChange(clamped);
      }
    }
  };

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded bg-surface-1 p-2 text-sm">
        <span className="font-medium text-ink">结果</span>
        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded px-2 text-sm text-ink-muted hover:bg-control-hover select-none">
          <Checkbox.Root
            checked={statsEnabled}
            onCheckedChange={(checked) => onStatsEnabledChange(checked)}
            className="flex h-4 w-4 items-center justify-center rounded border border-line bg-surface-1 text-focus focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus data-[checked]:border-focus data-[checked]:bg-focus data-[checked]:text-white"
          >
            <Checkbox.Indicator className="flex items-center justify-center">
              <Check size={12} />
            </Checkbox.Indicator>
          </Checkbox.Root>
          <span>统计</span>
        </label>
        {loading && rows.length === 0 ? (
          <span className="text-ink-subtle">加载中…</span>
        ) : (
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-ink-subtle">
            <span>
              {stats !== null
                ? `共 ${stats.total.toLocaleString()} 条`
                : showPager && rows.length > 0
                  ? `${start.toLocaleString()}–${end.toLocaleString()} 条`
                  : `${rows.length.toLocaleString()} 条`}
            </span>
            <span>{loading ? "查询中…" : `耗时 ${elapsedMs.toFixed(0)} ms`}</span>
            {stats?.rank && (
              <span
                title={`排名 · 平均 ${stats.rank.avg.toFixed(1)} · 中位 ${stats.rank.median.toFixed(1)}`}
                className="inline-flex items-center gap-1"
              >
                <Trophy size={14} />
                {Math.round(stats.rank.avg).toLocaleString()} /{" "}
                {Math.round(stats.rank.median).toLocaleString()}
              </span>
            )}
            {stats?.score && (
              <span
                title={`评分 · 平均 ${stats.score.avg.toFixed(2)} · 中位 ${stats.score.median.toFixed(2)}`}
                className="inline-flex items-center gap-1"
              >
                <Star size={14} />
                {stats.score.avg.toFixed(2)} / {stats.score.median.toFixed(2)}
              </span>
            )}
            {stats?.scoreTotal && (
              <span
                title={`评分人数 · 平均 ${Math.round(stats.scoreTotal.avg).toLocaleString()} · 中位 ${Math.round(stats.scoreTotal.median).toLocaleString()}`}
                className="inline-flex items-center gap-1"
              >
                <Users size={14} />
                {formatCount(Math.round(stats.scoreTotal.avg))} /{" "}
                {formatCount(Math.round(stats.scoreTotal.median))}
              </span>
            )}
            {stats?.favoriteTotal && (
              <span
                title={`收藏人数 · 平均 ${Math.round(stats.favoriteTotal.avg).toLocaleString()} · 中位 ${Math.round(stats.favoriteTotal.median).toLocaleString()}`}
                className="inline-flex items-center gap-1"
              >
                <BookmarkSimple size={14} />
                {formatCount(Math.round(stats.favoriteTotal.avg))} /{" "}
                {formatCount(Math.round(stats.favoriteTotal.median))}
              </span>
            )}
          </span>
        )}
        {showPager && (
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-ink-subtle">
              <span>第</span>
              <Input
                aria-label="页码"
                inputMode="numeric"
                value={pageDraft ?? String(page)}
                onValueChange={(val) => setPageDraft(val)}
                onBlur={commitPageDraft}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    commitPageDraft();
                    e.currentTarget.blur();
                  } else if (e.key === "Escape") {
                    setPageDraft(null);
                    e.currentTarget.blur();
                  }
                }}
                className="h-8 field-sizing-content min-w-10 rounded border border-line bg-surface-1 px-2 text-center text-sm text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              />
              <span>{totalPages !== null ? `/ ${totalPages} 页` : "页"}</span>
            </span>
            <Button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => {
                setPageDraft(null);
                onPageChange(page - 1);
              }}
              className={PAGE_BTN_CLASS}
            >
              <CaretLeft size={15} />
              <span>上一页</span>
            </Button>
            <Button
              type="button"
              disabled={loading || !hasNext}
              onClick={() => {
                setPageDraft(null);
                onPageChange(page + 1);
              }}
              className={PAGE_BTN_CLASS}
            >
              <span>下一页</span>
              <CaretRight size={15} />
            </Button>
          </div>
        )}
      </div>

      {error && <div className="rounded bg-danger/10 px-2.5 py-2 text-sm text-danger">{error}</div>}

      {!error && !loading && rows.length === 0 && (
        <div className="rounded bg-surface-1 p-6 text-center text-sm text-ink-subtle">
          暂无匹配条目
        </div>
      )}

      {rows.length > 0 && (
        <ul
          className={`m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3 ${
            loading ? "opacity-60" : ""
          }`}
        >
          {rows.map((row) => {
            const title = row.name_cn || row.name || `#${row.id}`;
            const subtitle = row.name_cn && row.name && row.name_cn !== row.name ? row.name : null;
            const typeLabel =
              getSubjectSubTypeLabel(row.type, row.platform) ??
              SUBJECT_TYPE_LABEL_MAP.get(row.type);
            const metaTags = row.meta_tags.slice(0, 5);
            const userTags = row.tags.slice(0, 5);

            return (
              <li
                key={row.id}
                onClick={() => setSelectedRow(row)}
                className="flex cursor-pointer gap-2.5 rounded bg-surface-1 p-2 hover:ring-1 hover:ring-line"
              >
                <img
                  src={getCoverUrl(row.id)}
                  alt={title}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="block h-28 w-20 shrink-0 rounded bg-surface-2 object-cover"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div
                    title={title}
                    className="line-clamp-2 text-sm font-medium leading-snug text-ink"
                  >
                    {title}
                  </div>
                  {subtitle && (
                    <div title={subtitle} className="truncate text-xs text-ink-subtle">
                      {subtitle}
                    </div>
                  )}
                  {(typeLabel || metaTags.length > 0 || userTags.length > 0) && (
                    <div className="flex flex-wrap gap-1">
                      {typeLabel && (
                        <span
                          className={`rounded px-1.5 py-1 text-xs leading-none ${
                            TYPE_BADGE_CLASS[row.type] ?? "bg-surface-2 text-ink-muted"
                          }`}
                        >
                          {typeLabel}
                        </span>
                      )}
                      {metaTags.map((tag) => {
                        const key = `${row.id}:m:${tag}`;
                        const isCopied = copiedKey === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleCopyTag(key, tag);
                            }}
                            title={`公共标签 · ${tag}（点击复制）`}
                            className="relative cursor-pointer rounded bg-blue-100/80 px-1.5 py-1 text-xs leading-none text-focus hover:bg-blue-200/70 focus-visible:outline-2 focus-visible:outline-focus"
                          >
                            <span className={isCopied ? "invisible" : ""}>{tag}</span>
                            {isCopied && (
                              <span className="absolute inset-0 flex items-center justify-center">
                                <Check size={12} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                      {userTags.map((tag) => {
                        const key = `${row.id}:t:${tag.name}`;
                        const isCopied = copiedKey === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleCopyTag(key, tag.name);
                            }}
                            title={`${tag.name} (${tag.count.toLocaleString()})（点击复制）`}
                            className="relative cursor-pointer rounded bg-surface-2 px-1.5 py-1 text-xs leading-none text-ink-muted hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-focus"
                          >
                            <span className={isCopied ? "invisible" : ""}>{tag.name}</span>
                            {isCopied && (
                              <span className="absolute inset-0 flex items-center justify-center">
                                <Check size={12} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                    {row.date && (
                      <span title="日期" className="inline-flex items-center gap-0.5">
                        <CalendarBlank size={13} />
                        {row.date}
                      </span>
                    )}
                    <span
                      title={`收藏人数 ${row.favorite_total.toLocaleString()}`}
                      className="inline-flex items-center gap-0.5"
                    >
                      <BookmarkSimple size={13} />
                      {formatCount(row.favorite_total)}
                    </span>
                    {(row.score !== null || row.score_total > 0) && (
                      <span
                        title={`评分人数 ${row.score_total.toLocaleString()}`}
                        className="inline-flex items-center gap-0.5"
                      >
                        <Star size={13} />
                        {`${row.score !== null ? row.score.toFixed(1) : ""}${row.score_total > 0 ? `(${formatCount(row.score_total)})` : ""}`}
                      </span>
                    )}
                    {row.rank !== null && (
                      <span title="排名" className="inline-flex items-center gap-0.5">
                        <Trophy size={13} />
                        {row.rank}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <SubjectDetailDialog
        row={selectedRow}
        typeBadgeClass={TYPE_BADGE_CLASS}
        onClose={() => setSelectedRow(null)}
      />
    </section>
  );
}
