import { FIELD_NAMES, FIELDS, SCALAR_FIELD_NAMES } from "../../query/index.ts";

export const INPUT_CLASS =
  "h-8 field-sizing-content rounded border border-line bg-surface-1 px-2.5 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

export const BOOLEAN_OPTIONS = [
  { value: "true", label: "是" },
  { value: "false", label: "否" },
] as const;

export const FIELD_OPTIONS = FIELD_NAMES.map((key) => ({
  value: key,
  label: FIELDS[key].label,
}));

export const SCALAR_FIELD_OPTIONS = SCALAR_FIELD_NAMES.map((key) => ({
  value: key,
  label: FIELDS[key].label,
}));
