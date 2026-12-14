import { useEffect, useRef, useState } from "react";
import type { SubjectRow } from "./db.ts";
import { SUBJECT_TYPE_LABEL_MAP, getSubjectSubTypeLabel } from "./query/index.ts";

export function setBoundedMapEntry<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

async function copyText(text: string, container?: HTMLElement | null): Promise<boolean> {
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

export function useCopyFeedback<T extends string = string>(durationMs = 1200) {
  const [copiedKey, setCopiedKey] = useState<T | null>(null);
  const timerRef = useRef<number | null>(null);

  const clear = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setCopiedKey(null);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const copy = async (key: T, text: string, container?: HTMLElement | null): Promise<boolean> => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const ok = await copyText(text, container);
    if (ok) {
      setCopiedKey(key);
      timerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        timerRef.current = null;
      }, durationMs);
    } else {
      setCopiedKey(null);
    }
    return ok;
  };

  return { copiedKey, copy, clear };
}

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function getSubjectDisplayMeta(row: SubjectRow): {
  title: string;
  subtitle: string | null;
  typeLabel: string | undefined;
} {
  return {
    title: row.name_cn || row.name || `#${row.id}`,
    subtitle: row.name_cn && row.name && row.name_cn !== row.name ? row.name : null,
    typeLabel:
      getSubjectSubTypeLabel(row.type, row.platform) ?? SUBJECT_TYPE_LABEL_MAP.get(row.type),
  };
}
