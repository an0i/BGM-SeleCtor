import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { SelectOption } from "./BaseSelect.tsx";

interface SegmentedControlProps<T extends string = string> {
  value: T;
  options: ReadonlyArray<SelectOption<T>>;
  onValueChange: (value: T) => void;
  ariaLabel?: string;
}

export function SegmentedControl<T extends string = string>({
  value,
  options,
  onValueChange,
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <RadioGroup
      aria-label={ariaLabel}
      value={value}
      onValueChange={(nextValue) => {
        if (nextValue !== null && nextValue !== undefined) {
          onValueChange(nextValue as T);
        }
      }}
      className="inline-flex h-8 items-center gap-0.5 rounded border border-line bg-surface-1 p-0.5"
    >
      {options.map((opt) => (
        <Radio.Root
          key={opt.value}
          value={opt.value}
          className="inline-flex h-full cursor-pointer items-center rounded-[3px] px-2 text-sm text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus data-[checked]:bg-surface-2 data-[checked]:font-medium data-[checked]:text-ink select-none whitespace-nowrap"
        >
          {opt.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
