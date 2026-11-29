// Fetch and Web Streams only. Keep this entry usable without the server SDK.
export function createChatClient({
  baseURL,
  token,
  fetch: transport = globalThis.fetch,
}) {
  const base = new URL(baseURL);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (
    (base.protocol !== "https:" && !(base.protocol === "http:" && loopback)) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw new Error("HTTPS 또는 로컬 서버 주소가 필요해요.");
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  let cached, tag;
  let generation = 0;
  async function request(route, body, { signal, onEvent, onActivity, onReceipt } = {}) {
    const reading = body === undefined;
    const version = ++generation;
    if (!reading) tag = undefined;
    const previous = cached;
    const headers = new Headers();
    if (token) headers.set("Authorization", "Bearer " + token);
    if (reading && tag) headers.set("If-None-Match", tag);
    if (!reading) headers.set("Content-Type", "application/json");
    if (onReceipt) headers.set("X-Chat-Receipts", "1");
    if (onEvent || onActivity || onReceipt) headers.set("Accept", "application/x-ndjson");
    const response = await transport(new URL(route, base), {
      method: reading ? "GET" : "POST",
      headers,
      redirect: "error",
      signal,
      body: reading ? undefined : JSON.stringify(body),
    });
    if (reading && response.status === 304 && previous) return previous;
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new ChatHttpError(
        response.status,
        detail?.error || "서버가 요청을 처리하지 못했어요.",
      );
    }
    const { state: value, stateETag } =
      response.headers.get("content-type")?.split(";")[0] ===
      "application/x-ndjson"
        ? await consume(response, onEvent, onActivity, onReceipt)
        : { state: await response.json(), stateETag: response.headers.get(reading ? "etag" : "x-state-etag") };
    if (
      !value ||
      typeof value.busy !== "boolean" ||
      !Array.isArray(value.messages) ||
      !Array.isArray(value.approvals)
    ) {
      throw new Error("서버의 대화 상태 형식을 확인해 주세요.");
    }
    if (version === generation) {
      cached = value;
      tag = typeof stateETag === "string" ? stateETag : undefined;
    }
    return value;
  }
  async function importFile(title, bytes, space, mime, { signal } = {}) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > 8 * 1024 * 1024)
      throw Error("8MB 이하 파일를 선택해 주세요.");
    const response = await transport(new URL("files", base), {
      method: "POST",
      signal,
      redirect: "error",
      headers: {
        ...(token ? { authorization: "Bearer " + token } : {}),
        "content-type": mime,
        "x-jjokji-title": encodeURIComponent(title),
        "x-jjokji-space": space,
      },
      body: bytes,
    });
    if (!response.ok)
      throw new ChatHttpError(response.status, "PDF를 저장하지 못했어요.");
    tag = undefined;
    generation++;
    return response.json();
  }
  async function downloadFile(id, { signal } = {}) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw Error("파일 번호를 확인해 주세요.");
    const response = await transport(new URL("files/" + id, base), {
      signal,
      redirect: "error",
      headers: token ? { authorization: "Bearer " + token } : {},
    });
    if (!response.ok)
      throw new ChatHttpError(response.status, "PDF를 열 수 없어요.");
    return new Uint8Array(await response.arrayBuffer());
  }
  return {
    async visitRoom(contact, { signal } = {}) {
      if (!/^[a-z0-9_-]{1,64}$/.test(contact))
        throw Error("연락처를 확인해 주세요.");
      const res = await transport(new URL("room/" + contact, base), {
        method: "POST",
        signal,
        redirect: "error",
        cache: "no-store",
        headers: token ? { authorization: "Bearer " + token } : {},
      });
      if (!res.ok)
        throw new ChatHttpError(
          res.status,
          "상대 방의 공개 상태를 확인해 주세요.",
        );
      return res.json();
    },
    async control(command, { signal } = {}) {
      const response = await transport(new URL("control", base), {
        method: "POST",
        signal,
        redirect: "error",
        cache: "no-store",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(command),
      });
      if (!response.ok)
        throw new ChatHttpError(response.status, "직접 조작을 확인해 주세요.");
      return response.json();
    },
    importFile,
    downloadFile,
    importPDF: (title, bytes, space, options) =>
      importFile(title, bytes, space, "application/pdf", options),
    downloadPDF: downloadFile,
    state: (options) => request("state", undefined, options),
    send: (text, options = {}) =>
      request(
        "messages",
        { id: options.id ?? crypto.randomUUID(), text, space: options.space },
        options,
      ),
    decide: (approvalId, decision, options = {}) =>
      request(
        "decisions",
        { id: options.id ?? crypto.randomUUID(), approvalId, decision },
        options,
      ),
    manage: (fields, options = {}) =>
      request(
        "manage",
        { ...fields, id: options.id ?? crypto.randomUUID() },
        options,
      ),
  };
}

export class ChatHttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ChatHttpError";
    this.status = status;
  }
}

async function consume(response, onEvent, onActivity, onReceipt) {
  if (!response.body) throw new Error("응답 스트림이 비어 있어요.");
  const reader = response.body
    .pipeThrough(new TextDecoderStream("utf-8", { fatal: true }))
    .getReader();
  const fragments = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done)
        throw new Error(
          "응답이 끊겼어요. 다시 보내기 전에 상태를 확인해 주세요.",
        );
      let start = 0,
        end;
      while ((end = value.indexOf("\n", start)) !== -1) {
        fragments.push(value.slice(start, end));
        const line = fragments.join("");
        fragments.length = 0;
        start = end + 1;
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === "state") return event;
        if (event.type === "receipt" && typeof event.messageId === "string" &&
            (event.status === "received" || event.status === "read"))
          onReceipt?.({ messageId: event.messageId, status: event.status });
        if (event.type === "activity" && typeof event.label === "string")
          onActivity?.(event.label);
        if (
          event.type === "reset" ||
          (event.type === "text" && typeof event.delta === "string")
        )
          onEvent?.(event);
      }
      if (start < value.length) fragments.push(value.slice(start));
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
