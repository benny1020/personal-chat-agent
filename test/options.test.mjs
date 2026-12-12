import assert from "node:assert/strict";
import test from "node:test";
import { parseOptions } from "../packages/chat-client/ui/transcript.js";

test("trailing options marker becomes tappable choices", () => {
  const parsed = parseOptions("몇 시에 끌까요?\n[[options: 밤 11시에 끄고 싶어요 | 밤 12시에 끄고 싶어요]]");
  assert.equal(parsed.text, "몇 시에 끌까요?");
  assert.deepEqual(parsed.options, ["밤 11시에 끄고 싶어요", "밤 12시에 끄고 싶어요"]);
});

test("plain replies and mid-text markers are untouched", () => {
  assert.deepEqual(parseOptions("그냥 답이에요."), { text: "그냥 답이에요.", options: [] });
  assert.equal(parseOptions("[[options: A]] 뒤에 글이 있어요").options.length, 0);
});

test("at most four options are offered", () => {
  assert.equal(parseOptions("고르세요\n[[options: 1 | 2 | 3 | 4 | 5]]").options.length, 4);
});
