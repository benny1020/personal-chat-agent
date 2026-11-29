import { roomDirectory } from "./room.mjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
const slots = z
  .array(z.iso.datetime({ offset: true }))
  .min(1)
  .max(8);
const proposal = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(120),
  slots,
});
const note = z.object({
  kind: z.literal("message"),
  id: z.uuid(),
  thread: z.uuid(),
  text: z.string().trim().min(1).max(2000),
});
export const peerMessageSpec = {
  id: "peer_message",
  title: "친구에게 메시지 보내기",
  scope: "짝지은 비서에 승인한 메시지 전달",
  initial: "ask",
  mustConfirm: true,
};
const reply = z.object({
  id: z.uuid(),
  selected: z.iso.datetime({ offset: true }).nullable(),
});
const digest = (s) => createHash("sha256").update(s).digest();
const route = z.string().regex(/^[a-z0-9_-]{1,64}$/);
export const peerSpec = {
  id: "peer_meet",
  title: "친구 비서와 약속 조율",
  scope: "짝지은 비서에 제목과 제안 시각만 공유",
  initial: "ask",
  mustConfirm: true,
};
export function peerDirectory(entries, store, ownerKey, transport = fetch) {
  const peers = new Map();
  for (const p of entries) {
    route.parse(p.id);
    const url = new URL(p.url);
    if (
      (url.protocol !== "https:" &&
        !(url.protocol === "http:" && url.hostname === "127.0.0.1")) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/peer\/[a-z0-9_-]+$/.test(url.pathname)
    )
      throw Error("친구 비서의 HTTPS 주소를 확인해 주세요.");
    if (
      typeof p.key !== "string" ||
      p.key.length < 32 ||
      p.key === ownerKey ||
      peers.has(p.id) ||
      [...peers.values()].some((x) => x.key === p.key)
    )
      throw Error("친구마다 별도의 연결 키가 필요해요.");
    peers.set(p.id, { ...p, url: url.href });
  }
  const room = roomDirectory(peers, store, transport);
  return {
    room,
    list: () =>
      [...peers.values()].map(({ id, name }) => ({
        id,
        name,
        shared: store.organizer.share(id),
        room: store.organizer.roomAllows(id),
      })),
    authorize(id, auth) {
      const p = peers.get(id);
      return Boolean(
        p && timingSafeEqual(digest("Bearer " + p.key), digest(auth ?? "")),
      );
    },
    receive(id, raw) {
      if (raw?.kind === "visit") return room.receive(id, raw);
      if (raw?.kind === "message") {
        if (store.mode("peer_message") === "off")
          throw Error("메시지 수신을 껐어요.");
        const message = note.parse(raw),
          hash = digest(JSON.stringify(message)).toString("hex"),
          prior = store.organizer.peerRecord(id, message.id);
        if (prior) {
          if (prior.hash !== hash) throw Error("다른 메시지예요.");
          return JSON.parse(prior.reply);
        }
        const result = { id: message.id, thread: message.thread };
        store.transaction(() => {
          store.organizer.recordPeer(id, message.id, hash, result);
          store.organizer.addItem(
            {
              kind: "letter",
              title: peers.get(id).name,
              body: message.text + "\n\n대화 " + message.thread,
            },
            "main",
          );
        });
        return result;
      }
      if (store.mode("peer_meet") === "off") throw Error("공유를 껐어요.");
      const p = proposal.parse(raw),
        prior = store.organizer.peerRecord(id, p.id);
      if (prior) {
        if (prior.hash !== digest(JSON.stringify(p)).toString("hex"))
          throw Error("다른 요청이에요.");
        return JSON.parse(prior.reply);
      }
      const shared = store.organizer.share(id);
      const chosen =
        p.slots.find(
          (s) =>
            Date.parse(s) > Date.now() &&
            shared.some((time) => Date.parse(time) === Date.parse(s)),
        ) ?? null;
      const result = { id: p.id, selected: chosen };
      store.transaction(() => {
        // A disclosed slot is used only once, including overlapping peers.
        if (chosen) store.organizer.consumeTime(chosen);
        store.organizer.recordPeer(
          id,
          p.id,
          digest(JSON.stringify(p)).toString("hex"),
          result,
        );
        store.organizer.addItem(
          {
            kind: "meeting",
            title: p.title,
            body: [
              peers.get(id).name,
              chosen ?? "공유한 시간과 맞지 않아요.",
              ...p.slots,
            ].join("\n"),
          },
          "main",
        );
      });
      return result;
    },
    messageTool: {
      name: "peer_message",
      title: peerMessageSpec.title,
      mustConfirm: true,
      description:
        "짝지은 연락처에 승인한 메시지를 전송한다. thread는 기존 대화 ID 또는 새 UUID. 등록 연락처: " +
        [...peers.keys()].join(", "),
      parameters: note.omit({ kind: true }).extend({ contact: route }),
      summary: (a) =>
        [peers.get(a.contact)?.name ?? a.contact, a.text].join("\n"),
      async run(a) {
        const p = peers.get(a.contact);
        if (!p) throw Error("등록된 연락처를 확인해 주세요.");
        const message = note.parse({ ...a, kind: "message" });
        const res = await transport(p.url, {
          method: "POST",
          redirect: "error",
          headers: {
            authorization: "Bearer " + p.key,
            "content-type": "application/json",
          },
          body: JSON.stringify(message),
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) throw Error("상대 비서의 수신 결과를 확인해 주세요.");
        const result = await res.json();
        if (result.id !== a.id || result.thread !== a.thread)
          throw Error("상대 비서의 응답을 확인해 주세요.");
        return {
          id: a.id,
          contact: p.name,
          thread: a.thread,
          status: "received",
        };
      },
    },
    tool: {
      name: "peer_meet",
      title: peerSpec.title,
      mustConfirm: true,
      description:
        "짝지은 친구 비서와 약속 제목·후보 시각만 공유한다. 등록된 연락처: " +
        [...peers.values()].map((p) => p.id + " (" + p.name + ")").join(", "),
      parameters: proposal.extend({ contact: route }),
      summary: (a) =>
        [peers.get(a.contact)?.name ?? a.contact, a.title, ...a.slots].join(
          "\n",
        ),
      async run(a) {
        const p = peers.get(a.contact);
        if (!p) throw Error("등록된 친구 비서를 확인해 주세요.");
        const body = proposal.parse(a);
        const response = await transport(p.url, {
          method: "POST",
          redirect: "error",
          headers: {
            authorization: "Bearer " + p.key,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw Error("상대 비서의 수신 결과를 확인해 주세요.");
        const result = reply.parse(await response.json());
        if (
          result.id !== body.id ||
          (result.selected && !body.slots.includes(result.selected))
        )
          throw Error("상대 비서의 응답이 제안과 달라요.");
        const local = "sent-" + a.contact,
          hash = digest(JSON.stringify(body)).toString("hex");
        if (!store.organizer.peerRecord(local, body.id))
          store.transaction(() => {
            store.organizer.recordPeer(local, body.id, hash, result);
            store.organizer.addItem({
              kind: "meeting",
              title: a.title,
              body: p.name + " · " + (result.selected ?? "맞는 시간이 없어요."),
            });
          });
        return result;
      },
    },
  };
}
