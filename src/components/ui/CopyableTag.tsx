import type { ReactNode } from "react";
import { Check } from "./icons.ts";

interface CopyableTagProps {
  copied: boolean;
  onCopy: () => void;
  title: string;
  variant: "meta" | "user";
  size?: "xs" | "sm";
  children: ReactNode;
}

export function CopyableTag({
  copied,
  onCopy,
  title,
  variant,
  size = "xs",
  children,
}: CopyableTagProps) {
  const colorClass =
    variant === "meta"
      ? "bg-blue-100/80 text-focus hover:bg-blue-200/70"
      : "bg-surface-2 text-ink-muted hover:bg-surface-3";
  const textClass = size === "sm" ? "text-sm" : "text-xs";

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onCopy();
      }}
      title={title}
      className={`relative cursor-pointer rounded px-1.5 py-1 leading-none focus-visible:outline-2 focus-visible:outline-focus ${textClass} ${colorClass}`}
    >
      <span className={copied ? "invisible" : ""}>{children}</span>
      {copied && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Check size={12} />
        </span>
      )}
    </button>
  );
}
