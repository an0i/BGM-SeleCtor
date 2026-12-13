import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import {
  astToSearchParams,
  astToSql,
  astToUrl,
  urlToAst,
  urlToSql,
  type QueryAst,
} from "./index.ts";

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

await describe("url <-> ast -> sql", async () => {
  await it("handles empty queries and missing params", () => {
    assert.equal(astToUrl({}), "");
    assert.equal(astToUrl({}, "https://bgm.example/?foo=1&q=stale"), "https://bgm.example/?foo=1");
    assert.deepEqual(urlToAst(""), {});
    assert.deepEqual(urlToAst("https://bgm.example/?foo=1"), {});
    assert.equal(urlToSql(""), "SELECT *\nFROM subject");
  });

  await it("round-trips complex Chinese/nested WHERE + QUALIFY queries via full URL, query string, URL, and URLSearchParams", async () => {
    const ast: QueryAst = {
      where: {
        logic: "and",
        items: [
          { field: "type", op: "=", value: 2 },
          { field: "tags", op: "has", value: "原创" },
          {
            logic: "or",
            items: [
              { field: "score", op: ">=", value: 8 },
              { field: "name_cn", op: "contains", value: "钢之炼金术师" },
            ],
          },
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
            value: 2,
          },
        ],
      },
      orderBy: [{ field: "score", direction: "desc", nulls: "last" }],
      limit: 5,
      offset: 0,
    };

    const fullUrl = astToUrl(ast, "https://bgm.example/search?tab=anime");
    assert.match(fullUrl, /^https:\/\/bgm\.example\/search\?tab=anime&q=[A-Za-z0-9_-]+$/);
    assert.deepEqual(urlToAst(fullUrl), ast);
    assert.deepEqual(urlToAst(new URL(fullUrl)), ast);

    const queryOnly = astToUrl(ast);
    assert.deepEqual(urlToAst(queryOnly), ast);
    assert.deepEqual(urlToAst(`${queryOnly}#section`), ast);
    assert.deepEqual(urlToAst(astToSearchParams(ast)), ast);

    const sqlFromUrl = urlToSql(fullUrl, { select: "id, name_cn, score, year", from: FROM_PARQUET });
    const sqlFromAst = astToSql(ast, { select: "id, name_cn, score, year", from: FROM_PARQUET });
    assert.equal(sqlFromUrl, sqlFromAst);

    const result = await conn.runAndReadAll(sqlFromUrl);
    assert.equal(result.getRowObjectsJson().length, 5);
  });

  await it("also accepts raw JSON in query param and custom param names", () => {
    const rawJsonUrl = `https://bgm.example/?filter=${encodeURIComponent(JSON.stringify({ limit: 3, offset: 1 }))}`;
    assert.deepEqual(urlToAst(rawJsonUrl, { param: "filter" }), { limit: 3, offset: 1 });
    assert.equal(
      urlToSql(rawJsonUrl, { param: "filter" }),
      "SELECT *\nFROM subject\nLIMIT 3\nOFFSET 1",
    );
  });

  await it("round-trips multi-step CTE chain via URL", () => {
    const ast: QueryAst = {
      steps: [
        {
          name: "step_1",
          where: { logic: "and", items: [{ field: "type", op: "=", value: 2 }] },
          limit: 50,
        },
        {
          where: { logic: "and", items: [{ field: "score", op: ">=", value: 8 }] },
          orderBy: [{ field: "score", direction: "desc", nulls: "last" }],
          limit: 10,
        },
      ],
    };

    const encoded = astToUrl(ast);
    assert.deepEqual(urlToAst(encoded), ast);
    assert.match(urlToSql(encoded), /^WITH step_1 AS \(/);
  });

  await it("round-trips disabled flags on conditions, groups, orderBy, and steps via URL", () => {
    const ast: QueryAst = {
      steps: [
        {
          name: "step_1",
          where: {
            logic: "and",
            items: [
              { field: "type", op: "=", value: 2 },
              { field: "score", op: ">=", value: 8, disabled: true },
              {
                logic: "or",
                disabled: true,
                items: [{ field: "tags", op: "has", value: "科幻" }],
              },
            ],
          },
          orderBy: [{ field: "score", direction: "desc", disabled: true }],
        },
        {
          name: "step_2",
          disabled: true,
          where: { logic: "and", items: [{ field: "year", op: ">=", value: 2020 }] },
        },
        {
          qualify: {
            logic: "and",
            disabled: true,
            items: [
              {
                window: { fn: "row_number", orderBy: [{ field: "score", direction: "desc" }] },
                op: "<=",
                value: 10,
              },
            ],
          },
          limit: 20,
        },
      ],
    };

    const encoded = astToUrl(ast);
    assert.deepEqual(urlToAst(encoded), ast);
    const sql = urlToSql(encoded);
    assert.match(sql, /^WITH step_1 AS \(/);
    assert.doesNotMatch(sql, /step_2/);
    assert.doesNotMatch(sql, /QUALIFY/);
  });

  await it("rejects corrupted base64, invalid JSON, and invalid AST payloads", () => {
    assert.throws(() => urlToAst("?q=!!!not-base64!!!"));
    assert.throws(() => urlToAst(`?q=${encodeURIComponent("{invalid json")}`));
    assert.throws(() => urlToSql(`?q=${encodeURIComponent(JSON.stringify({ limit: -5 }))}`));
  });
});
