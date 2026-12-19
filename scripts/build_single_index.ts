import { execSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const CF_MAX_ASSET_BYTES = 25 * 1024 * 1024;
const PICO_CSS_SOURCE = path.resolve("scripts/single-index/pico.classless.min.css");
const FAVICON_SOURCE = path.resolve("public/favicon.svg");
const SUBJECT_META_PATH = path.resolve("src/subject.meta.json");

type SingleTargetKey = "eh" | "mvp" | "cdn";

type SingleTargetMeta = {
  key: SingleTargetKey;
  fileName: string;
  script: string;
  descriptionHtml: string;
};

const SINGLE_TARGETS: readonly SingleTargetMeta[] = [
  {
    key: "eh",
    fileName: "BGM-SeleCtor-eh.html",
    script: "build:eh",
    descriptionHtml: "单文件版，首选。",
  },
  {
    key: "mvp",
    fileName: "BGM-SeleCtor-mvp.html",
    script: "build:mvp",
    descriptionHtml: "单文件版，<code>eh</code> 打不开或浏览器较旧时用这个。",
  },
  {
    key: "cdn",
    fileName: "BGM-SeleCtor-cdn.html",
    script: "build:cdn",
    descriptionHtml: "单文件版，需联网从 jsDelivr 加载 DuckDB-WASM。",
  },
];

export type SingleIndexOptions = {
  files: Record<SingleTargetKey, number>;
  version?: string;
  archiveDate?: string;
  rowCount?: number;
  hasFavicon?: boolean;
};

export function formatFileSizeMb(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)}MB`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderSingleIndexHtml(options: SingleIndexOptions): string {
  const { files, version, archiveDate, rowCount, hasFavicon = false } = options;

  const faviconLink = hasFavicon
    ? '\n  <link rel="icon" type="image/svg+xml" href="./favicon.svg" />'
    : "";

  const metaParts: string[] = [];
  if (version) {
    metaParts.push(`版本 <code>${escapeHtml(version)}</code>`);
  }
  if (archiveDate) {
    metaParts.push(`数据日期 ${escapeHtml(archiveDate)}`);
  }
  if (typeof rowCount === "number" && Number.isFinite(rowCount)) {
    metaParts.push(`共 ${rowCount.toLocaleString("en-US")} 条`);
  }
  const metaSuffix = metaParts.length > 0 ? ` · ${metaParts.join(" · ")}` : "";

  const fileListItems = SINGLE_TARGETS.map(({ key, fileName, descriptionHtml }) => {
    const sizeLabel = formatFileSizeMb(files[key]);
    return `      <li>
        <a href="./${fileName}">./${fileName}</a> (${sizeLabel})：${descriptionHtml}
      </li>`;
  }).join("\n");

  return `<!doctype html>
<html lang="zh">
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />${faviconLink}
  <title>BGM SeleCtor</title>
  <link rel="stylesheet" href="./pico.classless.min.css" />
  <main>
    <h1>BGM SeleCtor</h1>
    <p><a href="https://github.com/an0i/BGM-SeleCtor#bgm-selector">GitHub</a>${metaSuffix}</p>

    <blockquote>
      <p>⚠️⚠️⚠️100% 纯 Vibe Coding 产物。⚠️⚠️⚠️</p>
    </blockquote>

    <p>
      在浏览器本地运行的 Bangumi 条目筛选工具。数据取自
      <a href="https://github.com/bangumi/Archive">Bangumi Archive</a>，打包为 Parquet 后由
      DuckDB-WASM 在本地执行查询，不依赖后端，也可作为单个 HTML 文件离线打开。
    </p>

    <h2>使用</h2>
    <ul>
${fileListItems}
      <li>
        或者前往 <a href="https://github.com/an0i/BGM-SeleCtor/releases">GitHub Releases</a> 下载
      </li>
    </ul>

    <h2>几点说明</h2>
    <ul>
      <li>
        <strong>数据范围</strong>：为控制体积，构建时剔除了 <code>infobox</code> 和
        <code>summary</code>，仅收录已有站内排名，或发售/放送日期在近一年内且有评分/收藏记录的条目。
      </li>
      <li>
        <strong>查询语义</strong>：「窗口筛选」对应 DuckDB 的
        <code>QUALIFY</code>；「继续筛选」将多个步骤串联为 <code>WITH</code> CTE
        链，后一步以上一步的结果为输入。
      </li>
      <li>
        <strong>用 LLM 生成查询</strong>：在「查询预览 → JSON」中点击「复制 LLM
        提示词」，可将表结构、各列范围与分布、JSON Schema 及抽样条目一并复制给大模型，把生成的 JSON
        粘贴回编辑器并点击「应用 JSON」即可执行。
      </li>
      <li>
        <strong>封面令牌</strong>：普通条目封面从 Bangumi 公开接口加载；NSFW
        封面需通过右上角「封面令牌」填入个人 Access Token，仅保存在当前标签页会话（sessionStorage）中，关闭标签页后自动清除。
      </li>
    </ul>
  </main>
</html>
`;
}

function getAppVersion(): string | undefined {
  try {
    const version = execSync("git describe --tags --always", { encoding: "utf8" }).trim();
    return version || undefined;
  } catch {
    return undefined;
  }
}

async function readSubjectMeta(): Promise<{ archiveDate?: string; rowCount?: number }> {
  try {
    const raw = await fs.readFile(SUBJECT_META_PATH, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return {};
    }
    const archiveCreatedAt =
      "archiveCreatedAt" in parsed && typeof parsed.archiveCreatedAt === "string"
        ? parsed.archiveCreatedAt
        : undefined;
    const rowCount =
      "rowCount" in parsed && typeof parsed.rowCount === "number" ? parsed.rowCount : undefined;
    const archiveDate = archiveCreatedAt?.slice(0, 10);
    return { archiveDate, rowCount };
  } catch {
    return {};
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  return fs
    .stat(filePath)
    .then((stats) => stats.isFile())
    .catch(() => false);
}

export async function buildSingleIndex(outDir = path.resolve("dist-single")): Promise<void> {
  await fs.mkdir(outDir, { recursive: true });

  const fileSizes: Partial<Record<SingleTargetKey, number>> = {};
  for (const target of SINGLE_TARGETS) {
    const filePath = path.join(outDir, target.fileName);
    let stats;
    try {
      stats = await fs.stat(filePath);
    } catch {
      throw new Error(
        `Missing ${filePath}. Run "pnpm ${target.script}" or "pnpm build:single" first.`,
      );
    }
    if (!stats.isFile()) {
      throw new Error(
        `Expected ${filePath} to be a file. Run "pnpm ${target.script}" or "pnpm build:single" first.`,
      );
    }
    if (stats.size > CF_MAX_ASSET_BYTES) {
      console.warn(
        `[build:single-index] Warning: ${target.fileName} is ${formatFileSizeMb(stats.size)} (${stats.size} bytes), exceeding Cloudflare Workers Static Assets 25 MiB limit.`,
      );
    }
    fileSizes[target.key] = stats.size;
  }

  const files: Record<SingleTargetKey, number> = {
    eh: fileSizes.eh ?? 0,
    mvp: fileSizes.mvp ?? 0,
    cdn: fileSizes.cdn ?? 0,
  };

  const [{ archiveDate, rowCount }, hasFavicon] = await Promise.all([
    readSubjectMeta(),
    fileExists(FAVICON_SOURCE),
  ]);
  const version = getAppVersion();

  await fs.copyFile(PICO_CSS_SOURCE, path.join(outDir, "pico.classless.min.css"));
  if (hasFavicon) {
    await fs.copyFile(FAVICON_SOURCE, path.join(outDir, "favicon.svg"));
  }

  const html = renderSingleIndexHtml({
    files,
    version,
    archiveDate,
    rowCount,
    hasFavicon,
  });

  await Promise.all([
    fs.writeFile(path.join(outDir, "index.html"), html, "utf8"),
    fs.writeFile(path.join(outDir, ".assetsignore"), "*.zip\n.DS_Store\n", "utf8"),
  ]);
}

const entryPath = process.argv[1];
if (entryPath && pathToFileURL(path.resolve(entryPath)).href === import.meta.url) {
  await buildSingleIndex();
}
