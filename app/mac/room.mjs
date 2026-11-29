import { z } from "zod";
export const shape = z.enum(["seed", "hare", "fox"]);
const avatar = z.object({
  name: z.string().trim().min(1).max(28),
  color: z.enum(["leaf", "berry", "sky"]),
  shape: shape.default("seed"),
});
const visit = z.object({ kind: z.literal("visit"), avatar });
export function roomDirectory(peers, store, transport) {
  const guests = new Map();
  const mine = () => avatar.parse(store.organizer.profile());
  return {
    guests() {
      for (const [id, g] of guests)
        if (
          g.until <= Date.now() ||
          !peers.has(id) ||
          !store.organizer.roomAllows(id)
        )
          guests.delete(id);
      return [...guests.values()].map(({ contact, avatar }) => ({
        contact,
        avatar,
      }));
    },
    receive(contact, body) {
      if (!store.organizer.roomAllows(contact))
        throw Error("이 연락처에는 방을 공개하지 않았어요.");
      const incoming = visit.parse(body);
      guests.set(contact, {
        contact,
        avatar: incoming.avatar,
        until: Date.now() + 30000,
      });
      return { avatar: mine() };
    },
    async visit(contact) {
      const p = peers.get(contact);
      if (!p) throw Error("등록된 연락처를 확인해 주세요.");
      const res = await transport(p.url, {
        method: "POST",
        redirect: "error",
        headers: {
          authorization: "Bearer " + p.key,
          "content-type": "application/json",
        },
        body: JSON.stringify({ kind: "visit", avatar: mine() }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw Error("상대 비서의 방 공개 여부를 확인해 주세요.");
      return z.object({ avatar }).parse(await res.json());
    },
  };
}
