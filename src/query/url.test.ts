import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import {
  astToShareCode,
  astToShareOutputs,
  astToSql,
  astToUrl,
  hasQueryParam,
  shareInputToAst,
  urlToAst,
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
  await it("handles empty queries and missing params", async () => {
    assert.equal(await astToUrl({}), "");
    assert.equal(
      await astToUrl({}, "https://bgm.example/?foo=1&q=stale"),
      "https://bgm.example/?foo=1",
    );
    assert.deepEqual(await urlToAst(""), {});
    assert.deepEqual(await urlToAst("https://bgm.example/?foo=1"), {});
    assert.equal(hasQueryParam("https://bgm.example/?foo=1"), false);
    assert.equal(hasQueryParam("https://bgm.example/#q=e30"), true);
    assert.equal(astToSql(await urlToAst("")), "SELECT *\nFROM subject");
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

    const fullUrl = await astToUrl(ast, "https://bgm.example/search?tab=anime");
    const uncompressedUrl = await astToUrl(ast, "https://bgm.example/search?tab=anime", {
      compress: false,
    });
    assert.match(fullUrl, /^https:\/\/bgm\.example\/search\?tab=anime&q=z\.[A-Za-z0-9_-]+$/);
    assert.ok(fullUrl.length < uncompressedUrl.length);
    assert.deepEqual(await urlToAst(fullUrl), ast);
    assert.deepEqual(await urlToAst(uncompressedUrl), ast);
    assert.deepEqual(await urlToAst(new URL(fullUrl)), ast);

    const queryOnly = await astToUrl(ast);
    assert.deepEqual(await urlToAst(queryOnly), ast);
    assert.deepEqual(await urlToAst(`${queryOnly}#section`), ast);
    assert.deepEqual(await urlToAst(new URL(fullUrl).searchParams), ast);

    const sqlFromUrl = astToSql(await urlToAst(fullUrl), {
      select: "id, name_cn, score, year",
      from: FROM_PARQUET,
    });
    const sqlFromAst = astToSql(ast, { select: "id, name_cn, score, year", from: FROM_PARQUET });
    assert.equal(sqlFromUrl, sqlFromAst);

    const result = await conn.runAndReadAll(sqlFromUrl);
    assert.equal(result.getRowObjectsJson().length, 5);
  });

  await it("also accepts raw JSON in query param and custom param names", async () => {
    const rawJsonUrl = `https://bgm.example/?filter=${encodeURIComponent(JSON.stringify({ limit: 3, offset: 1 }))}`;
    assert.deepEqual(await urlToAst(rawJsonUrl, { param: "filter" }), { limit: 3, offset: 1 });
    assert.equal(
      astToSql(await urlToAst(rawJsonUrl, { param: "filter" })),
      "SELECT *\nFROM subject\nLIMIT 3\nOFFSET 1",
    );
  });

  await it("round-trips multi-step CTE chain via URL", async () => {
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

    const encoded = await astToUrl(ast);
    assert.deepEqual(await urlToAst(encoded), ast);
    assert.match(astToSql(await urlToAst(encoded)), /^WITH step_1 AS \(/);
  });

  await it("round-trips disabled flags on conditions, groups, orderBy, and steps via URL", async () => {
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

    const encoded = await astToUrl(ast);
    assert.deepEqual(await urlToAst(encoded), ast);
    const sql = astToSql(await urlToAst(encoded));
    assert.match(sql, /^WITH step_1 AS \(/);
    assert.doesNotMatch(sql, /step_2/);
    assert.doesNotMatch(sql, /QUALIFY/);
  });

  await it("rejects corrupted base64, corrupted compressed streams, invalid JSON, and invalid AST payloads", async () => {
    await assert.rejects(() => urlToAst("?q=!!!not-base64!!!"));
    await assert.rejects(() => urlToAst("?q=z."));
    await assert.rejects(() => urlToAst("?q=z.!!!not-base64!!!"));
    await assert.rejects(() => urlToAst("?q=z.AAAA"));
    await assert.rejects(() => urlToAst(`?q=${encodeURIComponent("{invalid json")}`));
    await assert.rejects(() => urlToAst(`?q=${encodeURIComponent(JSON.stringify({ limit: -5 }))}`));
  });

  await it("supports cross-environment share codes and flexible import inputs (https, file, hash, q=, bare, JSON, legacy uncompressed)", async () => {
    const ast: QueryAst = {
      where: {
        logic: "and",
        items: [
          { field: "type", op: "=", value: 2 },
          { field: "tags", op: "has", value: "科幻" },
        ],
      },
      orderBy: [{ field: "score", direction: "desc", nulls: "last" }],
      limit: 20,
    };

    const { shareCode, shareUrl: httpsUrl } = await astToShareOutputs(
      ast,
      "https://bgm.example/selector/",
    );
    const legacyShareCode = await astToShareCode(ast, { compress: false });
    assert.match(shareCode, /^q=z\.[A-Za-z0-9_-]+$/);
    assert.match(legacyShareCode, /^q=[A-Za-z0-9_-]+$/);
    assert.ok(shareCode.length < legacyShareCode.length);
    const bareValue = shareCode.slice(2);
    const legacyBareValue = legacyShareCode.slice(2);

    const fileUrl = await astToUrl(ast, "file:///Users/demo/Downloads/BGM-SeleCtor-eh.html");
    const hashUrl = `https://bgm.example/selector/#${shareCode}`;

    assert.deepEqual(await shareInputToAst(shareCode), ast);
    assert.deepEqual(await shareInputToAst(legacyShareCode), ast);
    assert.deepEqual(await shareInputToAst(`?${shareCode}`), ast);
    assert.deepEqual(await shareInputToAst(`#${shareCode}`), ast);
    assert.deepEqual(await shareInputToAst(bareValue), ast);
    assert.deepEqual(await shareInputToAst(legacyBareValue), ast);
    assert.deepEqual(await shareInputToAst(httpsUrl), ast);
    assert.deepEqual(await shareInputToAst(fileUrl), ast);
    assert.deepEqual(await shareInputToAst(hashUrl), ast);
    assert.deepEqual(await shareInputToAst(JSON.stringify(ast)), ast);
    assert.deepEqual(await shareInputToAst(`  ${httpsUrl}\n`), ast);
    assert.deepEqual(await urlToAst(hashUrl), ast);
    assert.deepEqual(await urlToAst(`#${shareCode}`), ast);

    // Empty query skips compression since plain base64url ("e30") is shorter
    const emptyCode = await astToShareCode({});
    assert.equal(emptyCode, "q=e30");
    assert.deepEqual(await shareInputToAst(emptyCode), {});
    const emptyUrl = await astToUrl({}, "https://bgm.example/", { includeEmpty: true });
    assert.equal(emptyUrl, "https://bgm.example/?q=e30");
    assert.deepEqual(await shareInputToAst(emptyUrl), {});

    // Invalid or empty import inputs throw clear errors
    await assert.rejects(() => shareInputToAst(""));
    await assert.rejects(() => shareInputToAst("   "));
    await assert.rejects(() => shareInputToAst("https://bgm.example/"));
    await assert.rejects(() => shareInputToAst("file:///Users/demo/BGM-SeleCtor-eh.html"));
    await assert.rejects(() => shareInputToAst("?foo=1"));
    await assert.rejects(() => shareInputToAst("q="));
    await assert.rejects(() => shareInputToAst("z.AAAA"));
    await assert.rejects(() => shareInputToAst("not-a-valid-query"));
  });
});
