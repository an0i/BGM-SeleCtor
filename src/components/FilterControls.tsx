import { useState } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import {
  ArrowsCounterClockwise,
  BracketsCurly,
  Broom,
  CaretDown,
  CaretRight,
  Check,
  Code,
  Copy,
  Eye,
  EyeSlash,
  LinkSimple,
  Plus,
  Sparkle,
  Trash,
} from "./ui/icons.ts";
import { ConditionGroupEditor } from "./ConditionGroupEditor.tsx";
import { WhereConditionRow } from "./WhereConditionRow.tsx";
import { QualifyConditionRow } from "./QualifyConditionRow.tsx";
import { OrderByEditor } from "./OrderByEditor.tsx";
import { PaginationControls } from "./PaginationControls.tsx";
import {
  WINDOW_FN_OPTIONS,
  astToEditorState,
  createDefaultAst,
  createDefaultQualifyCondition,
  createDefaultQueryStep,
  createDefaultWhereCondition,
  createEmptyEditorState,
  createPresetAst,
  type EditorQualifyCondition,
  type EditorQueryState,
  type EditorQueryStep,
  type EditorWhereCondition,
} from "../editorState.ts";
import {
  FIELD_NAMES,
  FIELDS,
  QueryAstSchema,
  astToUrl,
  type FieldName,
  type QueryAst,
  type WindowFn,
} from "../query/index.ts";
import subjectMeta from "../subject.meta.json";
import subjectPrompt from "../subject.prompt.md?raw";

const WHERE_FIELD_OPTIONS = FIELD_NAMES.map((key) => ({
  value: key,
  label: FIELDS[key].label,
}));

const QUALIFY_FN_OPTIONS = WINDOW_FN_OPTIONS.map((opt) => ({
  value: opt.value,
  label: opt.label,
}));

interface FilterControlsProps {
  state: EditorQueryState;
  ast: QueryAst;
  sql: string;
  warnings: ReadonlyArray<string>;
  onChange: (nextState: EditorQueryState) => void;
}

const ARCHIVE_DATE = subjectMeta.archiveCreatedAt.slice(0, 10);

export function FilterControls({ state, ast, sql, warnings, onChange }: FilterControlsProps) {
  const [jsonDraft, setJsonDraft] = useState<string | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<"sql" | "json">("sql");

  const formattedJson =
    previewOpen && previewTab === "json" ? JSON.stringify(ast, null, 2) : "";

  const handleUpdateStep = (index: number, patch: Partial<EditorQueryStep>) => {
    onChange({
      ...state,
      steps: state.steps.map((step, idx) => (idx === index ? { ...step, ...patch } : step)),
    });
  };

  const handleAddStep = () => {
    onChange({
      ...state,
      steps: [...state.steps, createDefaultQueryStep(state.steps.length + 1)],
    });
  };

  const handleRemoveStep = (index: number) => {
    if (state.steps.length <= 1) return;
    onChange({
      ...state,
      steps: state.steps.filter((_, idx) => idx !== index),
    });
  };

  const handleApplyJson = () => {
    if (jsonDraft === null) return;
    try {
      const parsedRaw: unknown = JSON.parse(jsonDraft);
      const validated = QueryAstSchema.parse(parsedRaw);
      setJsonError(null);
      setJsonDraft(null);
      onChange(astToEditorState(validated));
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : "JSON 格式无效");
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(sql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1500);
    } catch {
      setCopiedSql(false);
    }
  };

  const handleCopyLlmPrompt = async () => {
    try {
      await navigator.clipboard.writeText(subjectPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1500);
    } catch {
      setCopiedPrompt(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      const shareUrl = astToUrl(ast, window.location.href, { skipValidation: true });
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1500);
    } catch {
      setCopiedUrl(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {/* 顶部工具栏 */}
      <div className="flex flex-wrap items-center gap-1.5 rounded bg-surface-1 p-2">
        <span className="mr-1 text-sm font-medium text-ink">数据源</span>
        <span className="text-sm text-ink-subtle">
          {ARCHIVE_DATE} · {subjectMeta.rowCount.toLocaleString()} 条
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            onClick={() => {
              setJsonDraft(null);
              setJsonError(null);
              onChange(astToEditorState(createPresetAst()));
            }}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <Sparkle size={15} />
            <span>嵌套与窗口示例</span>
          </Button>
          <Button
            type="button"
            onClick={() => {
              setJsonDraft(null);
              setJsonError(null);
              onChange(astToEditorState(createDefaultAst()));
            }}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <ArrowsCounterClockwise size={15} />
            <span>重置</span>
          </Button>
          <Button
            type="button"
            onClick={() => {
              setJsonDraft(null);
              setJsonError(null);
              onChange(createEmptyEditorState());
            }}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded px-2.5 text-sm text-ink-muted hover:bg-danger/10 hover:text-danger focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <Broom size={15} />
            <span>清空</span>
          </Button>
        </div>
      </div>

      {/* CTE 步骤链 */}
      {state.steps.map((step, index) => {
        let sourceLabel = "subject";
        for (let prev = index - 1; prev >= 0; prev -= 1) {
          if (!state.steps[prev].disabled) {
            sourceLabel = state.steps[prev].name.trim() || `step_${prev + 1}`;
            break;
          }
        }
        const isLast = index === state.steps.length - 1;
        const isDisabled = Boolean(step.disabled);

        return (
          <div key={step.id} className="flex flex-col rounded bg-surface-1 p-2">
            {(state.steps.length > 1 || index > 0 || isDisabled) && (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-sm font-medium ${isDisabled ? "text-ink-subtle line-through" : "text-ink"}`}
                  >
                    {isLast ? `最终查询 (${index + 1})` : `步骤 ${index + 1}`}
                  </span>
                  {!isLast && (
                    <Input
                      aria-label={`步骤 ${index + 1} 标识`}
                      value={step.name}
                      onValueChange={(name) => handleUpdateStep(index, { name })}
                      className={`h-8 field-sizing-content min-w-24 rounded border border-line bg-surface-1 px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
                        isDisabled ? "opacity-45" : ""
                      }`}
                    />
                  )}
                  <span className="text-sm text-ink-subtle">
                    {isDisabled ? "已跳过" : `来自 ${sourceLabel}`}
                  </span>
                  <Button
                    type="button"
                    onClick={() =>
                      handleUpdateStep(index, { disabled: isDisabled ? undefined : true })
                    }
                    aria-pressed={isDisabled}
                    aria-label={
                      isDisabled ? `恢复启用步骤 ${index + 1}` : `临时禁用步骤 ${index + 1}`
                    }
                    title={isDisabled ? "已禁用，点击启用" : "临时禁用"}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded px-2 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
                      isDisabled
                        ? "bg-surface-2 text-ink-muted hover:bg-surface-3 hover:text-ink"
                        : "text-ink-subtle hover:bg-control-hover hover:text-ink"
                    }`}
                  >
                    {isDisabled ? <EyeSlash size={15} /> : <Eye size={15} />}
                    <span>{isDisabled ? "已禁用" : "禁用"}</span>
                  </Button>
                  {state.steps.length > 1 && (
                    <Button
                      type="button"
                      onClick={() => handleRemoveStep(index)}
                      aria-label={`删除步骤 ${index + 1}`}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-danger/10 hover:text-danger focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                    >
                      <Trash size={15} />
                    </Button>
                  )}
                </div>
                <hr className="my-2 border-0 border-t border-line/60" />
              </>
            )}

            <div className={isDisabled ? "opacity-45" : ""}>
              <ConditionGroupEditor<EditorWhereCondition>
                isRoot
                embedded
                title="筛选条件"
                group={step.where}
                onChange={(where) => handleUpdateStep(index, { where })}
                addConditionOptions={WHERE_FIELD_OPTIONS}
                addConditionLabel="+ 条件"
                createCondition={(field) => createDefaultWhereCondition(field as FieldName)}
                renderCondition={(condition, onUpdate, onRemove) => (
                  <WhereConditionRow
                    condition={condition}
                    onChange={onUpdate}
                    onRemove={onRemove}
                  />
                )}
              />

              <hr className="my-2 border-0 border-t border-line/60" />

              <ConditionGroupEditor<EditorQualifyCondition>
                isRoot
                embedded
                title="窗口筛选"
                group={step.qualify}
                onChange={(qualify) => handleUpdateStep(index, { qualify })}
                addConditionOptions={QUALIFY_FN_OPTIONS}
                addConditionLabel="+ 窗口条件"
                createCondition={(fn) => createDefaultQualifyCondition(fn as WindowFn)}
                renderCondition={(condition, onUpdate, onRemove) => (
                  <QualifyConditionRow
                    condition={condition}
                    onChange={onUpdate}
                    onRemove={onRemove}
                  />
                )}
              />

              <hr className="my-2 border-0 border-t border-line/60" />

              <div>
                <div className="mb-1.5 text-sm font-medium text-ink">排序</div>
                <OrderByEditor
                  items={step.orderBy}
                  onChange={(orderBy) => handleUpdateStep(index, { orderBy })}
                />
              </div>

              <hr className="my-2 border-0 border-t border-line/60" />

              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-medium text-ink">分页</span>
                <PaginationControls
                  limit={step.limit}
                  offset={step.offset}
                  onLimitChange={(limit) => handleUpdateStep(index, { limit })}
                  onOffsetChange={(offset) => handleUpdateStep(index, { offset })}
                />
              </div>
            </div>
          </div>
        );
      })}

      {/* 追加步骤 */}
      <div>
        <Button
          type="button"
          onClick={handleAddStep}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <Plus size={15} />
          <span>继续筛选</span>
        </Button>
      </div>

      {/* 可折叠 SQL / JSON 预览 */}
      <div className="rounded bg-surface-1 p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            onClick={() => setPreviewOpen((prev) => !prev)}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded px-2 text-sm font-medium text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            {previewOpen ? <CaretDown size={15} /> : <CaretRight size={15} />}
            <span>查询预览</span>
          </Button>

          {previewOpen && (
            <>
              <Button
                type="button"
                onClick={() => setPreviewTab("sql")}
                className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded border px-2.5 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
                  previewTab === "sql"
                    ? "border-focus bg-focus text-white"
                    : "border-line bg-control text-ink hover:bg-control-hover"
                }`}
              >
                <Code size={15} />
                <span>SQL</span>
              </Button>
              <Button
                type="button"
                onClick={() => setPreviewTab("json")}
                className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded border px-2.5 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
                  previewTab === "json"
                    ? "border-focus bg-focus text-white"
                    : "border-line bg-control text-ink hover:bg-control-hover"
                }`}
              >
                <BracketsCurly size={15} />
                <span>JSON</span>
              </Button>
            </>
          )}

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {previewOpen && previewTab === "sql" && (
              <Button
                type="button"
                onClick={() => void handleCopySql()}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                {copiedSql ? <Check size={15} className="text-focus" /> : <Copy size={15} />}
                <span>{copiedSql ? "已复制" : "复制 SQL"}</span>
              </Button>
            )}
            {previewOpen && previewTab === "json" && (
              <Button
                type="button"
                onClick={() => void handleCopyLlmPrompt()}
                title="复制包含当前数据库结构、各列数据分布与范围、查询 Schema 及 5 条随机抽样条目的 LLM 提示词"
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                {copiedPrompt ? <Check size={15} className="text-focus" /> : <Sparkle size={15} />}
                <span>{copiedPrompt ? "已复制" : "复制 LLM Prompt"}</span>
              </Button>
            )}
            <Button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
            >
              {copiedUrl ? <Check size={15} className="text-focus" /> : <LinkSimple size={15} />}
              <span>{copiedUrl ? "已复制" : "复制链接"}</span>
            </Button>
          </div>
        </div>

        {warnings.length > 0 && (
          <ul className="mt-1.5 mb-0 list-none rounded bg-surface-2 px-2.5 py-1.5 text-sm text-danger">
            {warnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        )}

        {previewOpen && previewTab === "sql" && (
          <div className="mt-1.5 flex flex-col gap-1.5">
            <pre className="m-0 overflow-x-auto rounded border border-line bg-surface-1 p-2.5 text-sm leading-relaxed text-ink">
              {sql}
            </pre>
          </div>
        )}

        {previewOpen && previewTab === "json" && (
          <div className="mt-1.5 flex flex-col gap-1.5">
            <textarea
              rows={12}
              aria-label="筛选条件 JSON"
              value={jsonDraft ?? formattedJson}
              onChange={(e) => {
                setJsonDraft(e.target.value);
                setJsonError(null);
              }}
              className="w-full resize-y rounded border border-line bg-surface-1 p-2.5 text-sm leading-relaxed text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
            />
            {jsonError && <p className="m-0 text-sm text-danger">{jsonError}</p>}
            {jsonDraft !== null && (
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  onClick={handleApplyJson}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded bg-focus px-3 text-sm text-white hover:opacity-90 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                  应用 JSON
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setJsonDraft(null);
                    setJsonError(null);
                  }}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-3 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                  取消
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
