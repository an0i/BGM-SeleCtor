import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { X } from "./ui/icons.ts";
import { BaseSelect } from "./ui/BaseSelect.tsx";
import { ChipInput } from "./ui/ChipInput.tsx";
import { BOOLEAN_OPTIONS, FIELD_OPTIONS, INPUT_CLASS } from "./ui/editorOptions.ts";
import { RemoveIconButton, ToggleDisableButton } from "./ui/EditorPrimitives.tsx";
import { MultiEnumControl } from "./ui/MultiEnumControl.tsx";
import { SegmentedControl } from "./ui/SegmentedControl.tsx";
import { TagSuggestInput } from "./ui/TagSuggestInput.tsx";
import { searchMetaTagSuggestions, searchTagSuggestions } from "../tagSuggestions.ts";
import {
  applyOperatorTransition,
  getDefaultOpForField,
  getDefaultValueForField,
  getOperatorsForField,
  type EditorWhereCondition,
} from "../editorState.ts";
import {
  ARRAY_OPS,
  FIELDS,
  NULLARY_OPS,
  SUBJECT_SUB_TYPE_GROUPS,
  SUBJECT_TYPE_OPTIONS,
  type FieldName,
  type Operator,
} from "../query/index.ts";

interface WhereConditionRowProps {
  condition: EditorWhereCondition;
  onChange: (nextCondition: EditorWhereCondition) => void;
  onRemove: () => void;
}

export function WhereConditionRow({ condition, onChange, onRemove }: WhereConditionRowProps) {
  const fieldDef = FIELDS[condition.field];
  const operatorOptions = getOperatorsForField(condition.field, condition.op);
  const selectedValues = condition.values ?? [];

  const handleFieldChange = (nextField: FieldName) => {
    const nextOp = getDefaultOpForField(nextField);
    const defaultVal = getDefaultValueForField(nextField);
    onChange({
      ...condition,
      field: nextField,
      op: nextOp,
      value: ARRAY_OPS.has(nextOp) ? "" : defaultVal,
      valueEnd: undefined,
      values: ARRAY_OPS.has(nextOp) ? (defaultVal ? [defaultVal] : []) : undefined,
    });
  };

  const handleOperatorChange = (nextOp: Operator) => {
    const fallback =
      condition.field === "type" || condition.field === "sub_type"
        ? getDefaultValueForField(condition.field)
        : undefined;
    onChange(applyOperatorTransition(condition, nextOp, fallback));
  };

  const isNullary = NULLARY_OPS.has(condition.op);
  const isSubjectTypeEnum =
    condition.field === "type" &&
    (condition.op === "=" ||
      condition.op === "!=" ||
      condition.op === "in" ||
      condition.op === "not_in");
  const isSubTypeEnum =
    condition.field === "sub_type" &&
    (condition.op === "=" ||
      condition.op === "!=" ||
      condition.op === "in" ||
      condition.op === "not_in");
  const isSingleTagSuggest =
    (condition.field === "tags" || condition.field === "meta_tags") &&
    (condition.op === "has" || condition.op === "not_has");
  const isChipListInput = !isSubjectTypeEnum && !isSubTypeEnum && ARRAY_OPS.has(condition.op);

  const availableSubTypeGroups = isSubTypeEnum
    ? SUBJECT_SUB_TYPE_GROUPS.map((group) => ({
        label: group.label,
        options: group.options.filter((opt) => !selectedValues.includes(opt.value)),
      })).filter((group) => group.options.length > 0)
    : [];

  const tagFetcher =
    condition.field === "meta_tags"
      ? searchMetaTagSuggestions
      : condition.field === "tags"
        ? searchTagSuggestions
        : undefined;

  const inputType =
    fieldDef.type === "date"
      ? "date"
      : fieldDef.type === "number" && !isChipListInput
        ? "number"
        : "text";

  const sizedInputClass =
    inputType === "number"
      ? `${INPUT_CLASS} min-w-24`
      : inputType === "text"
        ? `${INPUT_CLASS} min-w-36`
        : INPUT_CLASS;

  const hideOperator = fieldDef.type === "boolean" && condition.op === "=";
  const isDisabled = Boolean(condition.disabled);

  return (
    <div className="flex flex-wrap items-center gap-1.5 py-0.5">
      <div
        className={`inline-flex flex-wrap items-center gap-1.5 ${isDisabled ? "opacity-45" : ""}`}
      >
        <BaseSelect<FieldName>
          ariaLabel="筛选字段"
          variant="muted"
          value={condition.field}
          options={FIELD_OPTIONS}
          onValueChange={handleFieldChange}
        />

        {!hideOperator && (
          <BaseSelect<Operator>
            ariaLabel="筛选操作符"
            variant="muted"
            value={condition.op}
            options={operatorOptions}
            onValueChange={handleOperatorChange}
          />
        )}

        {!isNullary && fieldDef.type === "boolean" && (
          <SegmentedControl
            ariaLabel="布尔值"
            value={condition.value === "true" ? "true" : "false"}
            options={BOOLEAN_OPTIONS}
            onValueChange={(value) => onChange({ ...condition, value })}
          />
        )}

        {!isNullary && isSubjectTypeEnum && (condition.op === "=" || condition.op === "!=") && (
          <SegmentedControl
            ariaLabel="条目类型值"
            value={condition.value}
            options={SUBJECT_TYPE_OPTIONS}
            onValueChange={(value) => onChange({ ...condition, value })}
          />
        )}

        {!isNullary &&
          isSubjectTypeEnum &&
          (condition.op === "in" || condition.op === "not_in") && (
            <MultiEnumControl
              ariaLabel="条目类型多选"
              value={selectedValues}
              options={SUBJECT_TYPE_OPTIONS}
              onValueChange={(values) => onChange({ ...condition, values })}
            />
          )}

        {!isNullary && isSubTypeEnum && (condition.op === "=" || condition.op === "!=") && (
          <BaseSelect<string>
            ariaLabel="细分类型值"
            value={condition.value}
            groups={SUBJECT_SUB_TYPE_GROUPS}
            onValueChange={(value) => onChange({ ...condition, value })}
          />
        )}

        {!isNullary && isSubTypeEnum && (condition.op === "in" || condition.op === "not_in") && (
          <div className="inline-flex flex-wrap items-center gap-1">
            {selectedValues.map((subType) => (
              <Button
                key={subType}
                type="button"
                onClick={() =>
                  onChange({
                    ...condition,
                    values: selectedValues.filter((item) => item !== subType),
                  })
                }
                aria-label={`移除 ${subType}`}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                <span>{subType}</span>
                <X size={13} className="text-ink-subtle" />
              </Button>
            ))}
            {availableSubTypeGroups.length > 0 && (
              <BaseSelect<string>
                ariaLabel="添加细分类型"
                value=""
                placeholder="+ 添加细分类型"
                groups={availableSubTypeGroups}
                onValueChange={(next) => {
                  if (!next || selectedValues.includes(next)) return;
                  onChange({ ...condition, values: [...selectedValues, next] });
                }}
                className="text-ink-muted"
              />
            )}
          </div>
        )}

        {!isNullary && condition.op === "between" && (
          <>
            <Input
              aria-label="起始值"
              type={inputType}
              step={condition.field === "score" ? "0.1" : undefined}
              value={condition.value}
              onValueChange={(value) => onChange({ ...condition, value })}
              className={sizedInputClass}
            />
            <span className="text-sm text-ink-subtle">~</span>
            <Input
              aria-label="结束值"
              type={inputType}
              step={condition.field === "score" ? "0.1" : undefined}
              value={condition.valueEnd ?? ""}
              onValueChange={(valueEnd) => onChange({ ...condition, valueEnd })}
              className={sizedInputClass}
            />
          </>
        )}

        {!isNullary && isSingleTagSuggest && tagFetcher && (
          <TagSuggestInput
            ariaLabel="标签输入"
            placeholder="输入标签"
            value={condition.value}
            fetchSuggestions={tagFetcher}
            onValueChange={(value) => onChange({ ...condition, value })}
          />
        )}

        {!isNullary && isChipListInput && (
          <ChipInput
            ariaLabel="多值输入"
            inputType={fieldDef.type === "number" ? "number" : "text"}
            fetchSuggestions={tagFetcher}
            placeholder={
              fieldDef.type === "number"
                ? "输入数字后按回车"
                : tagFetcher
                  ? "输入标签后按回车"
                  : "输入后按回车"
            }
            values={selectedValues}
            onValuesChange={(values) => onChange({ ...condition, values })}
          />
        )}

        {!isNullary &&
          fieldDef.type !== "boolean" &&
          !isSubjectTypeEnum &&
          !isSubTypeEnum &&
          !isSingleTagSuggest &&
          !isChipListInput &&
          condition.op !== "between" && (
            <Input
              aria-label="筛选值"
              type={inputType}
              step={condition.field === "score" ? "0.1" : undefined}
              placeholder="输入值"
              value={condition.value}
              onValueChange={(value) => onChange({ ...condition, value })}
              className={sizedInputClass}
            />
          )}
      </div>

      <ToggleDisableButton
        disabled={isDisabled}
        ariaLabel={isDisabled ? "恢复启用条件" : "临时禁用条件"}
        onToggle={() => onChange({ ...condition, disabled: isDisabled ? undefined : true })}
      />
      <RemoveIconButton onClick={onRemove} ariaLabel="删除条件" />
    </div>
  );
}
