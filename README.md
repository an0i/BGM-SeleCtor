# BGM SeleCtor

一个在浏览器本地运行的 Bangumi 条目筛选工具。数据取自 [Bangumi Archive](https://github.com/bangumi/Archive)，离线整理为 Parquet 文件后，由 DuckDB-WASM 在浏览器内直接执行查询，不依赖后端服务，也可以打包成单个 HTML 文件离线打开。

## 使用说明

### 1. 构建筛选条件

- **筛选条件**：支持按条目类型、细分类型（如 `动画 · TV`、`书籍 · 漫画`）、原名/中文名、评分、各分段评分人数、排名、日期/年月、收藏人数、公共标签（`meta_tags`）、用户标签（`tags`）、NSFW、系列等字段筛选。
- **嵌套逻辑**：可以添加嵌套条件组，在 `AND` / `OR` 之间切换，或对整组条件取反。
- **标签补全**：选择公共标签或用户标签时，输入框会基于当前库中的标签频次提供候选提示。
- **临时禁用**：单条条件、条件组、排序项以及查询步骤都支持点击眼睛图标临时禁用，方便调试对比而不必删掉重写。

### 2. 窗口筛选与多步筛选

- **窗口筛选**：支持 `row_number`、`rank`、`dense_rank`、`percent_rank`、`cume_dist` 以及 `count`、`sum`、`avg`、`min`、`max`，可配合分组（`PARTITION BY`）与组内排序，例如「每年排名前 3 的动画」（底层编译为 DuckDB 的 `QUALIFY`）。
- **多步筛选**：点击「继续筛选」可以串联多个步骤，每一步都以上一步的筛选结果作为输入（底层编译为 SQL `WITH` CTE 链）。
- 如果不太熟悉用法，可以点击顶部工具栏的「嵌套与窗口示例」查看一个包含嵌套条件、窗口排名和两步筛选的现成例子。

### 3. 查询预览、分享与 LLM 辅助

展开底部的「查询预览」可以看到当前条件对应的查询内容：

- **SQL**：查看实际执行的 DuckDB SQL，并支持一键复制。
- **JSON**：查看或手动编辑结构化查询 JSON，修改后点击「应用 JSON」即可同步回界面。
- **复制 LLM Prompt**：在 JSON 标签页点击「复制 LLM Prompt」，会把当前数据库的表结构、各列取值范围与分布、查询 JSON 规则以及 5 条抽样数据一起复制到剪贴板。将其发给大语言模型并附上自然语言需求，把返回的 JSON 粘贴回来点击「应用 JSON」即可执行。
- **链接分享**：查询状态会自动编码到页面 URL 的 `q` 参数中，也可以点击「复制链接」直接分享给别人。

### 4. 结果列表、统计与封面

- **分页与详情**：结果默认每页展示 50 条；点击条目卡片可打开详情弹窗，查看完整标签与 1–10 分评分分布；点击标签可直接复制标签名。
- **统计开关**：结果栏默认只查当前页以保持响应速度；勾选「统计」后会额外计算命中总数，以及排名、评分、评分人数、收藏人数的均值与中位数。
- **NSFW 封面**：普通条目封面直接从 Bangumi 公开接口加载。如需加载 NSFW 条目封面，可点击右上角「封面令牌」填入个人 Bangumi Access Token（仅保存在当前页面内存中，不会持久化存储）。

## 数据说明

内置数据集由 [scripts/build_subject_parquet.ts](scripts/build_subject_parquet.ts) 从 Bangumi Archive 自动转换生成，顶部工具栏会显示当前快照日期与条目总数。

为了控制本地文件体积，构建时剔除了 `infobox` 和 `summary`，展平了评分与收藏明细，仅保留满足以下任一条件的条目：

- 已有站内排名（`rank IS NOT NULL`）；
- 或发售/放送日期在近一年内，且存在评分或收藏记录。

## 开发与构建

环境要求：Node.js（推荐 26+）与 pnpm。

```bash
# 安装依赖
pnpm install

# 启动本地开发服务器
pnpm dev
```

### 更新数据与 Prompt

```bash
# 拉取最新 Bangumi Archive，重新生成 src/subject.parquet、src/subject.meta.json 和 src/subject.prompt.md
pnpm build:parquet
```

脚本会校验本地 `tmp/dump.zip` 的 SHA-256，如果远端归档没有变化会直接复用缓存。

### 打包产物

| 命令 | 输出目录 / 文件 | 说明 |
| --- | --- | --- |
| `pnpm build` / `pnpm build:dist` | `dist/` | 常规静态站点部署产物 |
| `pnpm build:cdn` | `dist-single/BGM-SeleCtor-cdn.html` | 单文件 HTML，内嵌数据，DuckDB-WASM 从 CDN 加载 |
| `pnpm build:eh` | `dist-single/BGM-SeleCtor-eh.html` | 完全离线单文件 HTML（WASM EH 版本，适合现代浏览器） |
| `pnpm build:mvp` | `dist-single/BGM-SeleCtor-mvp.html` | 完全离线单文件 HTML（WASM MVP 版本，兼容性更广） |
| `pnpm build:all` | 以上全部 | 类型检查并一次性构建全部目标 |

### 检查与测试

```bash
# 代码检查
pnpm lint

# 运行查询编译、URL 编解码与 Prompt 构建测试
node --test src/query/*.test.ts scripts/*.test.ts
```
