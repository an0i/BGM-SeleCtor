import { CaretDown } from "@phosphor-icons/react";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

export interface SelectOptionGroup<T extends string = string> {
  label: string;
  options: ReadonlyArray<SelectOption<T>>;
}

interface BaseSelectProps<T extends string = string> {
  value: T;
  options?: ReadonlyArray<SelectOption<T>>;
  groups?: ReadonlyArray<SelectOptionGroup<T>>;
  onValueChange: (value: T) => void;
  ariaLabel?: string;
  placeholder?: string;
  variant?: "default" | "muted";
  className?: string;
}

export function BaseSelect<T extends string = string>({
  value,
  options,
  groups,
  onValueChange,
  ariaLabel,
  placeholder,
  variant = "default",
  className = "",
}: BaseSelectProps<T>) {
  const variantClass =
    variant === "muted"
      ? "bg-surface-2 hover:bg-surface-3"
      : "border border-line bg-surface-1 hover:bg-control-hover";

  return (
    <div className="relative inline-flex items-center">
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onValueChange(e.target.value as T)}
        className={`h-8 cursor-pointer appearance-none rounded py-0 pr-7 pl-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${variantClass} ${className}`}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {groups
          ? groups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            ))
          : options?.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
      </select>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-2 flex items-center text-ink-subtle"
      >
        <CaretDown size={14} />
      </span>
    </div>
  );
}
