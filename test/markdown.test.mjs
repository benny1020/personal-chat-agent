import assert from "node:assert/strict";
import test from "node:test";
import { parseInline, parseMarkdown, renderMarkdown }
  from "../packages/chat-client/ui/markdown.js";

test("assistant markdown blocks parse into a golden structure", () => {
  const blocks = parseMarkdown([
    "## 오늘 일정",
    "",
    "먼저 **메일**을 확인하고 `npm test`를 돌리세요.",
    "",
    "- [x] 답장 보내기",
    "- [ ] 예약 확인",
    "",
    "| 시간 | 일 |",
    "| --- | --- |",
    "| 09:00 | 회의 |",
    "",
    "```js",
    "const x = '**not bold**';",
    "```",
    "",
    "> 늦으면 알려주세요.",
  ].join("\n"));
  assert.deepEqual(blocks, [
    { type: "heading", level: 2, text: "오늘 일정" },
    { type: "paragraph", text: "먼저 **메일**을 확인하고 `npm test`를 돌리세요." },
    { type: "list", ordered: false, items: [
      { text: "답장 보내기", checked: true },
      { text: "예약 확인", checked: false },
    ] },
    { type: "table", header: ["시간", "일"], rows: [["09:00", "회의"]] },
    { type: "code", language: "js", text: "const x = '**not bold**';" },
    { type: "quote", text: "늦으면 알려주세요." },
  ]);
});

test("inline emphasis, code and safe links tokenize; unsafe links stay text", () => {
  assert.deepEqual(parseInline("**굵게**와 *기울임*, `코드`"), [
    { type: "strong", children: [{ type: "text", text: "굵게" }] },
    { type: "text", text: "와 " },
    { type: "em", children: [{ type: "text", text: "기울임" }] },
    { type: "text", text: ", " },
    { type: "code", text: "코드" },
  ]);
  assert.deepEqual(parseInline("[문서](https://example.com/a)"), [
    { type: "link", href: "https://example.com/a",
      children: [{ type: "text", text: "문서" }] },
  ]);
  assert.deepEqual(parseInline("[눌러요](javascript:alert(1))"), [
    { type: "text", text: "[눌러요](javascript:alert(1))" },
  ]);
  // Underscores inside a word are not emphasis.
  assert.deepEqual(parseInline("snake_case_name"), [
    { type: "text", text: "snake_case_name" },
  ]);
});

test("plain replies stay a single paragraph and unterminated fences close", () => {
  assert.deepEqual(parseMarkdown("그냥 답이에요."), [
    { type: "paragraph", text: "그냥 답이에요." },
  ]);
  assert.deepEqual(parseMarkdown("```\ncode"), [
    { type: "code", language: "", text: "code" },
  ]);
});

// Minimal DOM stand-in: rendering must build elements/text only, so reply
// markup can never become live HTML.
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.own = ""; }
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attrs[name] = value; }
  set textContent(value) { this.own = value; this.children = []; }
  get textContent() {
    return this.own + this.children.map((c) => c.textContent ?? c.text ?? "").join("");
  }
}
const fakeDoc = {
  createElement: (tag) => new El(tag),
  createTextNode: (text) => ({ text }),
};
const tags = (el) => [el.tag, ...el.children.flatMap((c) => c.tag ? tags(c) : [])];

test("rendering keeps script markup inert and links safe", () => {
  const root = new El("div");
  renderMarkdown(fakeDoc,
    "<script>alert(1)</script> [문서](https://example.com)", root);
  assert.ok(!tags(root).includes("script"));
  assert.match(root.textContent, /<script>alert\(1\)<\/script>/);
  const link = root.children[0].children.find((c) => c.tag === "a");
  assert.equal(link.attrs.href, "https://example.com");
  assert.equal(link.attrs.rel, "noopener noreferrer");
});
