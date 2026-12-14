import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { Eye, EyeSlash, Trash, X } from "./ui/icons.ts";
import { BaseSelect } from "./ui/BaseSelect.tsx";
import { ChipInput } from "./ui/ChipInput.tsx";
import { SegmentedControl } from "./ui/SegmentedControl.tsx";
import { OrderByEditor } from "./OrderByEditor.tsx";
import {
  ARRAY_OPS,
  NULLARY_OPS,
  WINDOW_FN_MAP,
  WINDOW_FN_OPTIONS,
  getDefaultValueForType,
  getOperatorsForWindowType,
  type EditorQualifyCondition,
} from "../editorState.ts";
import {
  FIELDS,
  SCALAR_FIELD_NAMES,
  getWindowResultType,
  type Operator,
  type ScalarFieldName,
  type WindowFn,
} from "../query/index.ts";

interface QualifyConditionRowProps {
  condition: EditorQualifyCondition;
  onChange: (nextCondition: EditorQualifyCondition) => void;
  onRemove: () => void;
}

const WINDOW_FUNC_SELECT_OPTIONS = WINDOW_FN_OPTIONS.map((opt) => ({
  value: opt.value,
  label: opt.label,
}));

const PARTITION_FIELD_OPTIONS = SCALAR_FIELD_NAMES.map((key) => ({
  value: key,
  label: FIELDS[key].label,
}));

const NUMERIC_SCALAR_FIELD_OPTIONS = SCALAR_FIELD_NAMES.filter(
  (key) => FIELDS[key].type === "number",
).map((key) => ({
  value: key,
  label: FIELDS[key].label,
}));

const ALL_SCALAR_FIELD_OPTIONS = SCALAR_FIELD_NAMES.map((key) => ({
  value: key,
  label: FIELDS[key].label,
}));

const COUNT_TARGET_OPTIONS: ReadonlyArray<{ value: ScalarFieldName | "*"; label: string }> = [
  { value: "*", label: "全部行" },
  ...ALL_SCALAR_FIELD_OPTIONS,
];

const BOOLEAN_OPTIONS = [
  { value: "true", label: "是" },
  { value: "false", label: "否" },
];

const INPUT_CLASS =
  "h-8 field-sizing-content rounded border border-line bg-surface-1 px-2.5 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

export function QualifyConditionRow({ condition, onChange, onRemove }: QualifyConditionRowProps) {
  const fnMeta = WINDOW_FN_MAP[condition.fn];
  const resultType = getWindowResultType({ fn: condition.fn, field: condition.field });
  const operatorOptions = getOperatorsForWindowType(resultType);
  const availablePartitionOptions = PARTITION_FIELD_OPTIONS.filter(
    (opt) => !condition.partitionBy.includes(opt.value),
  );

  const handleAddPartition = (field: ScalarFieldName | "") => {
    if (!field || condition.partitionBy.includes(field)) return;
    onChange({
      ...condition,
      partitionBy: [...condition.partitionBy, field],
    });
  };

  const handleRemovePartition = (field: ScalarFieldName) => {
    onChange({
      ...condition,
      partitionBy: condition.partitionBy.filter((item) => item !== field),
    });
  };

  const syncAfterWindowChange = (nextFn: WindowFn, nextField: ScalarFieldName | undefined) => {
    const nextResultType = getWindowResultType({ fn: nextFn, field: nextField });
    const nextOps = getOperatorsForWindowType(nextResultType);
    const opStillValid = nextOps.some((opt) => opt.value === condition.op);
    const typeChanged = nextResultType !== resultType;
    onChange({
      ...condition,
      fn: nextFn,
      field: nextField,
      op: opStillValid ? condition.op : nextOps[0].value,
      value: typeChanged ? getDefaultValueForType(nextResultType) : condition.value,
      valueEnd: typeChanged ? undefined : condition.valueEnd,
    });
  };

  const handleFnChange = (nextFn: WindowFn) => {
    const nextMeta = WINDOW_FN_MAP[nextFn];
    let nextField: ScalarFieldName | undefined;
    if (nextMeta.needsField) {
      if (condition.field && (!nextMeta.numericOnly || FIELDS[condition.field].type === "number")) {
        nextField = condition.field;
      } else {
        nextField = "score";
      }
    } else if (nextMeta.optionalField) {
      nextField = condition.field;
    } else {
      nextField = undefined;
    }
    syncAfterWindowChange(nextFn, nextField);
  };

  const handleTargetFieldChange = (selected: ScalarFieldName | "*") => {
    const nextField = selected === "*" ? undefined : selected;
    syncAfterWindowChange(condition.fn, nextField);
  };

  const isNullary = NULLARY_OPS.has(condition.op);
  const isChipListInput = ARRAY_OPS.has(condition.op);
  const inputType =
    resultType === "date"
      ? "date"
      : resultType === "number" && !isChipListInput
        ? "number"
        : "text";

  const targetFieldOptions = fnMeta.optionalField
    ? COUNT_TARGET_OPTIONS
    : fnMeta.numericOnly
      ? NUMERIC_SCALAR_FIELD_OPTIONS
      : ALL_SCALAR_FIELD_OPTIONS;
  const isDisabled = Boolean(condition.disabled);

  return (
    <div className="flex flex-col gap-1.5 rounded border border-line/60 bg-canvas/40 p-2">
      {/* 1. 先定义分组范围 */}
      <div className={`flex flex-wrap items-center gap-1.5 ${isDisabled ? "opacity-45" : ""}`}>
        <span className="text-sm text-ink-muted">分组</span>
        {condition.partitionBy.length === 0 && (
          <span className="text-sm text-ink-subtle">全局（不分组）</span>
        )}
        {condition.partitionBy.map((field) => (
          <Button
            key={field}
            type="button"
            onClick={() => handleRemovePartition(field)}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <span>{FIELDS[field].label}</span>
            <X size={13} className="text-ink-subtle" />
          </Button>
        ))}
        {availablePartitionOptions.length > 0 && (
          <BaseSelect<ScalarFieldName | "">
            ariaLabel="添加分组字段"
            value=""
            placeholder="+ 添加分组字段"
            options={availablePartitionOptions}
            onValueChange={handleAddPartition}
            className="text-ink-muted"
          />
        )}
      </div>

      {/* 2. 再定义组内排序 */}
      <div className={`flex flex-col gap-1 ${isDisabled ? "opacity-45" : ""}`}>
        <span className="text-sm text-ink-muted">组内排序</span>
        <OrderByEditor
          items={condition.orderBy}
          onChange={(orderBy) => onChange({ ...condition, orderBy })}
          addLabel="组内排序"
        />
      </div>

      {/* 3. 最后筛选窗口计算结果 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <div
          className={`inline-flex flex-wrap items-center gap-1.5 ${isDisabled ? "opacity-45" : ""}`}
        >
          <span className="text-sm text-ink-muted">保留</span>
          <BaseSelect<WindowFn>
            ariaLabel="窗口函数"
            variant="muted"
            value={condition.fn}
            options={WINDOW_FUNC_SELECT_OPTIONS}
            onValueChange={handleFnChange}
          />

          {(fnMeta.needsField || fnMeta.optionalField) && (
            <BaseSelect<ScalarFieldName | "*">
              ariaLabel="窗口函数目标列"
              variant="muted"
              value={condition.field ?? (fnMeta.needsField ? "score" : "*")}
              options={targetFieldOptions}
              onValueChange={handleTargetFieldChange}
            />
          )}

          <BaseSelect<Operator>
            ariaLabel="QUALIFY 比较操作符"
            variant="muted"
            value={condition.op}
            options={operatorOptions}
            onValueChange={(op) =>
              onChange({
                ...condition,
                op,
                valueEnd: op === "between" ? (condition.valueEnd ?? condition.value) : undefined,
              })
            }
          />

          {!isNullary && resultType === "boolean" && (
            <SegmentedControl
              ariaLabel="QUALIFY 布尔值"
              value={condition.value === "true" ? "true" : "false"}
              options={BOOLEAN_OPTIONS}
              onValueChange={(value) => onChange({ ...condition, value })}
            />
          )}

          {!isNullary && condition.op === "between" && (
            <>
              <Input
                aria-label="QUALIFY 比较起始值"
                type={inputType}
                step={inputType === "number" ? "any" : undefined}
                value={condition.value}
                onValueChange={(value) => onChange({ ...condition, value })}
                className={inputType === "number" ? `${INPUT_CLASS} min-w-24` : INPUT_CLASS}
              />
              <span className="text-sm text-ink-subtle">~</span>
              <Input
                aria-label="QUALIFY 比较结束值"
                type={inputType}
                step={inputType === "number" ? "any" : undefined}
                value={condition.valueEnd ?? ""}
                onValueChange={(valueEnd) => onChange({ ...condition, valueEnd })}
                className={inputType === "number" ? `${INPUT_CLASS} min-w-24` : INPUT_CLASS}
              />
            </>
          )}

          {!isNullary && isChipListInput && (
            <ChipInput
              ariaLabel="QUALIFY 多值输入"
              inputType={resultType === "number" ? "number" : "text"}
              placeholder={resultType === "number" ? "输入数字后按回车" : "输入后按回车"}
              value={condition.value}
              onValueChange={(value) => onChange({ ...condition, value })}
            />
          )}

          {!isNullary &&
            resultType !== "boolean" &&
            !isChipListInput &&
            condition.op !== "between" && (
              <Input
                aria-label="QUALIFY 比较值"
                type={inputType}
                step={inputType === "number" ? "any" : undefined}
                placeholder="输入值"
                value={condition.value}
                onValueChange={(value) => onChange({ ...condition, value })}
                className={inputType === "number" ? `${INPUT_CLASS} min-w-24` : INPUT_CLASS}
              />
            )}
        </div>

        <Button
          type="button"
          onClick={() => onChange({ ...condition, disabled: isDisabled ? undefined : true })}
          aria-pressed={isDisabled}
          aria-label={isDisabled ? "恢复启用窗口条件" : "临时禁用窗口条件"}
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
          onClick={onRemove}
          aria-label="删除窗口条件"
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-danger/10 hover:text-danger focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <Trash size={15} />
        </Button>
      </div>
    </div>
  );
}
