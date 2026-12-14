import { useState, type ReactNode } from "react";
import { Button } from "@base-ui/react/button";
import { Checkbox } from "@base-ui/react/checkbox";
import { Check, FolderPlus, Trash } from "./ui/icons.ts";
import { BaseSelect, type SelectOption } from "./ui/BaseSelect.tsx";
import { ToggleDisableButton } from "./ui/EditorPrimitives.tsx";
import { SegmentedControl } from "./ui/SegmentedControl.tsx";
import {
  createDefaultGroup,
  type EditorConditionGroup,
  type EditorConditionNode,
} from "../editorState.ts";
import type { Logic } from "../query/index.ts";

interface ConditionGroupEditorProps<TCondition extends { id: string; kind: "condition" }> {
  group: EditorConditionGroup<TCondition>;
  onChange: (nextGroup: EditorConditionGroup<TCondition>) => void;
  onRemove?: () => void;
  addConditionOptions: ReadonlyArray<SelectOption<string>>;
  addConditionLabel?: string;
  createCondition: (selected: string) => TCondition;
  renderCondition: (
    condition: TCondition,
    onUpdate: (nextCondition: TCondition) => void,
    onRemove: () => void,
  ) => ReactNode;
  depth?: number;
  title?: string;
}

const LOGIC_OPTIONS: ReadonlyArray<{ value: Logic; label: string }> = [
  { value: "and", label: "且" },
  { value: "or", label: "或" },
];

function getGroupAccentClass(logic: Logic, not: boolean, disabled?: boolean): string {
  if (disabled) return "bg-line";
  if (not) return "bg-danger-bright";
  return logic === "or" ? "bg-tertiary-bright" : "bg-focus-bright";
}

export function ConditionGroupEditor<TCondition extends { id: string; kind: "condition" }>({
  group,
  onChange,
  onRemove,
  addConditionOptions,
  addConditionLabel = "+ 添加条件",
  createCondition,
  renderCondition,
  depth = 0,
  title,
}: ConditionGroupEditorProps<TCondition>) {
  const [deleteHovered, setDeleteHovered] = useState(false);

  const containerClass =
    depth === 0
      ? ""
      : `relative rounded border py-2 pr-2 pl-3.5 ${
          deleteHovered ? "border-danger/50 bg-danger/5" : "border-line/60 bg-canvas/40"
        }`;

  const handleAddCondition = (selected: string) => {
    if (!selected) return;
    onChange({
      ...group,
      items: [...group.items, createCondition(selected)],
    });
  };

  const handleAddGroup = () => {
    const nextLogic: Logic = group.logic === "and" ? "or" : "and";
    onChange({
      ...group,
      items: [...group.items, createDefaultGroup<TCondition>(nextLogic)],
    });
  };

  const handleUpdateChild = (index: number, nextChild: EditorConditionNode<TCondition>) => {
    onChange({
      ...group,
      items: group.items.map((child, idx) => (idx === index ? nextChild : child)),
    });
  };

  const handleRemoveChild = (index: number) => {
    onChange({
      ...group,
      items: group.items.filter((_, idx) => idx !== index),
    });
  };

  return (
    <div className={containerClass}>
      {depth > 0 && (
        <span
          aria-hidden="true"
          className={`absolute top-1.5 bottom-1.5 left-1 w-1 rounded-full ${
            deleteHovered
              ? "bg-danger-bright"
              : getGroupAccentClass(group.logic, group.not, group.disabled)
          }`}
        />
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {title && (
          <span
            className={`mr-1 text-sm font-medium ${group.disabled ? "text-ink-subtle line-through" : "text-ink"}`}
          >
            {title}
          </span>
        )}

        <div
          className={`inline-flex flex-wrap items-center gap-1.5 ${group.disabled ? "opacity-45" : ""}`}
        >
          <SegmentedControl
            ariaLabel="逻辑连接符"
            value={group.logic}
            options={LOGIC_OPTIONS}
            onValueChange={(logic) => onChange({ ...group, logic })}
          />

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded px-2 text-sm text-ink-muted hover:bg-control-hover select-none">
            <Checkbox.Root
              checked={group.not}
              onCheckedChange={(not) => onChange({ ...group, not })}
              className="flex h-4 w-4 items-center justify-center rounded border border-line bg-surface-1 text-focus focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus data-[checked]:border-focus data-[checked]:bg-focus data-[checked]:text-white"
            >
              <Checkbox.Indicator className="flex items-center justify-center">
                <Check size={12} />
              </Checkbox.Indicator>
            </Checkbox.Root>
            <span>取反</span>
          </label>
        </div>

        <ToggleDisableButton
          disabled={Boolean(group.disabled)}
          showLabel
          ariaLabel={group.disabled ? "恢复启用条件组" : "临时禁用条件组"}
          onToggle={() => onChange({ ...group, disabled: group.disabled ? undefined : true })}
        />

        {depth > 0 && onRemove && (
          <Button
            type="button"
            onClick={onRemove}
            onMouseEnter={() => setDeleteHovered(true)}
            onMouseLeave={() => setDeleteHovered(false)}
            aria-label="删除条件组"
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded px-2.5 text-sm text-ink-subtle hover:bg-danger/10 hover:text-danger focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <Trash size={15} />
            <span>删组</span>
          </Button>
        )}
      </div>

      {group.items.length > 0 && (
        <div className={`mt-1.5 flex flex-col gap-1 ${group.disabled ? "opacity-45" : ""}`}>
          {group.items.map((child, index) => (
            <div key={child.id}>
              {child.kind === "group" ? (
                <ConditionGroupEditor
                  group={child}
                  depth={depth + 1}
                  onChange={(nextSubGroup) => handleUpdateChild(index, nextSubGroup)}
                  onRemove={() => handleRemoveChild(index)}
                  addConditionOptions={addConditionOptions}
                  addConditionLabel={addConditionLabel}
                  createCondition={createCondition}
                  renderCondition={renderCondition}
                />
              ) : (
                renderCondition(
                  child,
                  (nextCond) => handleUpdateChild(index, nextCond),
                  () => handleRemoveChild(index),
                )
              )}
            </div>
          ))}
        </div>
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <BaseSelect
          ariaLabel={addConditionLabel}
          value=""
          placeholder={addConditionLabel}
          options={addConditionOptions}
          onValueChange={handleAddCondition}
          className="text-ink-muted"
        />

        <Button
          type="button"
          onClick={handleAddGroup}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <FolderPlus size={15} />
          <span>条件组</span>
        </Button>
      </div>
    </div>
  );
}
