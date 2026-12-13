import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { openStore } from "../app/mac/store.mjs";
import { createService } from "../app/mac/service.mjs";
import {
  artifactTools,
  createArtifact,
  editArtifact,
  exportArtifact,
  parseCsv,
  readArtifact,
  renderArtifactHtml,
  renderMarkdown,
  resolveSharedArtifact,
  sanitizeWebHtml,
  shareArtifact,
} from "../app/mac/artifacts.mjs";

const registry = (defs) =>
  Object.fromEntries(
    defs.map((d) => [d.name, (args) => d.run(d.parameters.parse(args))]),
  );

test("document artifact is created, read back and versioned on edit", () => {
  const store = openStore(":memory:");
  const tools = registry(artifactTools(store.organizer));
  const created = tools.artifact_create({
    kind: "document",
    title: "여행 계획",
    content: "# 제주\n\n- **항공** 예약\n- 숙소",
  });
  assert.equal(created.version, 1);
  const read = tools.artifact_read({ id: created.id });
  assert.equal(read.kind, "document");
  assert.match(read.content, /# 제주/);
  // Library listing carries it as an artifact item.
  assert.equal(store.organizer.list().items[0].kind, "artifact");
  const edited = tools.artifact_edit({
    id: created.id,
    content: "# 제주\n\n- 항공 완료",
    expectedVersion: 1,
  });
  assert.equal(edited.version, 2);
  assert.throws(
    () =>
      tools.artifact_edit({
        id: created.id,
        content: "덮어쓰기",
        expectedVersion: 1,
      }),
    /현재 버전은 2/,
  );
  store.close();
});

test("golden HTML export for document, deck and sheet", () => {
  assert.equal(
    renderMarkdown("# 제목\n\n본문 **강조**와 `코드`\n\n- 하나\n- 둘"),
    "<h1>제목</h1>\n<p>본문 <strong>강조</strong>와 <code>코드</code></p>\n<ul>\n<li>하나</li>\n<li>둘</li>\n</ul>",
  );
  // Raw HTML and unsafe links never pass through.
  assert.equal(
    renderMarkdown("<script>alert(1)</script> [x](javascript:alert(1))"),
    "<p>&lt;script&gt;alert(1)&lt;/script&gt; [x](javascript:alert(1))</p>",
  );
  const deck = renderArtifactHtml({
    title: "발표",
    kind: "deck",
    content: "# 첫 장\n\n---\n\n# 둘째 장",
  });
  assert.match(deck, /<section class="slide">\n<h1>첫 장<\/h1>\n<\/section>/);
  assert.match(deck, /<h1>둘째 장<\/h1>/);
  const sheet = renderArtifactHtml({
    title: "예산",
    kind: "sheet",
    content: '항목,금액\n"항공, 왕복",120000\n숙소,90000',
  });
  assert.match(sheet, /<th>항목<\/th><th>금액<\/th>/);
  assert.match(sheet, /<td>항공, 왕복<\/td><td>120000<\/td>/);
  assert.deepEqual(parseCsv('a,"b""c"\r\n1,2'), [
    ["a", 'b"c'],
    ["1", "2"],
  ]);
});

test("web artifact strips scripts, handlers and unsafe URLs", () => {
  const clean = sanitizeWebHtml(
    '<h1 onclick="x()">안녕</h1><script>alert(1)</script>' +
      '<a href="javascript:alert(1)">링크</a><iframe src="https://example.com"></iframe>',
  );
  assert.equal(clean, "<h1>안녕</h1><a>링크</a>");
  const store = openStore(":memory:");
  assert.throws(
    () =>
      createArtifact(store.organizer, {
        kind: "web",
        title: "빈 페이지",
        content: "<script>alert(1)</script>",
      }),
    /표시할 내용/,
  );
  store.close();
});

test("export formats are limited per kind", () => {
  const store = openStore(":memory:");
  const sheet = createArtifact(store.organizer, {
    kind: "sheet",
    title: "예산/2026",
    content: "항목,금액\n숙소,90000",
  });
  const csv = exportArtifact(store.organizer, { id: sheet.id, format: "csv" });
  assert.equal(csv.filename, "예산-2026.csv");
  assert.equal(csv.content, "항목,금액\n숙소,90000\n");
  assert.throws(
    () => exportArtifact(store.organizer, { id: sheet.id, format: "md" }),
    /내보낼 수 없어요/,
  );
  const html = exportArtifact(store.organizer, { id: sheet.id });
  assert.match(html.content, /^<!DOCTYPE html>/);
  store.close();
});

test("share link resolves until expiry or revocation, token is not stored", () => {
  const store = openStore(":memory:");
  const now = Date.parse("2026-12-13T00:00:00Z");
  const doc = createArtifact(
    store.organizer,
    { kind: "document", title: "공유 문서", content: "# 안녕" },
    now,
  );
  const shared = shareArtifact(
    store.organizer,
    { id: doc.id, days: 7 },
    now,
    "test-token-0123456789abcdef",
  );
  assert.equal(shared.path, "/shared/test-token-0123456789abcdef");
  assert.equal(shared.expiresAt, "2026-12-20T00:00:00.000Z");
  const resolved = resolveSharedArtifact(
    store.organizer,
    "test-token-0123456789abcdef",
    now + 1000,
  );
  assert.equal(resolved.title, "공유 문서");
  assert.match(resolved.html, /<h1>안녕<\/h1>/);
  assert.throws(
    () =>
      resolveSharedArtifact(
        store.organizer,
        "test-token-0123456789abcdef",
        now + 8 * 86400000,
      ),
    /만료됐거나 취소/,
  );
  const again = shareArtifact(store.organizer, { id: doc.id }, now, "second-token-0123456789");
  assert.equal(store.organizer.revokeArtifactShares(doc.id), 1);
  assert.throws(
    () => resolveSharedArtifact(store.organizer, "second-token-0123456789", now),
    /만료됐거나 취소/,
  );
  assert.equal(again.path, "/shared/second-token-0123456789");
  store.close();
});

test("artifact tools are in the permission catalog with share gated", () => {
  const store = openStore(":memory:");
  const tools = Object.fromEntries(store.tools().map((t) => [t.id, t]));
  assert.equal(tools.artifact_create.mode, "ask");
  assert.equal(tools.artifact_read.mode, "auto");
  assert.equal(tools.artifact_share.mustConfirm, true);
  assert.throws(() => store.policy("artifact_share", "auto"), /건별 승인/);
  store.close();
});

test("non-artifact library items cannot be read or edited as artifacts", () => {
  const store = openStore(":memory:");
  const note = store.organizer.addItem({
    kind: "document",
    title: "메모",
    body: "본문",
  });
  assert.throws(() => readArtifact(store.organizer, note.id), /찾을 수 없어요/);
  assert.throws(
    () =>
      editArtifact(store.organizer, {
        id: note.id,
        content: "x",
        expectedVersion: 1,
      }),
    /찾을 수 없어요/,
  );
  store.close();
});

test("shared artifact opens over HTTP without the pairing key, bad token 404s", async () => {
  const store = openStore(":memory:");
  const doc = createArtifact(store.organizer, {
    kind: "document",
    title: "공유 문서",
    content: "# 안녕",
  });
  const shared = shareArtifact(store.organizer, { id: doc.id }, Date.now(), "http-token-0123456789abcdef");
  const server = createService({ store, token: "pairing-key-0123456789abcdef0123456789" }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const ok = await fetch(base + shared.path);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("content-security-policy"), /sandbox/);
    assert.match(await ok.text(), /<h1>안녕<\/h1>/);
    const bad = await fetch(base + "/shared/unknown-token-0123456789");
    assert.equal(bad.status, 404);
    const state = await fetch(base + "/state");
    assert.equal(state.status, 401);
  } finally {
    server.close();
    store.close();
  }
});
