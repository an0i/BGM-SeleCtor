import { useRef } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { ArrowSquareOut, X } from "./ui/icons.ts";
import { CopyableTag } from "./ui/CopyableTag.tsx";
import { SubjectCover } from "./SubjectCover.tsx";
import type { SubjectRow } from "../db.ts";
import { formatCount, getSubjectDisplayMeta, useCopyFeedback } from "../utils.ts";

interface SubjectDetailDialogProps {
  row: SubjectRow | null;
  coverToken: string;
  typeBadgeClass: Readonly<Record<number, string>>;
  onClose: () => void;
}

const SCORE_BUCKETS = [
  [10, "score_10"],
  [9, "score_9"],
  [8, "score_8"],
  [7, "score_7"],
  [6, "score_6"],
  [5, "score_5"],
  [4, "score_4"],
  [3, "score_3"],
  [2, "score_2"],
  [1, "score_1"],
] as const;

const FAVORITE_KEYS = [
  "favorite_wish",
  "favorite_done",
  "favorite_doing",
  "favorite_on_hold",
  "favorite_dropped",
] as const;

const FAVORITE_LABELS: Record<number, readonly string[]> = {
  1: ["想读", "读过", "在读", "搁置", "抛弃"],
  2: ["想看", "看过", "在看", "搁置", "抛弃"],
  3: ["想听", "听过", "在听", "搁置", "抛弃"],
  4: ["想玩", "玩过", "在玩", "搁置", "抛弃"],
  6: ["想看", "看过", "在看", "搁置", "抛弃"],
};

function pct(part: number, total: number): string {
  return total > 0 ? `${((part / total) * 100).toFixed(1)}%` : "0%";
}

export function SubjectDetailDialog({
  row,
  coverToken,
  typeBadgeClass,
  onClose,
}: SubjectDetailDialogProps) {
  const { copiedKey, copy } = useCopyFeedback(1000);
  const popupRef = useRef<HTMLDivElement | null>(null);

  if (!row) return null;

  const { title, subtitle, typeLabel } = getSubjectDisplayMeta(row);
  const href = `https://bgm.tv/subject/${row.id}`;
  const dateText =
    row.date ??
    (row.year !== null
      ? row.month !== null
        ? `${row.year}-${String(row.month).padStart(2, "0")}`
        : String(row.year)
      : null);

  const scoreCounts = SCORE_BUCKETS.map(([score, key]) => ({ score, count: row[key] }));
  const maxScoreCount = Math.max(1, ...scoreCounts.map((b) => b.count));

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-ink/40" />
        <Dialog.Popup
          ref={popupRef}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[min(92vw,42rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-md bg-surface-1 shadow-lg focus:outline-none"
        >
          <div className="flex items-start gap-3 border-b border-line/60 p-3.5">
            <SubjectCover
              id={row.id}
              nsfw={row.nsfw}
              alt={title}
              token={coverToken}
              eager
              className="block h-32 w-24 shrink-0 rounded bg-surface-2 object-cover"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Dialog.Title className="m-0 text-base font-medium leading-snug text-ink">
                    {title}
                  </Dialog.Title>
                  {subtitle && <div className="mt-0.5 text-sm text-ink-subtle">{subtitle}</div>}
                </div>
                <Dialog.Close
                  aria-label="关闭"
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-control-hover hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                  <X size={16} />
                </Dialog.Close>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-sm">
                {typeLabel && (
                  <span
                    className={`rounded px-1.5 py-1 leading-none ${
                      typeBadgeClass[row.type] ?? "bg-surface-2 text-ink-muted"
                    }`}
                  >
                    {typeLabel}
                  </span>
                )}
                <span className="rounded bg-surface-2 px-1.5 py-1 leading-none text-ink-muted">
                  ID {row.id}
                </span>
                {dateText && (
                  <span className="rounded bg-surface-2 px-1.5 py-1 leading-none text-ink-muted">
                    {dateText}
                  </span>
                )}
                {row.series && (
                  <span className="rounded bg-tertiary/10 px-1.5 py-1 leading-none text-tertiary">
                    系列
                  </span>
                )}
                {row.nsfw && (
                  <span className="rounded bg-danger/10 px-1.5 py-1 leading-none text-danger">
                    NSFW
                  </span>
                )}
              </div>

              <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-sm text-ink-muted">
                <span>排名 {row.rank !== null ? `#${row.rank.toLocaleString()}` : "-"}</span>
                <span>评分 {row.score !== null ? row.score.toFixed(1) : "-"}</span>
                <span>评分人数 {row.score_total.toLocaleString()}</span>
                <span>收藏人数 {row.favorite_total.toLocaleString()}</span>
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-auto inline-flex items-center gap-1 text-focus no-underline hover:underline"
                >
                  <span>Bangumi</span>
                  <ArrowSquareOut size={13} />
                </a>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3.5 overflow-y-auto p-3.5 text-sm">
            {/* 评分分布 */}
            <div className="flex flex-col gap-1.5">
              <div className="text-sm font-medium text-ink">
                评分分布（{row.score_total.toLocaleString()}）
              </div>
              <div className="grid grid-cols-10 gap-1.5">
                {scoreCounts.map(({ score, count }) => (
                  <div
                    key={score}
                    title={`${score} 分 · ${count.toLocaleString()} 人 (${pct(count, row.score_total)})`}
                    className="flex flex-col items-center gap-1"
                  >
                    <span className="text-xs leading-none text-ink-subtle">
                      {pct(count, row.score_total)}
                    </span>
                    <div className="flex h-20 w-full items-end overflow-hidden rounded-sm bg-surface-2">
                      <div
                        className="w-full rounded-sm bg-focus/70"
                        style={{ height: `${(count / maxScoreCount) * 100}%` }}
                      />
                    </div>
                    <span className="font-medium leading-none text-ink">{score}</span>
                    <span className="text-xs leading-none text-ink-subtle">
                      {formatCount(count)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 收藏分布 */}
            <div className="flex flex-col gap-1">
              <div className="text-sm font-medium text-ink">
                收藏分布（{row.favorite_total.toLocaleString()}）
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {FAVORITE_KEYS.map((key, i) => {
                  const count = row[key];
                  const label = (FAVORITE_LABELS[row.type] ?? FAVORITE_LABELS[2])[i];
                  return (
                    <div
                      key={key}
                      className="flex flex-col rounded bg-surface-2 px-2 py-1.5 text-ink-muted"
                    >
                      <span className="text-ink-subtle">{label}</span>
                      <span className="text-sm font-medium text-ink">{count.toLocaleString()}</span>
                      <span className="text-ink-subtle">{pct(count, row.favorite_total)}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 公共标签 */}
            {row.meta_tags.length > 0 && (
              <div className="flex flex-col gap-1">
                <div className="text-sm font-medium text-ink">
                  公共标签（{row.meta_tags.length}）
                </div>
                <div className="flex flex-wrap gap-1">
                  {row.meta_tags.map((tag) => {
                    const key = `m:${tag}`;
                    return (
                      <CopyableTag
                        key={key}
                        variant="meta"
                        size="sm"
                        copied={copiedKey === key}
                        onCopy={() => void copy(key, tag, popupRef.current)}
                        title={`点击复制 · ${tag}`}
                      >
                        {tag}
                      </CopyableTag>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 用户标签 */}
            {row.tags.length > 0 && (
              <div className="flex flex-col gap-1">
                <div className="text-sm font-medium text-ink">标签（{row.tags.length}）</div>
                <div className="flex flex-wrap gap-1">
                  {row.tags.map((tag) => {
                    const key = `t:${tag.name}`;
                    return (
                      <CopyableTag
                        key={key}
                        variant="user"
                        size="sm"
                        copied={copiedKey === key}
                        onCopy={() => void copy(key, tag.name, popupRef.current)}
                        title={`点击复制 · ${tag.name}`}
                      >
                        {tag.name}{" "}
                        <span className="text-ink-subtle">{tag.count.toLocaleString()}</span>
                      </CopyableTag>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
