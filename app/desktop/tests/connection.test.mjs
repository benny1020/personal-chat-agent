import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { openNotebook } from "../notebook.mjs";
import { createService } from "../../mac/service.mjs";

test("맥 서버에 연결하면 두 클라이언트가 같은 대화와 승인을 공유한다", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "jjokji-link-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const token = randomUUID();
  const saved = [];
  let turns = 0;
  const model = {
    async getResponse() {
      const output =
        turns++ === 0
          ? {
              type: "function_call",
              name: "save_note",
              callId: "call1",
              arguments: '{"text":"창가"}',
            }
          : {
              type: "message",
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: "저장했어요." }],
            };
      return { usage: {}, output: [output] };
    },
  };
  const notes = {
    list: () => saved,
    save(text) {
      const note = { id: randomUUID(), text };
      saved.push(note);
      return note;
    },
  };
  const server = createService({ model, token, notes });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const desktop = openNotebook(directory);
  const port = server.address().port;
  await assert.rejects(
    desktop("connect", { port, token: randomUUID() }),
    /연결 키/,
  );
  assert.equal((await desktop("state")).mode, "demo");
  await desktop("connect", { port, token });
  const proposed = await desktop("send", { text: "기억해 줘" });
  assert.equal(proposed.mode, "live");
  assert.equal(proposed.approvals.length, 1);
  const result = await fetch("http://127.0.0.1:" + port + "/decisions", {
    method: "POST",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      id: randomUUID(),
      approvalId: proposed.approvals[0].id,
      decision: "approve",
    }),
  });
  assert.equal(result.status, 200);
  assert.equal((await desktop("state")).notes[0].text, "창가");
  assert.equal((await desktop("disconnect")).notes.length, 0);
});

test("응답이 끊긴 전송을 다시 확인해도 같은 메시지는 한 번만 기록한다", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "jjokji-link-"));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const attempts = [];
  const messages = [];
  const server = createServer(async (req, res) => {
    if (req.method === "POST") {
      let raw = "";
      for await (const bytes of req) raw += bytes;
      const {id, text} = JSON.parse(raw);
      if (!attempts.includes(id)) messages.push({id, role: "user", text});
      attempts.push(id);
      if (attempts.length === 1) { res.destroy(); return; }
    }
    res.writeHead(200, {"Content-Type": "application/json"});
    res.end(JSON.stringify({messages, approvals: [], notes: [], busy: false}));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const desktop = openNotebook(directory);
  await desktop("connect", {port: server.address().port, token: randomUUID()});
  await assert.rejects(desktop("send", {text: "예약 확인"}));
  assert.equal((await desktop("state")).messages.length, 1);
  assert.equal((await desktop("send", {text: "예약 확인"})).messages.length, 1);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0], attempts[1]);
});
