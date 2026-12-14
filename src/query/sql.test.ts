import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import { astToSql, parseQueryAst, type QueryAst } from "./index.ts";

const FROM_PARQUET = "read_parquet('src/subject.parquet')";

let instance: DuckDBInstance;
let conn: DuckDBConnection;

before(async () => {
  instance = await DuckDBInstance.create(":memory:");
  conn = await instance.connect();
});

after(() => {
  conn.closeSync();
  instance.closeSync();
});

async function runQuery(ast: QueryAst, select = "id, type, name, name_cn, score, year") {
  const sql = astToSql(ast, { select, from: FROM_PARQUET });
  const result = await conn.runAndReadAll(sql);
  return { sql, rows: result.getRowObjectsJson() };
}

await describe("astToSql / parseQueryAst", async () => {
  await it("compiles empty query and ignores empty condition groups", () => {
    assert.equal(astToSql({}), "SELECT *\nFROM subject");
    assert.equal(
      astToSql({
        where: { logic: "and", items: [{ logic: "or", items: [] }] },
        qualify: { logic: "or", items: [] },
      }),
      "SELECT *\nFROM subject",
    );
  });

  await it("compiles nested WHERE groups with AND / OR / NOT and executes on subject.parquet", async () => {
    const ast: QueryAst = {
      where: {
        logic: "and",
        items: [
          { field: "type", op: "=", value: 2 },
          {
            logic: "or",
            items: [
              { field: "score", op: ">=", value: 8.5 },
              { field: "rank", op: "<=", value: 50 },
            ],
          },
          {
            logic: "and",
            not: true,
            items: [{ field: "nsfw", op: "=", value: true }],
          },
        ],
      },
      orderBy: [
        { field: "score", direction: "desc", nulls: "last" },
        { field: "id", direction: "asc" },
      ],
      limit: 10,
      offset: 5,
    };

    const { sql, rows } = await runQuery(ast);
    assert.equal(
      sql,
      [
        "SELECT id, type, name, name_cn, score, year",
        `FROM ${FROM_PARQUET}`,
        "WHERE type = 2 AND (score >= 8.5 OR rank <= 50) AND NOT (nsfw = TRUE)",
        "ORDER BY score DESC NULLS LAST, id ASC",
        "LIMIT 10",
        "OFFSET 5",
      ].join("\n"),
    );
    assert.equal(rows.length, 10);
    for (const row of rows) {
      assert.equal(row.type, 2);
    }
  });

  await it("supports string LIKE operators with special character escaping", async () => {
    const { sql, rows } = await runQuery({
      where: {
        logic: "and",
        items: [
          { field: "name_cn", op: "contains", value: "钢之炼金术师" },
          { field: "name", op: "not_contains", value: "100%_test'quote\\" },
        ],
      },
      limit: 5,
    });

    assert.match(sql, /name_cn ILIKE '%钢之炼金术师%' ESCAPE '\\'/);
    assert.match(sql, /name NOT ILIKE '%100\\%\\_test''quote\\\\%' ESCAPE '\\'/);
    assert.ok(rows.length > 0);
  });

  await it("supports date, between, in, not_in, is_null, is_not_null", async () => {
    const { sql, rows } = await runQuery({
      where: {
        logic: "and",
        items: [
          { field: "type", op: "in", value: [2, 4] },
          { field: "year", op: "not_in", value: [1999, 2000] },
          { field: "date", op: "between", value: ["2023-01-01", "2023-12-31"] },
          { field: "rank", op: "is_not_null" },
          { field: "name_cn", op: "is_not_null" },
        ],
      },
      limit: 5,
    });

    assert.match(sql, /date BETWEEN DATE '2023-01-01' AND DATE '2023-12-31'/);
    assert.match(sql, /type IN \(2, 4\)/);
    assert.match(sql, /rank IS NOT NULL/);
    assert.equal(rows.length, 5);
  });

  await it("supports string_list (meta_tags) and tag_list (tags) operators", async () => {
    const { rows } = await runQuery({
      where: {
        logic: "and",
        items: [
          { field: "type", op: "=", value: 2 },
          { field: "meta_tags", op: "has", value: "TV" },
          { field: "meta_tags", op: "has_any", value: ["原创", "漫改"] },
          { field: "tags", op: "has_all", value: ["原创", "TV"] },
          { field: "tags", op: "not_has", value: "__nonexistent_tag__" },
          { field: "tags", op: "is_not_empty" },
        ],
      },
      limit: 5,
    });

    assert.ok(rows.length > 0);
  });

  await it("supports QUALIFY with window functions and nested groups", async () => {
    const json = JSON.stringify({
      where: {
        logic: "and",
        items: [
          { field: "type", op: "=", value: 2 },
          { field: "year", op: "between", value: [2022, 2024] },
          { field: "score", op: "is_not_null" },
        ],
      },
      qualify: {
        logic: "and",
        items: [
          {
            window: {
              fn: "row_number",
              partitionBy: ["year"],
              orderBy: [{ field: "score", direction: "desc", nulls: "last" }],
            },
            op: "<=",
            value: 3,
          },
          {
            window: {
              fn: "avg",
              field: "score",
              partitionBy: ["year"],
            },
            op: ">",
            value: 5,
          },
        ],
      },
      orderBy: [
        { field: "year", direction: "desc" },
        { field: "score", direction: "desc" },
      ],
    });

    const sql = astToSql(parseQueryAst(JSON.parse(json)), {
      select: "id, year, score",
      from: FROM_PARQUET,
    });
    const result = await conn.runAndReadAll(sql);
    const rows = result.getRowObjectsJson();

    assert.match(
      sql,
      /QUALIFY ROW_NUMBER\(\) OVER \(PARTITION BY year ORDER BY score DESC NULLS LAST\) <= 3/,
    );
    assert.match(sql, /AVG\(score\) OVER \(PARTITION BY year\) > 5/);
    // 2022, 2023, 2024 -> at most 3 per year = 9 rows
    assert.equal(rows.length, 9);
  });

  await it("supports COUNT(*) and MIN(date) window functions in QUALIFY", async () => {
    const { rows } = await runQuery(
      {
        where: {
          logic: "and",
          items: [
            { field: "type", op: "=", value: 2 },
            { field: "year", op: "=", value: 2023 },
            { field: "date", op: "is_not_null" },
          ],
        },
        qualify: {
          logic: "and",
          items: [
            {
              window: { fn: "count", partitionBy: ["month"] },
              op: ">=",
              value: 10,
            },
            {
              window: { fn: "min", field: "date", partitionBy: ["month"] },
              op: ">=",
              value: "2023-01-01",
            },
          ],
        },
        limit: 5,
      },
      "id, month, date",
    );

    assert.equal(rows.length, 5);
  });

  await it("compiles multi-step CTE chains and executes on subject.parquet", async () => {
    const ast: QueryAst = {
      steps: [
        {
          name: "top_anime",
          where: {
            logic: "and",
            items: [
              { field: "type", op: "=", value: 2 },
              { field: "score", op: ">=", value: 7.5 },
            ],
          },
          qualify: {
            logic: "and",
            items: [
              {
                window: {
                  fn: "row_number",
                  partitionBy: ["type"],
                  orderBy: [{ field: "score", direction: "desc", nulls: "last" }],
                },
                op: "<=",
                value: 100,
              },
            ],
          },
        },
        {
          where: {
            logic: "and",
            items: [{ field: "favorite_total", op: ">=", value: 5000 }],
          },
          orderBy: [
            { field: "favorite_total", direction: "desc" },
            { field: "score", direction: "desc", nulls: "last" },
          ],
          limit: 10,
        },
      ],
    };

    const { sql, rows } = await runQuery(ast);
    assert.match(sql, /^WITH top_anime AS \(/);
    assert.match(sql, /FROM top_anime/);
    assert.match(sql, /WHERE favorite_total >= 5000/);
    assert.equal(rows.length, 10);

    // Also verify count query wrapping a WITH CTE subquery works in DuckDB
    const countInner = astToSql(
      {
        steps: [ast.steps![0], { where: ast.steps![1].where }],
      },
      { select: "1", from: FROM_PARQUET },
    );
    const countRes = await conn.runAndReadAll(
      `SELECT count(*)::INTEGER AS total FROM (${countInner})`,
    );
    const total = Number(countRes.getRowObjectsJson()[0].total);
    assert.ok(total >= 10 && total <= 100);
  });

  await it("skips disabled conditions, groups, orderBy items, and CTE steps when compiling SQL", async () => {
    const ast: QueryAst = {
      steps: [
        {
          name: "s1",
          where: {
            logic: "and",
            items: [
              { field: "type", op: "=", value: 2 },
              { field: "score", op: ">=", value: 9.9, disabled: true },
              {
                logic: "or",
                disabled: true,
                items: [{ field: "year", op: "=", value: 1900 }],
              },
            ],
          },
          qualify: {
            logic: "and",
            items: [
              {
                window: {
                  fn: "row_number",
                  orderBy: [
                    { field: "rank", direction: "asc", disabled: true },
                    { field: "score", direction: "desc", nulls: "last" },
                  ],
                },
                op: "<=",
                value: 20,
              },
              {
                window: { fn: "count" },
                op: ">=",
                value: 999999,
                disabled: true,
              },
            ],
          },
        },
        {
          name: "s2",
          disabled: true,
          where: {
            logic: "and",
            items: [{ field: "id", op: "=", value: -1 }],
          },
        },
        {
          where: {
            logic: "and",
            items: [{ field: "nsfw", op: "=", value: false }],
          },
          orderBy: [
            { field: "id", direction: "asc", disabled: true },
            { field: "score", direction: "desc", nulls: "last" },
          ],
          limit: 5,
        },
      ],
    };

    const { sql, rows } = await runQuery(ast);
    assert.match(sql, /^WITH s1 AS \(/);
    assert.doesNotMatch(sql, /\bs2\b/);
    assert.doesNotMatch(sql, /9\.9/);
    assert.doesNotMatch(sql, /1900/);
    assert.doesNotMatch(sql, /999999/);
    assert.doesNotMatch(sql, /rank ASC/);
    assert.doesNotMatch(sql, /id ASC/);
    assert.match(sql, /FROM s1/);
    assert.equal(rows.length, 5);

    // When all steps are disabled, compiles to unfiltered SELECT
    assert.equal(
      astToSql({
        steps: [
          {
            name: "s1",
            disabled: true,
            where: { logic: "and", items: [{ field: "type", op: "=", value: 2 }] },
          },
          { disabled: true, limit: 10 },
        ],
      }),
      "SELECT *\nFROM subject",
    );
  });

  await it("compiles sub_type directly to (type, platform) predicates on subject.parquet", async () => {
    const tv = await runQuery(
      {
        where: { logic: "and", items: [{ field: "sub_type", op: "=", value: "动画 · TV" }] },
        limit: 10,
      },
      "id, type, platform",
    );
    assert.match(tv.sql, /WHERE \(type = 2 AND platform = 1\)/);
    assert.equal(tv.rows.length, 10);
    for (const row of tv.rows) {
      assert.equal(row.type, 2);
      assert.equal(row.platform, 1);
    }

    const jp = await runQuery(
      {
        where: { logic: "and", items: [{ field: "sub_type", op: "=", value: "三次元 · 日剧" }] },
        limit: 10,
      },
      "id, type, platform",
    );
    assert.match(jp.sql, /WHERE \(type = 6 AND platform = 1\)/);
    assert.equal(jp.rows.length, 10);
    for (const row of jp.rows) {
      assert.equal(row.type, 6);
      assert.equal(row.platform, 1);
    }

    const inAnime = await runQuery(
      {
        where: {
          logic: "and",
          items: [
            { field: "sub_type", op: "in", value: ["动画 · TV", "动画 · 剧场版", "动画 · 其他"] },
          ],
        },
        limit: 10,
      },
      "id, type, platform",
    );
    assert.match(
      inAnime.sql,
      /WHERE \(type = 2 AND \(platform IN \(1, 3\) OR platform IS NULL\)\)/,
    );
    assert.equal(inAnime.rows.length, 10);

    const notEq = await runQuery(
      {
        where: {
          logic: "and",
          items: [
            { field: "type", op: "=", value: 2 },
            { field: "sub_type", op: "!=", value: "动画 · TV" },
            { field: "platform", op: "is_null" },
          ],
        },
        limit: 5,
      },
      "id, type, platform",
    );
    assert.equal(notEq.rows.length, 5);

    const musicNull = await runQuery(
      {
        where: {
          logic: "and",
          items: [
            { field: "type", op: "=", value: 3 },
            { field: "sub_type", op: "is_null" },
          ],
        },
        limit: 5,
      },
      "id, type",
    );
    assert.match(musicNull.sql, /type NOT IN \(1, 2, 4, 6\)/);
    assert.equal(musicNull.rows.length, 5);
  });

  await it("rejects invalid fields, mismatched operators/values, and SQL injection attempts", () => {
    assert.throws(() =>
      parseQueryAst({
        where: { logic: "and", items: [{ field: "id; DROP TABLE subject", op: "=", value: 1 }] },
      }),
    );
    assert.throws(() =>
      parseQueryAst({
        where: { logic: "and", items: [{ field: "score", op: "contains", value: "8" }] },
      }),
    );
    assert.throws(() =>
      parseQueryAst({
        where: { logic: "and", items: [{ field: "date", op: "=", value: "2023-02-30" }] },
      }),
    );
    assert.throws(() =>
      parseQueryAst({
        qualify: {
          logic: "and",
          items: [{ window: { fn: "row_number", field: "score" }, op: "<=", value: 5 }],
        },
      }),
    );
    assert.throws(() => parseQueryAst({ limit: -1 }));
    assert.throws(() => parseQueryAst({ steps: [] }));
    assert.throws(() => parseQueryAst({ steps: [{ name: "bad name; DROP TABLE subject" }, {}] }));
    assert.throws(() => parseQueryAst({ steps: [{ name: "subject" }, {}] }));
    assert.throws(() => parseQueryAst({ steps: [{ name: "s1" }, { name: "s1" }, {}] }));
    assert.throws(() => parseQueryAst({ limit: 5, steps: [{ limit: 5 }] }));
  });
});
