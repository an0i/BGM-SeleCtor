import { getDbConnection, runSql } from "./db.ts";

export interface TagSuggestion {
  name: string;
  count: number;
}

export interface TagSuggestionPage {
  items: TagSuggestion[];
  total: number;
  page: number;
  pageSize: number;
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_TAG_PAGE_CACHE_SIZE = 200;

let metaTagsCachePromise: Promise<TagSuggestion[]> | null = null;
let tagStatsReadyPromise: Promise<void> | null = null;
const tagPageCache = new Map<string, TagSuggestionPage>();

function escapeSqlLike(raw: string): string {
  return raw
    .replaceAll("'", "''")
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "\\%")
    .replaceAll("_", "\\_");
}

function setBoundedCache(key: string, value: TagSuggestionPage): void {
  if (tagPageCache.size >= MAX_TAG_PAGE_CACHE_SIZE) {
    const oldestKey = tagPageCache.keys().next().value;
    if (oldestKey !== undefined) {
      tagPageCache.delete(oldestKey);
    }
  }
  tagPageCache.set(key, value);
}

function ensureTagStatsTable(): Promise<void> {
  if (tagStatsReadyPromise) return tagStatsReadyPromise;

  tagStatsReadyPromise = getDbConnection()
    .then((conn) =>
      conn.query(`
        CREATE TEMP TABLE IF NOT EXISTS _tag_stats AS
        SELECT
          t.name AS tag,
          sum(t.count)::BIGINT AS freq
        FROM (
          SELECT unnest(tags) AS t
          FROM subject
          WHERE len(COALESCE(tags, [])) > 0
        )
        GROUP BY t.name
        ORDER BY freq DESC
      `),
    )
    .then(() => undefined);

  tagStatsReadyPromise.catch(() => {
    tagStatsReadyPromise = null;
  });

  return tagStatsReadyPromise;
}

export function getMetaTagSuggestions(): Promise<TagSuggestion[]> {
  if (metaTagsCachePromise) return metaTagsCachePromise;

  metaTagsCachePromise = runSql<{ tag: string; freq: number }>(`
    SELECT tag, count(*)::INTEGER AS freq
    FROM (
      SELECT unnest(meta_tags) AS tag
      FROM subject
      WHERE len(COALESCE(meta_tags, [])) > 0
    )
    GROUP BY tag
    ORDER BY freq DESC
    LIMIT 1000
  `).then(({ rows }) =>
    rows.map((r) => ({
      name: String(r.tag),
      count: Number(r.freq),
    })),
  );

  metaTagsCachePromise.catch(() => {
    metaTagsCachePromise = null;
  });

  return metaTagsCachePromise;
}

export async function searchTagSuggestions(
  query: string,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<TagSuggestionPage> {
  const safePage = Math.max(1, page);
  const trimmed = query.trim();
  const cacheKey = `${trimmed.toLowerCase()}::${safePage}::${pageSize}`;
  const cached = tagPageCache.get(cacheKey);
  if (cached) return cached;

  await ensureTagStatsTable();

  const whereClause = trimmed
    ? `WHERE tag ILIKE '%${escapeSqlLike(trimmed)}%' ESCAPE '\\'`
    : "";
  const offset = (safePage - 1) * pageSize;

  const { rows } = await runSql<{
    tag: string;
    freq: number;
    total_count: number;
  }>(`
    SELECT
      tag,
      freq,
      count(*) OVER ()::INTEGER AS total_count
    FROM _tag_stats
    ${whereClause}
    ORDER BY freq DESC
    LIMIT ${pageSize} OFFSET ${offset}
  `);

  const total = rows.length > 0 ? Number(rows[0].total_count) : 0;
  const result: TagSuggestionPage = {
    items: rows.map((r) => ({
      name: String(r.tag),
      count: Number(r.freq),
    })),
    total,
    page: safePage,
    pageSize,
  };
  setBoundedCache(cacheKey, result);
  return result;
}

export async function searchMetaTagSuggestions(
  query: string,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<TagSuggestionPage> {
  const safePage = Math.max(1, page);
  const all = await getMetaTagSuggestions();
  const trimmed = query.trim().toLowerCase();
  const filtered = trimmed
    ? all.filter((item) => item.name.toLowerCase().includes(trimmed))
    : all;
  const offset = (safePage - 1) * pageSize;
  return {
    items: filtered.slice(offset, offset + pageSize),
    total: filtered.length,
    page: safePage,
    pageSize,
  };
}
