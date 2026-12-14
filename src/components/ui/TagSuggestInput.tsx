import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Input } from "@base-ui/react/input";
import { CaretLeft, CaretRight } from "./icons.ts";
import { INPUT_CLASS } from "./editorOptions.ts";
import type { TagSuggestion, TagSuggestionPage } from "../../tagSuggestions.ts";

interface TagSuggestInputProps {
  value: string;
  onValueChange: (value: string) => void;
  onSelectSuggestion?: (name: string) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  fetchSuggestions: (
    query: string,
    page: number,
    excludeNames?: ReadonlyArray<string>,
  ) => Promise<TagSuggestionPage>;
  excludeNames?: ReadonlyArray<string>;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export function TagSuggestInput({
  value,
  onValueChange,
  onSelectSuggestion,
  onKeyDown,
  onBlur,
  fetchSuggestions,
  excludeNames,
  placeholder = "输入标签",
  ariaLabel,
  className = "",
}: TagSuggestInputProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [loadedPage, setLoadedPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [suggestions, setSuggestions] = useState<TagSuggestion[]>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const requestIdRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
        onBlur?.();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open, onBlur]);

  useEffect(() => {
    if (!open) return;

    const currentId = ++requestIdRef.current;
    const timer = setTimeout(() => {
      setLoading(true);
      fetchSuggestions(value, page, excludeNames)
        .then((res) => {
          if (requestIdRef.current !== currentId) return;
          setSuggestions(res.items);
          setTotal(res.total);
          setPageSize(res.pageSize);
          setLoadedPage(res.page);
          setHighlightedIndex(-1);
          if (listRef.current) {
            listRef.current.scrollTop = 0;
          }
        })
        .catch(() => {
          if (requestIdRef.current !== currentId) return;
          setSuggestions([]);
          setTotal(0);
        })
        .finally(() => {
          if (requestIdRef.current === currentId) {
            setLoading(false);
          }
        });
    }, 150);

    return () => clearTimeout(timer);
  }, [open, value, page, excludeNames, fetchSuggestions]);

  const handleSelect = (name: string) => {
    if (onSelectSuggestion) {
      onSelectSuggestion(name);
    } else {
      onValueChange(name);
    }
    setOpen(false);
    setHighlightedIndex(-1);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (open && suggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key === "Enter" && highlightedIndex >= 0 && suggestions[highlightedIndex]) {
        e.preventDefault();
        handleSelect(suggestions[highlightedIndex].name);
        return;
      }
    }
    onKeyDown?.(e);
  };

  return (
    <div
      ref={containerRef}
      onBlur={(e) => {
        const nextTarget = e.relatedTarget as Node | null;
        if (nextTarget && !containerRef.current?.contains(nextTarget)) {
          setOpen(false);
          onBlur?.();
        }
      }}
      className="relative inline-flex"
    >
      <Input
        ref={inputRef}
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onFocus={() => setOpen(true)}
        onValueChange={(nextValue) => {
          setOpen(true);
          setPage(1);
          onValueChange(nextValue);
        }}
        onKeyDown={handleKeyDown}
        className={`${INPUT_CLASS} min-w-32 ${className}`}
      />

      {open && (loading || suggestions.length > 0) && (
        <div
          role="listbox"
          className="absolute top-full left-0 z-50 mt-1 flex min-w-60 flex-col rounded border border-line bg-surface-1 p-1 text-sm text-ink"
        >
          <div ref={listRef} className="max-h-52 overflow-y-auto overscroll-contain">
            {loading && suggestions.length === 0 ? (
              <div className="px-2 py-1 text-ink-subtle">加载标签中…</div>
            ) : (
              suggestions.map((item, idx) => (
                <button
                  key={item.name}
                  type="button"
                  role="option"
                  aria-selected={idx === highlightedIndex}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(item.name);
                  }}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded px-2 py-1 text-left text-sm ${
                    idx === highlightedIndex
                      ? "bg-surface-2 text-ink"
                      : "text-ink hover:bg-surface-2"
                  }`}
                >
                  <span className="truncate">{item.name}</span>
                  <span className="shrink-0 text-ink-subtle">{item.count.toLocaleString()}</span>
                </button>
              ))
            )}
          </div>

          {total > pageSize && (
            <div className="mt-1 flex items-center justify-between gap-2 border-t border-line/60 px-1 pt-1 text-xs text-ink-muted whitespace-nowrap">
              <span className="text-ink-subtle">
                {loading
                  ? "加载中…"
                  : `${loadedPage} / ${totalPages} 页（共 ${total.toLocaleString()}）`}
              </span>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  disabled={loadedPage <= 1 || loading}
                  aria-label="上一页"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (loadedPage > 1 && !loading) setPage(loadedPage - 1);
                  }}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <CaretLeft size={14} />
                </button>
                <button
                  type="button"
                  disabled={loadedPage >= totalPages || loading}
                  aria-label="下一页"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (loadedPage < totalPages && !loading) setPage(loadedPage + 1);
                  }}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <CaretRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
