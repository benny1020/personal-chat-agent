import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Usage } from "@openai/agents-core";
import { createService } from "../app/mac/service.mjs";
import { openStore } from "../app/mac/store.mjs";
import { execFileSync } from "node:child_process";
import { analyzeText, containerArgs } from "../app/mac/sandbox.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "jjokji-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "notes.sqlite");
}
const reply = (text) => ({
  type: "message",
  role: "assistant",
  status: "completed",
  content: [{ type: "output_text", text }],
});
async function start(store, rounds = [], analyze) {
  const token = randomUUID();
  const model = {
    getResponse: async (request) => ({
      usage: new Usage(),
      output: [rounds.shift()(request)],
    }),
  };
  const server = createService({ store, token, model, analyze });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const post = async (route, fields) => {
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + "/" + route,
      {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: randomUUID(), ...fields }),
      },
    );
    return { status: response.status, body: await response.json() };
  };
  return { post, stop: () => new Promise((resolve) => server.close(resolve)) };
}
test("앱 이름을 바꿔도 사용자가 정한 이름과 캐릭터를 보존한다", (t) => {
  for (const name of ["쪽지", "밤이"]) {
    const path = fixture(t);
    const legacy = new DatabaseSync(path);
    legacy.exec("CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL)");
    const profile = { name, color: "sand", shape: "seed" };
    legacy.prepare("INSERT INTO preferences VALUES('profile',?)").run(JSON.stringify(profile));
    legacy.close();
    let store = openStore(path);
    assert.deepEqual(store.organizer.profile(), { ...profile, name: name === "쪽지" ? "루프리" : name });
    store.organizer.updateProfile({ ...profile, name: "쪽지" });
    store.close();
    store = openStore(path);
    assert.equal(store.organizer.profile().name, "쪽지");
    store.close();
  }
});
test("기존 보관함 이전, 수정 충돌, 검색, 문맥 한도와 기억 삭제", (t) => {
  const path = fixture(t);
  const legacy = new DatabaseSync(path);
  legacy.exec("CREATE TABLE notes(id TEXT PRIMARY KEY,text TEXT NOT NULL)");
  const id = randomUUID();
  legacy.prepare("INSERT INTO notes VALUES(?,?)").run(id, "창가");
  legacy.close();
  const store = openStore(path);
  try {
    assert.equal(store.list()[0].source, "legacy");
    for (let i = 0; i < 15; i++) store.finish(String(i), "답변");
    assert.equal(store.history().length, 24);
    assert.equal(store.history()[0].content, "3");
    assert.throws(() => store.revise(id, "복도", "통로"));
    assert.ok(store.history().length);
    store.transaction(() => store.revise(id, "창가", "통로"));
    assert.deepEqual(store.history(), []);
    assert.equal(store.search("창가").length, 0);
    assert.equal(store.search("통로")[0].id, id);
    store.revise(id, "통로", undefined);
    assert.equal(store.list().length, 0);
    assert.doesNotMatch(JSON.stringify(store.audit()), /창가|통로/);
  } finally {
    store.close();
  }
});
test("재시작된 대화는 문맥을 복원하고 미완료 승인은 만료한다", async (t) => {
  const path = fixture(t);
  let store = openStore(path);
  let api = await start(store, [
    () => reply("안녕, 창가를 선호해요."),
    () => ({
      type: "function_call",
      name: "save_note",
      callId: "x",
      arguments: '{"text":"창가"}',
    }),
  ]);
  const original = { id: randomUUID(), text: "안녕" };
  await api.post("messages", original);
  const pending = (await api.post("messages", { text: "기억해 줘" })).body
    .approvals[0];
  await api.stop();
  store.close();
  store = openStore(path);
  let restored;
  api = await start(store, [
    (r) => {
      restored = JSON.stringify(r.input);
      return reply("맥 재시작 후 답변");
    },
  ]);
  try {
    assert.equal(
      (
        await api.post("decisions", {
          approvalId: pending.id,
          decision: "approve",
        })
      ).status,
      409,
    );
    assert.equal(
      (await api.post("messages", original)).body.messages.filter(
        (m) => m.text === "안녕",
      ).length,
      1,
    );
    await api.post("messages", { text: "이어서" });
    assert.match(restored, /창가를 선호/);
    assert.doesNotMatch(restored, /기억해 줘/);
    assert.equal(store.list().length, 0);
    assert.ok(store.audit().some((e) => e.outcome === "interrupted"));
  } finally {
    await api.stop();
    store.close();
  }
});
test("신뢰된 서비스가 도구 차단·자동 실행·철회·중복 요청을 처리한다", async (t) => {
  const store = openStore(fixture(t));
  let runs = 0;
  const call = () => ({
    type: "function_call",
    name: "analyze_text",
    callId: randomUUID(),
    arguments: '{"text":"private sample"}',
  });
  const api = await start(
    store,
    [call, () => reply("거절"), call, () => reply("완료")],
    async () => {
      runs++;
      return { words: 2 };
    },
  );
  try {
    const request = (await api.post("messages", { text: "분석" })).body
      .approvals[0];
    assert.equal(runs, 0);
    const policy = (mode) =>
      api.post("manage", { action: "policy", tool: "analyze_text", mode });
    await policy("off");
    await api.post("decisions", {
      approvalId: request.id,
      decision: "approve",
    });
    assert.equal(runs, 0);
    const blocked = {
      id: randomUUID(),
      action: "analyze",
      text: "private sample",
    };
    assert.equal((await api.post("manage", blocked)).status, 409);
    assert.equal((await api.post("manage", blocked)).status, 409);
    await policy("auto");
    const auto = await api.post("messages", { text: "다시 분석" });
    assert.equal(auto.body.approvals.length, 0);
    assert.equal(runs, 1);
    const manual = { id: randomUUID(), action: "analyze", text: "sample" };
    await api.post("manage", manual);
    await api.post("manage", manual);
    assert.equal(runs, 2);
    assert.doesNotMatch(JSON.stringify(store.audit()), /private sample/);
    await api.post("manage", { action: "clearChat" });
    assert.deepEqual(store.messages(), []);
    assert.deepEqual(store.history(), []);
  } finally {
    await api.stop();
    store.close();
  }
});
test(
  "고정 이미지의 격리 컨테이너가 한글과 여러 줄을 처리한다",
  { skip: process.env.JJOKJI_TEST_DOCKER !== "1" },
  async () => {
    const text = "기차 창가 좌석\n예약 일정";
    assert.deepEqual(await analyzeText(text), {
      lines: 2,
      words: 5,
      bytes: Buffer.byteLength(text),
    });
    await assert.rejects(analyzeText("한".repeat(12000)), /바이트/);
  },
);

test(
  "Docker 데몬이 적용한 차단 범위와 리소스 한도를 확인한다",
  { skip: process.env.JJOKJI_TEST_DOCKER !== "1" },
  () => {
    const desktopSocket = join(homedir(), ".docker/run/docker.sock");
    const socket = existsSync(desktopSocket)
      ? desktopSocket
      : "/var/run/docker.sock";
    const command = (...args) =>
      execFileSync("docker", ["--host", "unix://" + socket, ...args], {
        encoding: "utf8",
        timeout: 10000,
      }).trim();
    const id = command(
      "create",
      ...containerArgs("jjokji-check-" + randomUUID()),
    );
    try {
      const [container] = JSON.parse(command("inspect", id));
      const { HostConfig: config } = container;
      assert.equal(config.NetworkMode, "none");
      assert.equal(config.ReadonlyRootfs, true);
      assert.equal(config.Privileged, false);
      assert.deepEqual(container.Mounts, []);
      assert.deepEqual(config.CapDrop, ["ALL"]);
      assert.ok(config.SecurityOpt.includes("no-new-privileges"));
      assert.equal(container.Config.User, "65534:65534");
      assert.equal(config.Memory, 32 * 1024 ** 2);
      assert.equal(config.PidsLimit, 8);
      assert.equal(config.NanoCpus, 250000000);
    } finally {
      command("rm", id);
    }
  },
);
