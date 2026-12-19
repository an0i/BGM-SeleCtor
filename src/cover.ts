const coverCache = new Map<number, string | null>();
const inFlight = new Map<string, Promise<string | null>>();

const MAX_CONCURRENCY = 4;
let activeCount = 0;
const queue: Array<() => void> = [];

function schedule<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeCount += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeCount -= 1;
          queue.shift()?.();
        });
    };
    if (activeCount < MAX_CONCURRENCY) {
      run();
    } else {
      queue.push(run);
    }
  });
}

export function getPublicCoverUrl(id: number): string {
  return `https://api.bgm.tv/v0/subjects/${id}/image?type=small`;
}

export function getCachedNsfwCover(id: number): string | null | undefined {
  return coverCache.get(id);
}

const COVER_TOKEN_STORAGE_KEY = "bgm-selector:cover-token";

export function normalizeCoverToken(raw: string): string {
  return raw.trim().replace(/^Bearer\s+/i, "");
}

export function loadCoverToken(): string {
  try {
    return window.sessionStorage.getItem(COVER_TOKEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveCoverToken(raw: string): void {
  const token = normalizeCoverToken(raw);
  try {
    if (token) {
      window.sessionStorage.setItem(COVER_TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(COVER_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function fetchNsfwCover(id: number, rawToken: string): Promise<string | null> {
  if (coverCache.has(id)) {
    return Promise.resolve(coverCache.get(id) ?? null);
  }
  const token = normalizeCoverToken(rawToken);
  if (!token) {
    return Promise.resolve(null);
  }

  const flightKey = `${id}:${token}`;
  const existing = inFlight.get(flightKey);
  if (existing) {
    return existing;
  }

  const promise = schedule(async () => {
    const res = await fetch(`https://api.bgm.tv/v0/subjects/${id}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as { images?: { small?: string } };
    const url = data.images?.small || null;
    coverCache.set(id, url);
    return url;
  })
    .catch(() => null)
    .finally(() => {
      inFlight.delete(flightKey);
    });

  inFlight.set(flightKey, promise);
  return promise;
}
