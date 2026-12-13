import { z } from "zod";
import { promises as fs, createReadStream, createWriteStream } from "fs";
import path from "path";
import crypto from "crypto";
import { promises as stream } from "stream";
import zlib from "zlib";
import { DuckDBInstance } from "@duckdb/node-api";
import { buildSubjectPromptFile } from "./build_llm_prompt.ts";

const AUX_URL = "https://github.com/bangumi/Archive/raw/master/aux/latest.json";
const TMP_DIR_PATH = "tmp";
const DUMP_FILENAME = "dump.zip";
const DUMP_FILE_PATH = path.join(TMP_DIR_PATH, DUMP_FILENAME);
const SUBJECT_FILENAME = "subject.jsonlines";
const SUBJECT_FILE_PATH = path.join(TMP_DIR_PATH, SUBJECT_FILENAME);
const PARQUET_FILE_PATH = path.join("src", "subject.parquet");
const META_FILE_PATH = path.join("src", "subject.meta.json");

export const AUX_EXAMPLE = {
  browser_download_url:
    "https://github.com/bangumi/Archive/releases/download/archive/dump-2026-12-08.210335Z.zip",
  content_type: "application/zip",
  created_at: "2026-12-08T21:03:35Z",
  digest: "sha256:14ab1b09d039aa5c5d2274c6ace8c94c4c6f51b210e76d8ae863c7a7cb5d5eb0",
  id: 852291715,
  label: "",
  name: "dump-2026-12-08.210335Z.zip",
  node_id: "RA_kwDOGogJqs4yzPCD",
  size: 472777945,
  updated_at: "2026-12-08T21:03:52Z",
  url: "https://api.github.com/repos/bangumi/Archive/releases/assets/852291715",
};

const AuxSchema = z.object({
  browser_download_url: z.url(),
  content_type: z.string(),
  created_at: z.iso.datetime(),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  id: z.int(),
  label: z.string(),
  name: z.string(),
  node_id: z.string(),
  size: z.int().nonnegative(),
  updated_at: z.iso.datetime(),
  url: z.url(),
});

// 获取最新的 Bangumi Archive 发布元数据
const aux = await fetch(AUX_URL)
  .then((res) => {
    if (!res.ok) throw new Error(`Failed to fetch ${AUX_URL}: ${res.status}`);
    return res.json();
  })
  .then((data) => AuxSchema.parse(data));

await fs.mkdir(TMP_DIR_PATH, { recursive: true });

const fileExists = (filePath: string) =>
  fs
    .stat(filePath)
    .then((stats) => stats.isFile())
    .catch(() => false);

const hasDumpFile = await fileExists(DUMP_FILE_PATH);

const sha256File = async (path: string) => {
  const hash = crypto.createHash("sha256");
  await stream.pipeline(createReadStream(path), hash);
  return hash.digest("hex");
};

// 本地缓存的压缩包 sha256 与最新元数据一致时跳过下载
const canSkipDumpFileDownload =
  hasDumpFile && `sha256:${await sha256File(DUMP_FILE_PATH)}` === aux.digest;

if (!canSkipDumpFileDownload) {
  const dumpBody = await fetch(aux.browser_download_url).then((res) => {
    if (!res.ok || res.body === null)
      throw new Error(`Failed to fetch ${aux.browser_download_url}: ${res.status}`);
    return res.body;
  });

  await stream.pipeline(dumpBody, createWriteStream(DUMP_FILE_PATH));

  const dumpFileDigest = `sha256:${await sha256File(DUMP_FILE_PATH)}`;
  if (dumpFileDigest !== aux.digest) {
    // 校验失败时删除损坏或不完整的压缩包，便于下次重新下载
    await fs.rm(DUMP_FILE_PATH);
    throw new Error(
      `Failed to fetch ${aux.browser_download_url}: download(${dumpFileDigest}) != aux(${aux.digest})`,
    );
  }
}

const hasSubjectFile = await fileExists(SUBJECT_FILE_PATH);

// 压缩包有更新或目标文件缺失时重新解压
if (!canSkipDumpFileDownload || !hasSubjectFile) {
  // 流式解压写入磁盘，避免将约 1GB 的内容整体缓存在内存中
  const zipFile = await zlib.ZipFile.open(DUMP_FILE_PATH);
  try {
    const subjectStream = await zipFile.stream(SUBJECT_FILENAME);
    await stream.pipeline(subjectStream, createWriteStream(SUBJECT_FILE_PATH));
  } finally {
    await zipFile.close();
  }
}

// 使用 DuckDB 将 subject.jsonlines 转换为 src/subject.parquet
const instance = await DuckDBInstance.create(":memory:");
const conn = await instance.connect();

try {
  // 剔除 infobox/summary，除 [] 外的空值转为 NULL，展平评分与收藏并派生总人数及年月；仅保留有排名，或日期在近一年及之后且有评分/收藏的条目
  await conn.run(`
    COPY (
      WITH raw AS (
        SELECT
          id::UINTEGER AS id,
          type::UTINYINT AS type,
          NULLIF(name, '') AS name,
          NULLIF(name_cn, '') AS name_cn,
          NULLIF(platform, 0)::USMALLINT AS platform,
          nsfw,
          tags,
          meta_tags,
          NULLIF(score, 0) AS score,
          score_details,
          NULLIF(rank, 0)::UINTEGER AS rank,
          TRY_CAST(NULLIF(date, '') AS DATE) AS date,
          favorite,
          series
        FROM read_json('${SUBJECT_FILE_PATH}', sample_size = -1)
      ),
      cleaned AS (
        SELECT
          id,
          type,
          name,
          name_cn,
          platform,
          nsfw,
          tags,
          meta_tags,
          score,
          score_details."1"::UINTEGER AS score_1,
          score_details."2"::UINTEGER AS score_2,
          score_details."3"::UINTEGER AS score_3,
          score_details."4"::UINTEGER AS score_4,
          score_details."5"::UINTEGER AS score_5,
          score_details."6"::UINTEGER AS score_6,
          score_details."7"::UINTEGER AS score_7,
          score_details."8"::UINTEGER AS score_8,
          score_details."9"::UINTEGER AS score_9,
          score_details."10"::UINTEGER AS score_10,
          (
            score_details."1" + score_details."2" + score_details."3" + score_details."4" + score_details."5" +
            score_details."6" + score_details."7" + score_details."8" + score_details."9" + score_details."10"
          )::UINTEGER AS score_total,
          rank,
          date,
          YEAR(date)::USMALLINT AS year,
          MONTH(date)::UTINYINT AS month,
          favorite.wish::UINTEGER AS favorite_wish,
          favorite.done::UINTEGER AS favorite_done,
          favorite.doing::UINTEGER AS favorite_doing,
          favorite.on_hold::UINTEGER AS favorite_on_hold,
          favorite.dropped::UINTEGER AS favorite_dropped,
          (
            favorite.wish + favorite.done + favorite.doing + favorite.on_hold + favorite.dropped
          )::UINTEGER AS favorite_total,
          series
        FROM raw
      )
      SELECT *
      FROM cleaned
      WHERE rank IS NOT NULL
        OR (date > CURRENT_DATE - INTERVAL '1 year' AND (score_total > 0 OR favorite_total > 0))
      ORDER BY type, nsfw, rank NULLS LAST, id
    ) TO '${PARQUET_FILE_PATH}' (FORMAT PARQUET, COMPRESSION ZSTD, COMPRESSION_LEVEL 22, ROW_GROUP_SIZE 16384)
  `);

  const countResult = await conn.runAndReadAll(
    `SELECT count(*)::INTEGER AS total FROM read_parquet('${PARQUET_FILE_PATH}')`,
  );
  const rowCount = Number(countResult.getRowObjectsJson()[0].total);

  // 写入伴生元数据供前端静态导入，无需等待 DuckDB-WASM 初始化即可展示数据源日期等信息
  const meta = {
    archiveCreatedAt: aux.created_at,
    archiveName: aux.name,
    archiveDigest: aux.digest,
    builtAt: new Date().toISOString(),
    rowCount,
  };
  await fs.writeFile(META_FILE_PATH, `${JSON.stringify(meta, null, 2)}\n`);
} finally {
  conn.closeSync();
  instance.closeSync();
}

await buildSubjectPromptFile({
  parquetPath: PARQUET_FILE_PATH,
  metaPath: META_FILE_PATH,
});
