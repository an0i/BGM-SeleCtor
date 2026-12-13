import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Check } from "@phosphor-icons/react";
import type { SelectOption } from "./BaseSelect.tsx";

interface MultiEnumControlProps<T extends string = string> {
  value: ReadonlyArray<T>;
  options: ReadonlyArray<SelectOption<T>>;
  onValueChange: (value: T[]) => void;
  ariaLabel?: string;
}

export function MultiEnumControl<T extends string = string>({
  value,
  options,
  onValueChange,
  ariaLabel,
}: MultiEnumControlProps<T>) {
  return (
    <ToggleGroup
      multiple
      aria-label={ariaLabel}
      value={value}
      onValueChange={(nextValue) => onValueChange(nextValue as T[])}
      className="inline-flex flex-wrap items-center gap-1"
    >
      {options.map((opt) => {
        const selected = value.includes(opt.value);
        return (
          <Toggle
            key={opt.value}
            value={opt.value}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-surface-1 px-2.5 text-sm text-ink-muted hover:bg-control-hover hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus data-[pressed]:border-focus data-[pressed]:bg-focus/10 data-[pressed]:font-medium data-[pressed]:text-focus select-none whitespace-nowrap"
          >
            {selected && <Check size={13} />}
            <span>{opt.label}</span>
          </Toggle>
        );
      })}
    </ToggleGroup>
  );
}
