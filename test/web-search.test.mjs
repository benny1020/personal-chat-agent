import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeHtml,
  formatCitations,
  parseDuckDuckGoHtml,
  unwrapResultUrl,
  webSearchCatalog,
  webSearchTools,
} from "../app/mac/web-search.mjs";
import { catalog } from "../app/mac/store.mjs";

const fixture = `
<div class="result results_links results_links_deep web-result">
  <h2 class="result__title">
    <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.example.com%2Fnews%3Fa%3D1%26b%3D2&amp;rut=abc">서울 &amp; <b>날씨</b> 소식</a>
  </h2>
  <a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">오늘 서울은 <b>맑음</b> &quot;최고 21도&quot;</a>
</div>
<div class="result results_links web-result">
  <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.example.com%2Fnews%3Fa%3D1%26b%3D2&amp;rut=def">중복 결과</a>
  <a class="result__snippet" href="#">중복</a>
</div>
<div class="result results_links web-result">
  <a class="result__a" href="https://ko.wikipedia.org/wiki/%EC%84%9C%EC%9A%B8">서울 - 위키백과</a>
</div>
<div class="result results_links web-result">
  <a class="result__a" href="//duckduckgo.com/l/?uddg=javascript%3Aalert(1)">위험한 링크</a>
</div>`;

test("parses, unwraps, dedupes and drops non-http results", () => {
  const results = parseDuckDuckGoHtml(fixture);
  assert.deepEqual(results, [
    {
      index: 1,
      title: "서울 & 날씨 소식",
      url: "https://www.example.com/news?a=1&b=2",
      domain: "example.com",
      snippet: '오늘 서울은 맑음 "최고 21도"',
    },
    {
      index: 2,
      title: "서울 - 위키백과",
      url: "https://ko.wikipedia.org/wiki/%EC%84%9C%EC%9A%B8",
      domain: "ko.wikipedia.org",
      snippet: "",
    },
  ]);
  assert.equal(parseDuckDuckGoHtml(fixture, 1).length, 1);
  assert.equal(unwrapResultUrl("//duckduckgo.com/html/?q=x"), null);
  assert.equal(decodeHtml("a &#8212; b&nbsp;c"), "a — b c");
});

test("citation block is a fixed golden format", () => {
  assert.equal(
    formatCitations(parseDuckDuckGoHtml(fixture)),
    [
      "출처:",
      "[1] 서울 & 날씨 소식 — example.com",
      "https://www.example.com/news?a=1&b=2",
      "[2] 서울 - 위키백과 — ko.wikipedia.org",
      "https://ko.wikipedia.org/wiki/%EC%84%9C%EC%9A%B8",
    ].join("\n"),
  );
  assert.equal(formatCitations([]), "출처: 검색 결과가 없어요.");
});

test("tool sends only the query and returns numbered sources", async () => {
  const calls = [];
  const [tool] = webSearchTools(async (url, init) => {
    calls.push([String(url), init]);
    return { ok: true, status: 200, text: async () => fixture };
  });
  const out = await tool.run(
    tool.parameters.parse({ query: "서울 날씨", freshness: "day" }),
  );
  assert.equal(
    calls[0][0],
    "https://html.duckduckgo.com/html/?q=%EC%84%9C%EC%9A%B8+%EB%82%A0%EC%94%A8&df=d",
  );
  assert.equal(out.source, "DuckDuckGo");
  assert.equal(out.results.length, 2);
  assert.match(out.citations, /^\[1\]|출처:/);
  assert.match(out.guidance, /\[번호\]/);
  assert.equal(tool.summary({ query: "서울 날씨" }), "DuckDuckGo · 서울 날씨");
});

test("empty results and failures are reported, not invented", async () => {
  const [empty] = webSearchTools(async () => ({
    ok: true,
    status: 200,
    text: async () => "<html>no results</html>",
  }));
  const out = await empty.run(
    empty.parameters.parse({ query: "없는것", freshness: null }),
  );
  assert.deepEqual(out.results, []);
  assert.match(out.guidance, /검색 결과가 없습니다/);

  const [broken] = webSearchTools(async () => {
    throw Error("offline");
  });
  await assert.rejects(
    broken.run(broken.parameters.parse({ query: "x", freshness: null })),
    /웹 검색에 연결할 수 없어요/,
  );
  const [httpError] = webSearchTools(async () => ({
    ok: false,
    status: 503,
    text: async () => "",
  }));
  await assert.rejects(
    httpError.run(httpError.parameters.parse({ query: "x", freshness: null })),
    /HTTP 503/,
  );
});

test("web_search is registered in the approval catalog as ask-first", () => {
  assert.deepEqual(webSearchCatalog, [
    {
      id: "web_search",
      title: "웹 검색",
      scope: "검색어만 DuckDuckGo에 전달, 결과와 출처 반환",
      initial: "ask",
    },
  ]);
  assert.ok(catalog.some((item) => item.id === "web_search"));
});
