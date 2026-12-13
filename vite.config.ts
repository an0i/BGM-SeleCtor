import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

type BuildTarget = "dist" | "cdn" | "eh" | "mvp";

function getBuildTarget(): BuildTarget {
  const raw = process.env.BUILD_TARGET ?? "dist";
  if (raw === "dist" || raw === "cdn" || raw === "eh" || raw === "mvp") {
    return raw;
  }
  throw new Error(`Unsupported BUILD_TARGET: ${raw}`);
}

function getAppVersion(): string {
  try {
    return execSync("git describe --tags --always", { encoding: "utf8" }).trim();
  } catch {
    return "dev";
  }
}

function readBase64(filePath: string): string {
  return fs.readFileSync(filePath).toString("base64");
}

function readGzipBase64(filePath: string): string {
  return zlib.gzipSync(fs.readFileSync(filePath), { level: 9 }).toString("base64");
}

function dbRuntimeAliasPlugin(target: Exclude<BuildTarget, "dist">): Plugin {
  const replacement = path.resolve(
    target === "cdn" ? "src/dbRuntime.cdn.ts" : "src/dbRuntime.inline.ts",
  );
  return {
    name: "bgm-db-runtime-alias",
    enforce: "pre",
    resolveId(source, importer) {
      if (
        importer &&
        path.resolve(path.dirname(importer), source) === path.resolve("src/dbRuntime.ts")
      ) {
        return replacement;
      }
      return null;
    },
  };
}

function singleFileHtmlPlugin(target: Exclude<BuildTarget, "dist">): Plugin {
  return {
    name: "bgm-singlefile-html",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const htmlEntry = bundle["index.html"];
        if (!htmlEntry || htmlEntry.type !== "asset" || typeof htmlEntry.source !== "string") {
          throw new Error("Missing index.html asset in bundle");
        }

        const jsChunks: string[] = [];
        const cssAssets: string[] = [];

        for (const [fileName, output] of Object.entries(bundle)) {
          if (fileName === "index.html") continue;
          if (output.type === "chunk" && fileName.endsWith(".js")) {
            jsChunks.push(output.code);
            delete bundle[fileName];
          } else if (output.type === "asset" && fileName.endsWith(".css")) {
            cssAssets.push(String(output.source));
            delete bundle[fileName];
          }
        }

        let html = htmlEntry.source;

        const faviconPath = path.resolve("public/favicon.svg");
        if (fs.existsSync(faviconPath)) {
          const faviconDataUrl = `data:image/svg+xml;base64,${readBase64(faviconPath)}`;
          html = html.replace(
            /<link[^>]*rel="icon"[^>]*>/i,
            () => `<link rel="icon" type="image/svg+xml" href="${faviconDataUrl}" />`,
          );
        }

        if (cssAssets.length > 0) {
          const inlineCss = `<style>${cssAssets.join("\n")}</style>`;
          html = html.replace(/<link[^>]*rel="stylesheet"[^>]*>/gi, () => inlineCss);
        }

        const embeddedScripts: string[] = [
          `<script type="text/plain" id="__bgm_parquet__">${readBase64(path.resolve("src/subject.parquet"))}</script>`,
        ];

        if (target === "eh" || target === "mvp") {
          const duckdbDist = path.resolve("node_modules/@duckdb/duckdb-wasm/dist");
          embeddedScripts.push(
            `<script type="text/plain" id="__bgm_worker__">${readGzipBase64(path.join(duckdbDist, `duckdb-browser-${target}.worker.js`))}</script>`,
            `<script type="text/plain" id="__bgm_wasm__">${readGzipBase64(path.join(duckdbDist, `duckdb-${target}.wasm`))}</script>`,
          );
        }

        const safeJs = jsChunks.join("\n").replace(/<\/script/gi, "<\\/script");
        const inlineJs = `${embeddedScripts.join("\n")}\n<script type="module">${safeJs}</script>`;
        html = html.replace(
          /<script[^>]*type="module"[^>]*src="[^"]*"[^>]*><\/script>/i,
          () => inlineJs,
        );

        delete bundle["index.html"];
        this.emitFile({
          type: "asset",
          fileName: `BGM-SeleCtor-${target}.html`,
          source: html,
        });
      },
    },
  };
}

const buildTarget = getBuildTarget();
const isSingleFile = buildTarget !== "dist";

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    ...(isSingleFile ? [dbRuntimeAliasPlugin(buildTarget), singleFileHtmlPlugin(buildTarget)] : []),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(getAppVersion()),
  },
  build: isSingleFile
    ? {
        outDir: "dist-single",
        emptyOutDir: false,
        copyPublicDir: false,
        assetsInlineLimit: Number.MAX_SAFE_INTEGER,
        cssCodeSplit: false,
        modulePreload: false,
        rolldownOptions: {
          output: {
            codeSplitting: false,
          },
        },
      }
    : undefined,
  server: {
    allowedHosts: true,
  },
});
