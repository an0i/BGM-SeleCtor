import { useRef, useState, type ReactNode } from "react";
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
} from "./ui/icons.ts";
import { CopyableTag } from "./ui/CopyableTag.tsx";
import { SubjectCover } from "./SubjectCover.tsx";
import { SubjectDetailDialog } from "./SubjectDetailDialog.tsx";
import type { SubjectRow } from "../db.ts";
import { formatCount, getSubjectDisplayMeta, useCopyFeedback } from "../utils.ts";

export interface StatSummary {
  min: number;
  avg: number;
  median: number;
  max: number;
}

export interface SubjectStats {
  total: number;
  rank: StatSummary | null;
  score: StatSummary | null;
  scoreTotal: StatSummary | null;
  favoriteTotal: StatSummary | null;
}

interface SubjectListProps {
  rows: ReadonlyArray<SubjectRow>;
  coverToken: string;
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

interface StatCardConfig {
  key: keyof Omit<SubjectStats, "total">;
  label: string;
  icon: ReactNode;
  formatValue: (n: number) => string;
  formatExact: (n: number, isAvgOrMedian: boolean) => string;
}

const STAT_CARDS: ReadonlyArray<StatCardConfig> = [
  {
    key: "rank",
    label: "排名",
    icon: <Trophy size={14} />,
    formatValue: (n) => Math.round(n).toLocaleString(),
    formatExact: (n, isAvgOrMedian) => (isAvgOrMedian ? n.toFixed(1) : n.toLocaleString()),
  },
  {
    key: "score",
    label: "评分",
    icon: <Star size={14} />,
    formatValue: (n) => n.toFixed(2),
    formatExact: (n) => n.toFixed(2),
  },
  {
    key: "scoreTotal",
    label: "评分人数",
    icon: <Users size={14} />,
    formatValue: (n) => Math.round(n).toLocaleString(),
    formatExact: (n) => Math.round(n).toLocaleString(),
  },
  {
    key: "favoriteTotal",
    label: "收藏人数",
    icon: <BookmarkSimple size={14} />,
    formatValue: (n) => Math.round(n).toLocaleString(),
    formatExact: (n) => Math.round(n).toLocaleString(),
  },
];

interface PageNavProps {
  page: number;
  totalPages: number | null;
  hasNext: boolean;
  loading: boolean;
  onPageChange: (page: number) => void;
  className?: string;
}

function PageNav({
  page,
  totalPages,
  hasNext,
  loading,
  onPageChange,
  className = "",
}: PageNavProps) {
  const [pageDraft, setPageDraft] = useState<string | null>(null);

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
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`.trim()}>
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
  );
}

export function SubjectList({
  rows,
  coverToken,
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
  const sectionRef = useRef<HTMLElement>(null);
  const [selectedRow, setSelectedRow] = useState<SubjectRow | null>(null);
  const { copiedKey, copy } = useCopyFeedback(1000);

  const totalPages = stats !== null ? Math.max(1, Math.ceil(stats.total / pageSize)) : null;
  const showPager = page > 1 || hasNext;
  const start = (page - 1) * pageSize + 1;
  const end = (page - 1) * pageSize + rows.length;

  const handleBottomPageChange = (nextPage: number) => {
    onPageChange(nextPage);
    const el = sectionRef.current;
    if (el && el.getBoundingClientRect().top < 0) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <section ref={sectionRef} className="flex flex-col gap-2">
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
          </span>
        )}
        {showPager && (
          <PageNav
            page={page}
            totalPages={totalPages}
            hasNext={hasNext}
            loading={loading}
            onPageChange={onPageChange}
            className="ml-auto"
          />
        )}
      </div>

      {statsEnabled &&
        stats &&
        (stats.rank || stats.score || stats.scoreTotal || stats.favoriteTotal) && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {STAT_CARDS.map((card) => {
              const summary = stats[card.key];
              if (!summary) return null;
              const entries: ReadonlyArray<{
                label: string;
                value: number;
                isAvgOrMedian: boolean;
              }> = [
                { label: "最小", value: summary.min, isAvgOrMedian: false },
                { label: "平均", value: summary.avg, isAvgOrMedian: true },
                { label: "最大", value: summary.max, isAvgOrMedian: false },
                { label: "中位", value: summary.median, isAvgOrMedian: true },
              ];
              return (
                <div
                  key={card.key}
                  className="flex flex-col gap-1.5 rounded bg-surface-1 px-2.5 py-2 text-sm"
                >
                  <div className="flex items-center gap-1.5 font-medium text-ink">
                    <span className="text-ink-subtle">{card.icon}</span>
                    <span>{card.label}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    {entries.map((entry) => (
                      <div
                        key={entry.label}
                        title={`${card.label} · ${entry.label} ${card.formatExact(entry.value, entry.isAvgOrMedian)}`}
                        className="flex items-baseline justify-between gap-1.5"
                      >
                        <span className="text-ink-subtle">{entry.label}</span>
                        <span className="font-medium text-ink">
                          {card.formatValue(entry.value)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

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
            const { title, subtitle, typeLabel } = getSubjectDisplayMeta(row);
            const metaTags = row.meta_tags.slice(0, 5);
            const userTags = row.tags.slice(0, 5);

            return (
              <li
                key={row.id}
                onClick={() => setSelectedRow(row)}
                className="flex cursor-pointer gap-2.5 rounded bg-surface-1 p-2 hover:ring-1 hover:ring-line"
              >
                <SubjectCover
                  id={row.id}
                  nsfw={row.nsfw}
                  alt={title}
                  token={coverToken}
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
                  {(typeLabel ||
                    row.series ||
                    row.nsfw ||
                    metaTags.length > 0 ||
                    userTags.length > 0) && (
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
                      {row.series && (
                        <span className="rounded bg-tertiary/10 px-1.5 py-1 text-xs leading-none text-tertiary">
                          系列
                        </span>
                      )}
                      {row.nsfw && (
                        <span className="rounded bg-danger/10 px-1.5 py-1 text-xs leading-none text-danger">
                          NSFW
                        </span>
                      )}
                      {metaTags.map((tag) => {
                        const key = `${row.id}:m:${tag}`;
                        return (
                          <CopyableTag
                            key={key}
                            variant="meta"
                            copied={copiedKey === key}
                            onCopy={() => void copy(key, tag)}
                            title={`公共标签 · ${tag}（点击复制）`}
                          >
                            {tag}
                          </CopyableTag>
                        );
                      })}
                      {userTags.map((tag) => {
                        const key = `${row.id}:t:${tag.name}`;
                        return (
                          <CopyableTag
                            key={key}
                            variant="user"
                            copied={copiedKey === key}
                            onCopy={() => void copy(key, tag.name)}
                            title={`${tag.name} (${tag.count.toLocaleString()})（点击复制）`}
                          >
                            {tag.name}
                          </CopyableTag>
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

      {showPager && rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-end rounded bg-surface-1 p-2 text-sm">
          <PageNav
            page={page}
            totalPages={totalPages}
            hasNext={hasNext}
            loading={loading}
            onPageChange={handleBottomPageChange}
          />
        </div>
      )}

      <SubjectDetailDialog
        row={selectedRow}
        coverToken={coverToken}
        typeBadgeClass={TYPE_BADGE_CLASS}
        onClose={() => setSelectedRow(null)}
      />
    </section>
  );
}
