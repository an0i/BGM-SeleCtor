import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { Eye, EyeSlash, Trash, X } from "./ui/icons.ts";
import { BaseSelect } from "./ui/BaseSelect.tsx";
import { ChipInput } from "./ui/ChipInput.tsx";
import { MultiEnumControl } from "./ui/MultiEnumControl.tsx";
import { SegmentedControl } from "./ui/SegmentedControl.tsx";
import { TagSuggestInput } from "./ui/TagSuggestInput.tsx";
import { searchMetaTagSuggestions, searchTagSuggestions } from "../tagSuggestions.ts";
import {
  ARRAY_OPS,
  NULLARY_OPS,
  SUBJECT_TYPE_OPTIONS,
  getDefaultOpForField,
  getDefaultValueForField,
  getOperatorsForField,
  type EditorWhereCondition,
} from "../editorState.ts";
import {
  FIELD_NAMES,
  FIELDS,
  SUBJECT_SUB_TYPE_GROUPS,
  type FieldName,
  type Operator,
} from "../query/index.ts";

interface WhereConditionRowProps {
  condition: EditorWhereCondition;
  onChange: (nextCondition: EditorWhereCondition) => void;
  onRemove: () => void;
}

const FIELD_OPTIONS = FIELD_NAMES.map((key) => ({
  value: key,
  label: FIELDS[key].label,
}));

const BOOLEAN_OPTIONS = [
  { value: "true", label: "是" },
  { value: "false", label: "否" },
];

const INPUT_CLASS =
  "h-8 field-sizing-content rounded border border-line bg-surface-1 px-2.5 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

export function WhereConditionRow({ condition, onChange, onRemove }: WhereConditionRowProps) {
  const fieldDef = FIELDS[condition.field];
  const operatorOptions = getOperatorsForField(condition.field, condition.op);

  const handleFieldChange = (nextField: FieldName) => {
    onChange({
      ...condition,
      field: nextField,
      op: getDefaultOpForField(nextField),
      value: getDefaultValueForField(nextField),
      valueEnd: undefined,
    });
  };

  const handleOperatorChange = (nextOp: Operator) => {
    let nextValue = condition.value;
    if (
      (condition.field === "type" || condition.field === "sub_type") &&
      (nextOp === "=" || nextOp === "!=")
    ) {
      const first = condition.value
        .split(/[,，]/)
        .map((v) => v.trim())
        .find((v) => v.length > 0);
      nextValue = first ?? getDefaultValueForField(condition.field);
    } else if (
      (fieldDef.type === "string_list" || fieldDef.type === "tag_list") &&
      (nextOp === "has" || nextOp === "not_has")
    ) {
      const first = condition.value
        .split(/[,，]/)
        .map((v) => v.trim())
        .find((v) => v.length > 0);
      nextValue = first ?? "";
    }
    onChange({
      ...condition,
      op: nextOp,
      value: nextValue,
      valueEnd: nextOp === "between" ? (condition.valueEnd ?? nextValue) : undefined,
    });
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

  const selectedSubTypes = isSubTypeEnum
    ? condition.value
        .split(/[,，]/)
        .map((v) => v.trim())
        .filter((v) => v.length > 0)
    : [];

  const availableSubTypeGroups = isSubTypeEnum
    ? SUBJECT_SUB_TYPE_GROUPS.map((group) => ({
        label: group.label,
        options: group.options.filter((opt) => !selectedSubTypes.includes(opt.value)),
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
              value={condition.value
                .split(/[,，]/)
                .map((v) => v.trim())
                .filter((v) => v.length > 0)}
              options={SUBJECT_TYPE_OPTIONS}
              onValueChange={(values) => onChange({ ...condition, value: values.join(", ") })}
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
            {selectedSubTypes.map((subType) => (
              <Button
                key={subType}
                type="button"
                onClick={() =>
                  onChange({
                    ...condition,
                    value: selectedSubTypes.filter((item) => item !== subType).join(", "),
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
                  if (!next || selectedSubTypes.includes(next)) return;
                  onChange({
                    ...condition,
                    value: [...selectedSubTypes, next].join(", "),
                  });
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
              className={
                inputType === "number"
                  ? `${INPUT_CLASS} min-w-24`
                  : inputType === "text"
                    ? `${INPUT_CLASS} min-w-36`
                    : INPUT_CLASS
              }
            />
            <span className="text-sm text-ink-subtle">~</span>
            <Input
              aria-label="结束值"
              type={inputType}
              step={condition.field === "score" ? "0.1" : undefined}
              value={condition.valueEnd ?? ""}
              onValueChange={(valueEnd) => onChange({ ...condition, valueEnd })}
              className={
                inputType === "number"
                  ? `${INPUT_CLASS} min-w-24`
                  : inputType === "text"
                    ? `${INPUT_CLASS} min-w-36`
                    : INPUT_CLASS
              }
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
            value={condition.value}
            onValueChange={(value) => onChange({ ...condition, value })}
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
              className={
                inputType === "number"
                  ? `${INPUT_CLASS} min-w-24`
                  : inputType === "text"
                    ? `${INPUT_CLASS} min-w-36`
                    : INPUT_CLASS
              }
            />
          )}
      </div>

      <Button
        type="button"
        onClick={() => onChange({ ...condition, disabled: isDisabled ? undefined : true })}
        aria-pressed={isDisabled}
        aria-label={isDisabled ? "恢复启用条件" : "临时禁用条件"}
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
        aria-label="删除条件"
        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-danger/10 hover:text-danger focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        <Trash size={15} />
      </Button>
    </div>
  );
}
