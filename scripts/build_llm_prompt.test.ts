import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { after, before, describe, it } from "node:test";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import {
  FIELD_NAMES,
  QueryAstSchema,
  SUBJECT_SUB_TYPE_ENTRIES,
  astToSql,
} from "../src/query/index.ts";
import {
  EXAMPLE_MULTI_STEP_AST,
  EXAMPLE_SINGLE_STEP_AST,
  buildLlmQueryPrompt,
  collectPromptContext,
} from "./build_llm_prompt.ts";

let instance: DuckDBInstance;
let conn: DuckDBConnection;

before(async () => {
  instance = await DuckDBInstance.create(":memory:");
  conn = await instance.connect();
  await conn.run("CREATE TABLE subject AS SELECT * FROM read_parquet('src/subject.parquet')");
});

after(() => {
  conn.closeSync();
  instance.closeSync();
});

await describe("build_llm_prompt", async () => {
  await it("keeps embedded example ASTs valid against QueryAstSchema and executable in DuckDB", async () => {
    for (const example of [EXAMPLE_SINGLE_STEP_AST, EXAMPLE_MULTI_STEP_AST]) {
      const parsed = QueryAstSchema.parse(example);
      const sql = astToSql(parsed);
      const result = await conn.runAndReadAll(sql);
      assert.ok(Array.isArray(result.getRowObjectsJson()));
    }
  });

  await it("collects per-column distributions, ranges, and 5 random sample rows", async () => {
    const context = await collectPromptContext(conn, {
      archiveCreatedAt: "2026-12-08T21:03:35Z",
      sampleSize: 5,
    });

    assert.equal(context.sampleRows.length, 5);
    assert.ok(context.rowCount > 0);

    const statsByCol = new Map(context.columnStats.map((s) => [s.column, s]));
    for (const fieldName of FIELD_NAMES) {
      assert.ok(statsByCol.has(fieldName), `Missing column stats for ${fieldName}`);
    }

    const scoreStats = statsByCol.get("score");
    assert.equal(scoreStats?.kind, "number");
    assert.ok(scoreStats.min !== null && scoreStats.max !== null && scoreStats.p50 !== null);

    const metaStats = statsByCol.get("meta_tags");
    assert.equal(metaStats?.kind, "list");
    assert.ok(metaStats.topValues.length > 0);

    const tagStats = statsByCol.get("tags");
    assert.equal(tagStats?.kind, "list");
    assert.ok(tagStats.topValues.length > 0);

    const prompt = buildLlmQueryPrompt(context);
    assert.match(prompt, /表名：`subject`/);
    assert.match(prompt, /数据快照时间：2026-12-08/);
    assert.match(prompt, /范围与数据分布/);
    assert.match(prompt, /高频 `meta_tags`/);
    assert.match(prompt, /高频 `tags`/);
    assert.match(prompt, /当前数据库随机抽样条目（5 条）/);

    for (const fieldName of FIELD_NAMES) {
      assert.ok(prompt.includes(`\`${fieldName}\``), `Prompt missing field ${fieldName}`);
    }

    for (const entry of SUBJECT_SUB_TYPE_ENTRIES) {
      assert.ok(prompt.includes(`"${entry.value}"`), `Prompt missing sub_type ${entry.value}`);
    }

    for (const row of context.sampleRows) {
      const id = Number(row.id);
      assert.ok(prompt.includes(`"id": ${id}`), `Prompt missing sample row ${id}`);
    }
  });

  await it("matches the generated static src/subject.prompt.md artifact", async () => {
    const content = await fs.readFile("src/subject.prompt.md", "utf8");
    assert.match(content, /# 任务说明/);
    assert.match(content, /### 表结构、取值范围与数据分布/);
    assert.match(content, /## 4\. 当前数据库随机抽样条目（5 条）/);
    for (const fieldName of FIELD_NAMES) {
      assert.ok(content.includes(`\`${fieldName}\``), `Static prompt missing field ${fieldName}`);
    }
  });
});
