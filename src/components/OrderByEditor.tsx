import { Button } from "@base-ui/react/button";
import { ArrowDown, ArrowUp, Eye, EyeSlash, Plus, Trash } from "@phosphor-icons/react";
import { BaseSelect } from "./ui/BaseSelect.tsx";
import { SegmentedControl } from "./ui/SegmentedControl.tsx";
import {
  NULLABLE_FIELDS,
  createDefaultOrderByItem,
  type EditorOrderByItem,
} from "../editorState.ts";
import {
  FIELDS,
  SCALAR_FIELD_NAMES,
  type NullsOrder,
  type ScalarFieldName,
  type SortDirection,
} from "../query/index.ts";

interface OrderByEditorProps {
  items: ReadonlyArray<EditorOrderByItem>;
  onChange: (nextItems: EditorOrderByItem[]) => void;
  addLabel?: string;
}

const SORTABLE_FIELD_OPTIONS = SCALAR_FIELD_NAMES.map((key) => ({
  value: key,
  label: FIELDS[key].label,
}));

const DIRECTION_OPTIONS: ReadonlyArray<{ value: SortDirection; label: string }> = [
  { value: "desc", label: "降序" },
  { value: "asc", label: "升序" },
];

const NULLS_OPTIONS: ReadonlyArray<{ value: NullsOrder | ""; label: string }> = [
  { value: "", label: "默认" },
  { value: "last", label: "空值置后" },
  { value: "first", label: "空值置前" },
];

export function OrderByEditor({
  items,
  onChange,
  addLabel = "排序字段",
}: OrderByEditorProps) {
  const handleAdd = () => {
    onChange([...items, { ...createDefaultOrderByItem(), disabled: true }]);
  };

  const handleUpdate = (index: number, patch: Partial<EditorOrderByItem>) => {
    onChange(items.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  };

  const handleRemove = (index: number) => {
    onChange(items.filter((_, idx) => idx !== index));
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-1.5">
      {items.length > 0 && (
        <div className="flex flex-col gap-1">
          {items.map((item, index) => {
            const isNullable = NULLABLE_FIELDS.has(item.field);
            const isDisabled = Boolean(item.disabled);
            return (
              <div key={item.id} className="flex flex-wrap items-center gap-1.5">
                <div
                  className={`inline-flex flex-wrap items-center gap-1.5 ${isDisabled ? "opacity-45" : ""}`}
                >
                  <BaseSelect<ScalarFieldName>
                    ariaLabel="排序字段"
                    variant="muted"
                    value={item.field}
                    options={SORTABLE_FIELD_OPTIONS}
                    onValueChange={(field) =>
                      handleUpdate(index, {
                        field,
                        nulls: NULLABLE_FIELDS.has(field) ? item.nulls : "",
                      })
                    }
                  />
                  <SegmentedControl<SortDirection>
                    ariaLabel="排序方向"
                    value={item.direction}
                    options={DIRECTION_OPTIONS}
                    onValueChange={(direction) => handleUpdate(index, { direction })}
                  />
                  {isNullable && (
                    <SegmentedControl<NullsOrder | "">
                      ariaLabel="空值排序"
                      value={item.nulls}
                      options={NULLS_OPTIONS}
                      onValueChange={(nulls) => handleUpdate(index, { nulls })}
                    />
                  )}
                </div>
                <Button
                  type="button"
                  disabled={index === 0}
                  onClick={() => handleMove(index, -1)}
                  aria-label="上移"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ArrowUp size={15} />
                </Button>
                <Button
                  type="button"
                  disabled={index === items.length - 1}
                  onClick={() => handleMove(index, 1)}
                  aria-label="下移"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ArrowDown size={15} />
                </Button>
                <Button
                  type="button"
                  onClick={() =>
                    handleUpdate(index, { disabled: isDisabled ? undefined : true })
                  }
                  aria-pressed={isDisabled}
                  aria-label={isDisabled ? "恢复启用排序" : "临时禁用排序"}
                  title={isDisabled ? "已禁用，点击启用" : "临时禁用"}
                  className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
                    isDisabled
                      ? "bg-surface-2 text-ink-muted hover:bg-surface-3 hover:text-ink"
                      : "text-ink-subtle hover:bg-control-hover hover:text-ink"
                  }`}
                >
                  {isDisabled ? <EyeSlash size={15} /> : <Eye size={15} />}
                </Button>
                <Button
                  type="button"
                  onClick={() => handleRemove(index)}
                  aria-label="删除排序"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-danger/10 hover:text-danger"
                >
                  <Trash size={15} />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          onClick={handleAdd}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <Plus size={15} />
          <span>{addLabel}</span>
        </Button>
      </div>
    </div>
  );
}
