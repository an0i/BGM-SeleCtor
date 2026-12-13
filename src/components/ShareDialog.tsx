import { useEffect, useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import { Check, Copy, LinkSimple, X } from "./ui/icons.ts";
import { astToShareCode, astToUrl, shareInputToAst, type QueryAst } from "../query/index.ts";

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ast: QueryAst;
  onImport: (ast: QueryAst) => void;
}

async function copyText(text: string, container: HTMLElement | null): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback for file:// or restricted clipboard contexts
    }
  }

  const host = container ?? document.body;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.left = "-9999px";
  host.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    host.removeChild(textarea);
  }
}

function isHttpProtocol(): boolean {
  return window.location.protocol === "http:" || window.location.protocol === "https:";
}

export function ShareDialog({ open, onOpenChange, ast, onImport }: ShareDialogProps) {
  const isHttp = isHttpProtocol();
  const [copiedTarget, setCopiedTarget] = useState<"url" | "code" | null>(null);
  const [previewKind, setPreviewKind] = useState<"url" | "code">(isHttp ? "url" : "code");
  const [copyError, setCopyError] = useState<string | null>(null);
  const [importInput, setImportInput] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [shareCode, setShareCode] = useState("");
  const [shareUrl, setShareUrl] = useState("");

  const popupRef = useRef<HTMLDivElement | null>(null);
  const previewInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const previewValue = isHttp && previewKind === "url" ? shareUrl : shareCode;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void Promise.all([
      astToShareCode(ast, { skipValidation: true }),
      isHttp
        ? astToUrl(ast, window.location.href, { skipValidation: true, includeEmpty: true })
        : Promise.resolve(""),
    ]).then(([code, url]) => {
      if (cancelled) return;
      setShareCode(code);
      setShareUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [open, ast, isHttp]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const clearCopyTimer = () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      clearCopyTimer();
      setCopiedTarget(null);
      setCopyError(null);
      setImportError(null);
      setPreviewKind(isHttp ? "url" : "code");
    }
    onOpenChange(nextOpen);
  };

  const handleCopy = async (target: "url" | "code") => {
    const text = target === "url" ? shareUrl : shareCode;
    if (!text) return;

    setPreviewKind(target);
    clearCopyTimer();
    const ok = await copyText(text, popupRef.current);
    if (ok) {
      setCopyError(null);
      setCopiedTarget(target);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedTarget(null);
        copyTimerRef.current = null;
      }, 1500);
    } else {
      setCopiedTarget(null);
      setCopyError("自动复制失败，请选中上方内容手动复制");
      window.requestAnimationFrame(() => {
        previewInputRef.current?.focus();
        previewInputRef.current?.select();
      });
    }
  };

  const handleImport = async () => {
    try {
      const importedAst = await shareInputToAst(importInput);
      setImportInput("");
      setImportError(null);
      onImport(importedAst);
      handleOpenChange(false);
    } catch (err) {
      setImportError(err instanceof Error ? `导入失败：${err.message}` : "导入失败：内容格式无效");
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-ink/40" />
        <Dialog.Popup
          ref={popupRef}
          className="fixed top-1/2 left-1/2 z-50 flex w-[min(92vw,30rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-md bg-surface-1 p-4 shadow-lg focus:outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="m-0 text-base font-medium text-ink">
              分享 / 导入查询
            </Dialog.Title>
            <Dialog.Close
              aria-label="关闭"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-ink-subtle hover:bg-control-hover hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
            >
              <X size={16} />
            </Dialog.Close>
          </div>

          <section className="flex flex-col gap-2">
            <div className="text-sm font-medium text-ink">分享当前查询</div>
            <p className="m-0 text-sm text-ink-muted">
              {isHttp ? "可复制链接直接打开，或复制查询码" : "可复制查询码分享"}
            </p>
            <Input
              ref={previewInputRef}
              aria-label={isHttp && previewKind === "url" ? "分享链接" : "查询码"}
              readOnly
              value={previewValue}
              onFocus={(e) => e.currentTarget.select()}
              className="h-8 w-full rounded border border-line bg-surface-2 px-2.5 font-mono text-xs text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {isHttp && (
                <Button
                  type="button"
                  disabled={!shareUrl}
                  onClick={() => void handleCopy("url")}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                  {copiedTarget === "url" ? (
                    <Check size={15} className="text-focus" />
                  ) : (
                    <LinkSimple size={15} />
                  )}
                  <span>{copiedTarget === "url" ? "已复制链接" : "复制链接"}</span>
                </Button>
              )}
              <Button
                type="button"
                disabled={!shareCode}
                onClick={() => void handleCopy("code")}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line bg-control px-2.5 text-sm text-ink hover:bg-control-hover disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                {copiedTarget === "code" ? (
                  <Check size={15} className="text-focus" />
                ) : (
                  <Copy size={15} />
                )}
                <span>{copiedTarget === "code" ? "已复制查询码" : "复制查询码"}</span>
              </Button>
            </div>
            {copyError && <p className="m-0 text-sm text-danger">{copyError}</p>}
          </section>

          <hr className="m-0 border-0 border-t border-line/60" />

          <section className="flex flex-col gap-2">
            <label htmlFor="share-import-input" className="text-sm font-medium text-ink">
              导入查询
            </label>
            <textarea
              id="share-import-input"
              rows={3}
              placeholder="粘贴分享链接、查询码（q=...）或查询 JSON"
              value={importInput}
              onChange={(e) => {
                setImportInput(e.target.value);
                setImportError(null);
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && importInput.trim()) {
                  e.preventDefault();
                  void handleImport();
                }
              }}
              className="w-full resize-y rounded border border-line bg-surface-1 p-2.5 font-mono text-xs leading-relaxed text-ink placeholder:font-sans placeholder:text-sm placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
            />
            {importError && <p className="m-0 text-sm text-danger">{importError}</p>}
            <div className="flex items-center justify-end gap-1.5">
              {importInput && (
                <Button
                  type="button"
                  onClick={() => {
                    setImportInput("");
                    setImportError(null);
                  }}
                  className="inline-flex h-8 cursor-pointer items-center rounded border border-line bg-control px-3 text-sm text-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                  清空
                </Button>
              )}
              <Button
                type="button"
                disabled={!importInput.trim()}
                onClick={() => void handleImport()}
                className="inline-flex h-8 cursor-pointer items-center rounded bg-focus px-3 text-sm text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                导入
              </Button>
            </div>
          </section>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
