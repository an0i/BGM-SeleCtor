import { Button } from "@base-ui/react/button";
import { Eye, EyeSlash, Trash } from "./icons.ts";

interface ToggleDisableButtonProps {
  disabled: boolean;
  onToggle: () => void;
  ariaLabel: string;
  showLabel?: boolean;
}

export function ToggleDisableButton({
  disabled,
  onToggle,
  ariaLabel,
  showLabel = false,
}: ToggleDisableButtonProps) {
  return (
    <Button
      type="button"
      onClick={onToggle}
      aria-pressed={disabled}
      aria-label={ariaLabel}
      title={disabled ? "已禁用，点击启用" : "临时禁用"}
      className={`inline-flex h-8 cursor-pointer items-center justify-center rounded focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
        showLabel ? "gap-1 px-2 text-sm" : "w-8"
      } ${
        disabled
          ? "bg-surface-2 text-ink-muted hover:bg-surface-3 hover:text-ink"
          : "text-ink-subtle hover:bg-control-hover hover:text-ink"
      }`}
    >
      {disabled ? <EyeSlash size={15} /> : <Eye size={15} />}
      {showLabel && <span>{disabled ? "已禁用" : "禁用"}</span>}
    </Button>
  );
}

interface RemoveIconButtonProps {
  onClick: () => void;
  ariaLabel: string;
}

export function RemoveIconButton({ onClick, ariaLabel }: RemoveIconButtonProps) {
  return (
    <Button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-danger/10 hover:text-danger focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
    >
      <Trash size={15} />
    </Button>
  );
}
