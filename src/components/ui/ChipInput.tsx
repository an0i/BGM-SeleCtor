import { useState, type KeyboardEvent } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { X } from "@phosphor-icons/react";
import { TagSuggestInput } from "./TagSuggestInput.tsx";
import type { TagSuggestionPage } from "../../tagSuggestions.ts";

interface ChipInputProps {
  value: string;
  onValueChange: (nextValue: string) => void;
  inputType?: "text" | "number";
  fetchSuggestions?: (query: string, page: number) => Promise<TagSuggestionPage>;
  placeholder?: string;
  ariaLabel?: string;
}

function parseChips(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function ChipInput({
  value,
  onValueChange,
  inputType = "text",
  fetchSuggestions,
  placeholder = "输入后按回车",
  ariaLabel,
}: ChipInputProps) {
  const [draft, setDraft] = useState("");
  const chips = parseChips(value);

  const commitDraft = (rawInput: string) => {
    const incoming = parseChips(rawInput);
    if (incoming.length === 0) {
      setDraft("");
      return;
    }
    const next = [...chips];
    for (const item of incoming) {
      if (inputType === "number" && !Number.isFinite(Number(item))) {
        continue;
      }
      if (!next.includes(item)) {
        next.push(item);
      }
    }
    onValueChange(next.join(", "));
    setDraft("");
  };

  const handleRemove = (target: string) => {
    onValueChange(chips.filter((item) => item !== target).join(", "));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === "，") {
      e.preventDefault();
      commitDraft(draft);
    } else if (e.key === "Backspace" && draft === "" && chips.length > 0) {
      e.preventDefault();
      onValueChange(chips.slice(0, -1).join(", "));
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-1">
      {chips.map((chip) => (
        <Button
          key={chip}
          type="button"
          onClick={() => handleRemove(chip)}
          aria-label={`移除 ${chip}`}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <span>{chip}</span>
          <X size={13} className="text-ink-subtle" />
        </Button>
      ))}
      {fetchSuggestions ? (
        <TagSuggestInput
          ariaLabel={ariaLabel}
          placeholder={placeholder}
          value={draft}
          fetchSuggestions={async (query, page) => {
            const res = await fetchSuggestions(query, page);
            return {
              ...res,
              items: res.items.filter((item) => !chips.includes(item.name)),
            };
          }}
          onSelectSuggestion={(name) => commitDraft(name)}
          onValueChange={(nextDraft) => {
            if (nextDraft.includes(",") || nextDraft.includes("，")) {
              commitDraft(nextDraft);
            } else {
              setDraft(nextDraft);
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            if (draft.trim()) {
              commitDraft(draft);
            }
          }}
        />
      ) : (
        <Input
          aria-label={ariaLabel}
          type={inputType}
          placeholder={placeholder}
          value={draft}
          onValueChange={(nextDraft) => {
            if (nextDraft.includes(",") || nextDraft.includes("，")) {
              commitDraft(nextDraft);
            } else {
              setDraft(nextDraft);
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            if (draft.trim()) {
              commitDraft(draft);
            }
          }}
          className={`h-8 field-sizing-content rounded border border-line bg-surface-1 px-2.5 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
            inputType === "number" ? "min-w-36" : "min-w-32"
          }`}
        />
      )}
    </div>
  );
}
