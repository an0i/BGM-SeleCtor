import { getDbConnection, runSql } from "./db.ts";
import { formatLikeLiteral } from "./query/index.ts";
import { setBoundedMapEntry } from "./utils.ts";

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

function getMetaTagSuggestions(): Promise<TagSuggestion[]> {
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
  excludeNames?: ReadonlyArray<string>,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<TagSuggestionPage> {
  const safePage = Math.max(1, page);
  const trimmed = query.trim();
  const excluded = excludeNames?.length ? [...new Set(excludeNames)].sort() : [];
  const cacheKey = `${trimmed.toLowerCase()}::${safePage}::${pageSize}::${excluded.join("\0")}`;
  const cached = tagPageCache.get(cacheKey);
  if (cached) return cached;

  await ensureTagStatsTable();

  const clauses: string[] = [];
  if (trimmed) {
    clauses.push(`tag ILIKE ${formatLikeLiteral(trimmed)} ESCAPE '\\'`);
  }
  if (excluded.length > 0) {
    const inList = excluded.map((name) => `'${name.replaceAll("'", "''")}'`).join(", ");
    clauses.push(`tag NOT IN (${inList})`);
  }
  const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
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
  setBoundedMapEntry(tagPageCache, cacheKey, result, MAX_TAG_PAGE_CACHE_SIZE);
  return result;
}

export async function searchMetaTagSuggestions(
  query: string,
  page = 1,
  excludeNames?: ReadonlyArray<string>,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<TagSuggestionPage> {
  const safePage = Math.max(1, page);
  const all = await getMetaTagSuggestions();
  const trimmed = query.trim().toLowerCase();
  const excludedSet = excludeNames?.length ? new Set(excludeNames) : null;
  const filtered = all.filter(
    (item) =>
      (!excludedSet || !excludedSet.has(item.name)) &&
      (!trimmed || item.name.toLowerCase().includes(trimmed)),
  );
  const offset = (safePage - 1) * pageSize;
  return {
    items: filtered.slice(offset, offset + pageSize),
    total: filtered.length,
    page: safePage,
    pageSize,
  };
}
