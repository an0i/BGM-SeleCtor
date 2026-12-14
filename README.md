# BGM SeleCtor

⚠️⚠️⚠️ 100% 纯 Vibe Coding 产物，不保证代码质量，不保证架构合理，不保证符合任何编程规范，不保证能构建成功，不保证能正常运行，不保证结果正确；不保证跨平台兼容，不保证向后兼容，不保证没有内存泄漏，不保证文档准确，不保证有注释，不保证过测试，不保证长期维护。⚠️⚠️⚠️

在浏览器本地运行的 Bangumi 条目筛选工具。数据取自 [Bangumi Archive](https://github.com/bangumi/Archive)，打包为 Parquet 后由 DuckDB-WASM 在本地执行查询，不依赖后端，也可作为单个 HTML 文件离线打开。

## 下载使用

在 [Releases](https://github.com/an0i/BGM-SeleCtor/releases) 中按需选择文件：

- `BGM-SeleCtor-eh.html`：单文件版，首选。
- `BGM-SeleCtor-mvp.html`：单文件版，`eh` 打不开或浏览器较旧时用这个。
- `BGM-SeleCtor-cdn.html`：单文件版，需联网从 jsDelivr 加载 DuckDB-WASM。
- `BGM-SeleCtor-dist.zip`：常规静态站点打包产物，用于自行部署。

## 几点说明

- **数据范围**：为控制体积，构建时剔除了 `infobox` 和 `summary`，仅收录已有站内排名，或发售/放送日期在近一年内且有评分/收藏记录的条目。
- **查询语义**：「窗口筛选」对应 DuckDB 的 `QUALIFY`；「继续筛选」将多个步骤串联为 `WITH` CTE 链，后一步以上一步的结果为输入。
- **用 LLM 生成查询**：在「查询预览 → JSON」中点击「复制 LLM 提示词」，可将表结构、各列范围与分布、JSON Schema 及抽样条目一并复制给大模型，把生成的 JSON 粘贴回编辑器并点击「应用 JSON」即可执行。
- **封面令牌**：普通条目封面从 Bangumi 公开接口加载；NSFW 封面需通过右上角「封面令牌」填入个人 Access Token，仅保存在当前页面内存中，不持久化。

## 本地开发与构建

环境要求：Node.js（推荐 26+）与 pnpm。

```bash
pnpm install
pnpm dev
```

更新数据集与 LLM 提示词（自动校验 `tmp/dump.zip` 的 SHA-256，无更新时复用缓存）：

```bash
pnpm build:parquet
```

打包：

| 命令                             | 产物                                | 说明                      |
| -------------------------------- | ----------------------------------- | ------------------------- |
| `pnpm build` / `pnpm build:dist` | `dist/`                             | 常规静态站点              |
| `pnpm build:cdn`                 | `dist-single/BGM-SeleCtor-cdn.html` | 单文件版（CDN 加载 WASM） |
| `pnpm build:eh`                  | `dist-single/BGM-SeleCtor-eh.html`  | 离线单文件版（WASM EH）   |
| `pnpm build:mvp`                 | `dist-single/BGM-SeleCtor-mvp.html` | 离线单文件版（WASM MVP）  |
| `pnpm build:all`                 | 以上全部                            | 类型检查并构建全部目标    |

检查与测试：

```bash
pnpm lint
node --test src/query/*.test.ts scripts/*.test.ts
```
