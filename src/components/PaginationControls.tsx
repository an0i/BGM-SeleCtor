import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { ArrowsCounterClockwise, X } from "@phosphor-icons/react";

interface PaginationControlsProps {
  limit: number | null;
  offset: number | null;
  onLimitChange: (limit: number | null) => void;
  onOffsetChange: (offset: number | null) => void;
}

const INPUT_CLASS =
  "h-8 field-sizing-content min-w-24 rounded border border-line bg-surface-1 px-2.5 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

const ACTION_BTN_CLASS =
  "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-control-hover hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

export function PaginationControls({
  limit,
  offset,
  onLimitChange,
  onOffsetChange,
}: PaginationControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="inline-flex items-center gap-1.5">
        <label className="inline-flex items-center gap-1.5">
          <span className="text-sm text-ink-muted">返回条数</span>
          <Input
            aria-label="LIMIT"
            type="number"
            min={0}
            placeholder="不限"
            value={limit === null ? "" : String(limit)}
            onValueChange={(raw) => {
              if (raw.trim() === "") {
                onLimitChange(null);
                return;
              }
              const parsed = Number(raw);
              if (Number.isFinite(parsed)) {
                onLimitChange(Math.max(0, Math.floor(parsed)));
              }
            }}
            className={INPUT_CLASS}
          />
        </label>
        <Button
          type="button"
          onClick={() => onLimitChange(null)}
          aria-label="清空返回条数"
          className={ACTION_BTN_CLASS}
        >
          <X size={15} />
        </Button>
      </div>

      <div className="inline-flex items-center gap-1.5">
        <label className="inline-flex items-center gap-1.5">
          <span className="text-sm text-ink-muted">跳过条数</span>
          <Input
            aria-label="OFFSET"
            type="number"
            min={0}
            placeholder="0"
            value={offset === null || offset === 0 ? "" : String(offset)}
            onValueChange={(raw) => {
              if (raw.trim() === "") {
                onOffsetChange(null);
                return;
              }
              const parsed = Number(raw);
              if (Number.isFinite(parsed)) {
                const next = Math.max(0, Math.floor(parsed));
                onOffsetChange(next === 0 ? null : next);
              }
            }}
            className={INPUT_CLASS}
          />
        </label>
        <Button
          type="button"
          onClick={() => onOffsetChange(null)}
          aria-label="重置跳过条数"
          className={ACTION_BTN_CLASS}
        >
          <ArrowsCounterClockwise size={15} />
        </Button>
      </div>
    </div>
  );
}
