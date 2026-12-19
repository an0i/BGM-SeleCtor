import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { escapeHtml, formatFileSizeMb, renderSingleIndexHtml } from "./build_single_index.ts";

await describe("build_single_index", async () => {
  await it("formats byte counts as decimal MB strings", () => {
    assert.equal(formatFileSizeMb(17597294), "17.6MB");
    assert.equal(formatFileSizeMb(6558689), "6.6MB");
  });

  await it("escapes HTML special characters", () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });

  await it("renders links, dynamic sizes, favicon, sessionStorage copy, and escaped metadata", () => {
    const html = renderSingleIndexHtml({
      files: {
        eh: 17597294,
        mvp: 19104982,
        cdn: 6558689,
      },
      version: `v0.1.0-<script>"x"`,
      archiveDate: "2026-12-08<&>",
      rowCount: 58003,
      hasFavicon: true,
    });

    assert.match(html, /href="\.\/pico\.classless\.min\.css"/);
    assert.match(html, /href="\.\/favicon\.svg"/);
    assert.match(html, /href="\.\/BGM-SeleCtor-eh\.html".*\(17\.6MB\)/);
    assert.match(html, /href="\.\/BGM-SeleCtor-mvp\.html".*\(19\.1MB\)/);
    assert.match(html, /href="\.\/BGM-SeleCtor-cdn\.html".*\(6\.6MB\)/);
    assert.match(html, /https:\/\/github\.com\/an0i\/BGM-SeleCtor\/releases/);
    assert.match(html, /sessionStorage/);
    assert.match(html, /58,003/);
    assert.match(html, /v0\.1\.0-&lt;script&gt;&quot;x&quot;/);
    assert.match(html, /2026-12-08&lt;&amp;&gt;/);
    assert.doesNotMatch(html, /<script>/);
  });
});
