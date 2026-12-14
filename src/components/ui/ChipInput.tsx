import { useState, type KeyboardEvent } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { X } from "./icons.ts";
import { INPUT_CLASS } from "./editorOptions.ts";
import { TagSuggestInput } from "./TagSuggestInput.tsx";
import type { TagSuggestionPage } from "../../tagSuggestions.ts";

interface ChipInputProps {
  values: ReadonlyArray<string>;
  onValuesChange: (nextValues: string[]) => void;
  inputType?: "text" | "number";
  fetchSuggestions?: (
    query: string,
    page: number,
    excludeNames?: ReadonlyArray<string>,
  ) => Promise<TagSuggestionPage>;
  placeholder?: string;
  ariaLabel?: string;
}

export function ChipInput({
  values,
  onValuesChange,
  inputType = "text",
  fetchSuggestions,
  placeholder = "输入后按回车",
  ariaLabel,
}: ChipInputProps) {
  const [draft, setDraft] = useState("");

  const addChip = (rawItem: string) => {
    const trimmed = rawItem.trim();
    if (!trimmed) {
      setDraft("");
      return;
    }
    if (inputType === "number" && !Number.isFinite(Number(trimmed))) {
      setDraft("");
      return;
    }
    if (!values.includes(trimmed)) {
      onValuesChange([...values, trimmed]);
    }
    setDraft("");
  };

  const handleRemove = (target: string) => {
    onValuesChange(values.filter((item) => item !== target));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addChip(draft);
    } else if (e.key === "Backspace" && draft === "" && values.length > 0) {
      e.preventDefault();
      onValuesChange(values.slice(0, -1));
    }
  };

  const handleBlur = () => {
    if (draft.trim()) {
      addChip(draft);
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-1">
      {values.map((chip) => (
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
          fetchSuggestions={fetchSuggestions}
          excludeNames={values}
          onSelectSuggestion={addChip}
          onValueChange={setDraft}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
        />
      ) : (
        <Input
          aria-label={ariaLabel}
          type={inputType}
          placeholder={placeholder}
          value={draft}
          onValueChange={setDraft}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          className={`${INPUT_CLASS} ${inputType === "number" ? "min-w-36" : "min-w-32"}`}
        />
      )}
    </div>
  );
}
