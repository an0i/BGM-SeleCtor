import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import { astToSql, jsonToSql, type QueryAst } from "./index.ts";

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

await describe("astToSql / jsonToSql", async () => {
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

    const sql = jsonToSql(json, {
      select: "id, year, score",
      from: FROM_PARQUET,
    });
    const result = await conn.runAndReadAll(sql);
    const rows = result.getRowObjectsJson();

    assert.match(sql, /QUALIFY ROW_NUMBER\(\) OVER \(PARTITION BY year ORDER BY score DESC NULLS LAST\) <= 3/);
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

  await it("rejects invalid fields, mismatched operators/values, and SQL injection attempts", () => {
    assert.throws(() => jsonToSql({ where: { logic: "and", items: [{ field: "id; DROP TABLE subject", op: "=", value: 1 }] } }));
    assert.throws(() => jsonToSql({ where: { logic: "and", items: [{ field: "score", op: "contains", value: "8" }] } }));
    assert.throws(() => jsonToSql({ where: { logic: "and", items: [{ field: "date", op: "=", value: "2023-02-30" }] } }));
    assert.throws(() => jsonToSql({ qualify: { logic: "and", items: [{ window: { fn: "row_number", field: "score" }, op: "<=", value: 5 }] } }));
    assert.throws(() => jsonToSql({ limit: -1 }));
  });
});
