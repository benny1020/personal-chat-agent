import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";

const empty = () => ({ messages: [], approvals: [], notes: [], busy: false });
const entry = (role, text) => ({ id: randomUUID(), role, text });

function checkState(value) {
  const lists = {
    messages: ["id", "role", "text"],
    approvals: ["id", "tool", "arguments"],
    notes: ["id", "text"],
  };
  if (
    !value ||
    typeof value.busy !== "boolean" ||
    !Object.entries(lists).every(
      ([key, fields]) =>
        Array.isArray(value[key]) &&
        value[key].every((item) =>
          fields.every((f) => typeof item?.[f] === "string"),
        ),
    )
  ) {
    throw new Error("대화 기록 형식을 확인할 수 없어요.");
  }
  return value;
}

function demoMessage(state, text) {
  if (state.approvals.length)
    throw new Error("대화에서 대기 중인 승인을 먼저 선택해 주세요.");
  state.messages.push(entry("user", text));
  if (/보여|조회|목록/.test(text)) {
    const content = state.notes.map((note) => "• " + note.text).join("\n");
    state.messages.push(
      entry(
        "assistant",
        content || "아직 보관함이 비어 있어요. 기억할 내용을 알려 주세요.",
      ),
    );
  } else if (/메모|기억|저장|적어/.test(text)) {
    const note = text
      .replace(/(?:기억해|메모해|저장해|적어)\s*줘[.!]?$/, "")
      .trim();
    if (note)
      state.approvals.push({
        id: randomUUID(),
        tool: "save_note",
        arguments: JSON.stringify({ text: note }),
      });
    else
      state.messages.push(
        entry("assistant", "기억할 내용을 먼저 적어 주세요."),
      );
  } else {
    state.messages.push(
      entry(
        "assistant",
        "지금은 체험 모드예요. 메모를 맡기거나 보관함을 조회할 수 있어요. 자유 대화는 내 비서에서 맥을 연결해 주세요.",
      ),
    );
  }
}

export function openNotebook(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, "demo.json");
  let demo = empty();
  try {
    demo = checkState(JSON.parse(readFileSync(path, "utf8")));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  let link;
  let state = demo;
  let working = false;
  let uncertain = false;
  const snapshot = () => ({
    mode: link ? "live" : "demo",
    port: link?.port,
    ...state,
  });
  async function request(connection, route, payload) {
    const options = {
      method: payload ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(135000),
      headers: {
        authorization: "Bearer " + connection.token,
        "content-type": "application/json",
      },
      body: payload ? JSON.stringify(payload) : undefined,
    };
    let response;
    try {
      response = await fetch(
        "http://127.0.0.1:" + connection.port + "/" + route,
        options,
      );
    } catch {
      throw new Error(
        "맥 서버의 응답을 받지 못했어요. 서버를 확인하고 새로고침해 주세요.",
      );
    }
    const body = await response.json();
    if (!response.ok)
      throw new Error(body.error || "맥 서버가 요청을 처리하지 못했어요.");
    return checkState(body);
  }
  function persist(next) {
    writeFileSync(path + ".tmp", JSON.stringify(next), { mode: 0o600 });
    renameSync(path + ".tmp", path);
    state = demo = next;
  }
  return async function perform(action, input = {}) {
    if (working) throw new Error("이전 요청을 처리 중이에요.");
    working = true;
    try {
      if (action === "connect") {
        if (
          !Number.isInteger(input.port) ||
          input.port < 1 ||
          input.port > 65535 ||
          typeof input.token !== "string" ||
          input.token.length < 32
        )
          throw new Error("포트와 연결 키를 확인해 주세요.");
        const candidate = { port: input.port, token: input.token };
        const remote = await request(candidate, "state");
        link = candidate;
        state = remote;
        uncertain = false;
      } else if (action === "disconnect") {
        link = undefined;
        state = demo;
        uncertain = false;
      } else if (action === "state") {
        if (link) {
          state = await request(link, "state");
          uncertain = false;
        }
      } else if (action === "manage") {
        if (uncertain)
          throw new Error("먼저 새로고침으로 처리 결과를 확인해 주세요.");
        if (link) {
          uncertain = true;
          state = await request(link, "manage", { ...input, id: randomUUID() });
          uncertain = false;
        } else {
          if (state.approvals.length)
            throw new Error("대기 중인 승인을 먼저 처리해 주세요.");
          const next = structuredClone(demo);
          if (input.action === "clearChat") next.messages = [];
          else if (["edit", "forget"].includes(input.action)) {
            const index = next.notes.findIndex(
              (n) => n.id === input.noteId && n.text === input.expected,
            );
            if (index < 0)
              throw new Error("기억이 변경됐어요. 보관함을 다시 열어 주세요.");
            if (input.action === "forget") next.notes.splice(index, 1);
            else {
              const text = input.text?.trim();
              if (!text || text.length > 4000)
                throw new Error("기억은 1~4000자로 입력해 주세요.");
              next.notes[index] = {
                id: input.noteId,
                text,
                source: "owner",
                updatedAt: new Date().toISOString(),
              };
            }
          } else throw new Error("맥 서버를 먼저 연결해 주세요.");
          persist(next);
        }
      } else if (action === "send" || action === "decide") {
        if (uncertain)
          throw new Error(
            "다시 보내기 전에 새로고침으로 처리 결과를 확인해 주세요.",
          );
        if (state.busy)
          throw new Error("맥에서 작업 중이에요. 잠시 뒤 새로고침해 주세요.");
        const isSend = action === "send";
        const text = typeof input.text === "string" ? input.text.trim() : "";
        if (isSend && (!text || text.length > 8000))
          throw new Error("메시지를 1~8000자로 입력해 주세요.");
        if (isSend && state.approvals.length)
          throw new Error("대기 중인 승인을 먼저 선택해 주세요.");
        const item = state.approvals.find((a) => a.id === input.id);
        if (
          !isSend &&
          (!item || !["approve", "reject"].includes(input.decision))
        )
          throw new Error("현재 대화에 해당 승인 요청이 없어요.");
        if (link) {
          const payload = isSend
            ? { text }
            : { approvalId: item.id, decision: input.decision };
          uncertain = true;
          state = await request(link, isSend ? "messages" : "decisions", {
            id: randomUUID(),
            ...payload,
          });
          uncertain = false;
        } else {
          const next = structuredClone(demo);
          if (isSend) demoMessage(next, text);
          else {
            next.approvals = next.approvals.filter((a) => a.id !== item.id);
            const approved = input.decision === "approve";
            if (approved)
              next.notes.unshift({
                id: randomUUID(),
                text: JSON.parse(item.arguments).text,
              });
            next.messages.push(
              entry(
                "assistant",
                approved
                  ? "기억해 뒀어요. 보관함에서 다시 볼 수 있어요."
                  : "네, 이 메모는 저장하지 않았어요.",
              ),
            );
          }
          persist(next);
        }
      } else throw new Error("지원하지 않는 요청이에요.");
      return snapshot();
    } finally {
      working = false;
    }
  };
}
