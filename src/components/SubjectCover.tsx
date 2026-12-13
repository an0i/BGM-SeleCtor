import { useEffect, useRef, useState } from "react";
import {
  fetchNsfwCover,
  getCachedNsfwCover,
  getPublicCoverUrl,
  normalizeCoverToken,
} from "../cover.ts";

interface SubjectCoverProps {
  id: number;
  nsfw: boolean;
  alt: string;
  token: string;
  className: string;
  eager?: boolean;
}

export function SubjectCover({
  id,
  nsfw,
  alt,
  token,
  className,
  eager = false,
}: SubjectCoverProps) {
  const cached = nsfw ? getCachedNsfwCover(id) : undefined;
  const cleanToken = normalizeCoverToken(token);
  const [loaded, setLoaded] = useState<{ id: number; token: string; url: string | null } | null>(
    null,
  );
  const [visible, setVisible] = useState(eager);
  const holderRef = useRef<HTMLDivElement | null>(null);

  const nsfwUrl =
    cached !== undefined
      ? cached
      : loaded?.id === id && loaded.token === cleanToken
        ? loaded.url
        : undefined;
  const shouldObserve = nsfw && nsfwUrl === undefined && Boolean(cleanToken) && !visible;
  const shouldFetch = nsfw && nsfwUrl === undefined && Boolean(cleanToken) && visible;

  useEffect(() => {
    if (!shouldObserve) return;
    const el = holderRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [shouldObserve]);

  useEffect(() => {
    if (!shouldFetch) return;
    let cancelled = false;

    void fetchNsfwCover(id, cleanToken).then((url) => {
      if (cancelled) return;
      setLoaded({ id, token: cleanToken, url });
    });

    return () => {
      cancelled = true;
    };
  }, [shouldFetch, id, cleanToken]);

  if (!nsfw) {
    return (
      <img
        src={getPublicCoverUrl(id)}
        alt={alt}
        loading={eager ? undefined : "lazy"}
        referrerPolicy="no-referrer"
        className={className}
      />
    );
  }

  if (nsfwUrl) {
    return (
      <img
        src={nsfwUrl}
        alt={alt}
        loading={eager ? undefined : "lazy"}
        referrerPolicy="no-referrer"
        className={className}
      />
    );
  }

  return (
    <div
      ref={holderRef}
      aria-label={alt}
      title={cleanToken ? "NSFW 封面" : "填写封面令牌以加载 NSFW 封面"}
      className={`${className} flex items-center justify-center text-xs text-ink-subtle`}
    >
      {!cleanToken && "NSFW"}
    </div>
  );
}
