import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

const base = z.object({ approval: z.uuid(), lease: z.uuid() });
const point = z.coerce.number().min(0).max(1);
export const controlRequest = z.discriminatedUnion("action", [
  ...["acquire", "release"].map((action) =>
    base.extend({ action: z.literal(action) }),
  ),
  base.extend({ action: z.literal("frame"), knownStamp: z.uuid().optional() }),
  base.extend({
    action: z.literal("tap"),
    stamp: z.uuid(),
    x: point,
    y: point,
  }),
  base.extend({
    action: z.literal("scroll"),
    stamp: z.uuid(),
    dy: z.coerce.number().min(-700).max(700),
  }),
  base.extend({
    action: z.literal("type"),
    stamp: z.uuid(),
    text: z.string().min(1).max(1024),
  }),
  base.extend({
    action: z.literal("key"),
    stamp: z.uuid(),
    key: z.enum(["Enter", "Tab", "Backspace", "Escape"]),
  }),
]);

// The device holding the lease receives these frames directly. Nothing is published to /state.
export function ownerControl(session, allowed, touch) {
  let owner,
    expires = 0,
    stamp,
    digest,
    documentVersion,
    pageAtCapture;
  function release() {
    owner = stamp = digest = documentVersion = pageAtCapture = undefined;
    expires = 0;
  }
  function held() {
    if (Date.now() >= expires) release();
    return Boolean(owner);
  }
  return {
    held,
    release,
    async command(input) {
      const s = session();
      if (!s.handoff)
        throw Error("대화에서 작업 화면을 넘겨받은 뒤 열어 주세요.");
      if (held() && owner !== input.lease)
        throw Error("다른 기기에서 조작 중이에요.");
      if (input.action === "acquire") owner = input.lease;
      if (!owner || input.lease !== owner)
        throw Error("직접 조작 시간이 끝났어요. 다시 열어 주세요.");
      if (input.action === "release") {
        release();
        return {};
      }
      touch();
      expires = Date.now() + 45000;
      const page = s.page;
      const origin = allowed(s).origin;
      const size = page.viewportSize();
      if (!["acquire", "frame"].includes(input.action)) {
        if (
          input.stamp !== stamp ||
          pageAtCapture !== page ||
          documentVersion !== s.documentVersion
        )
          throw Error("페이지가 바뀌었어요. 새 화면을 보고 다시 눌러 주세요.");
        stamp = undefined;
        if (input.action === "tap")
          await page.mouse.click(
            Math.round(input.x * (size.width - 1)),
            Math.round(input.y * (size.height - 1)),
          );
        if (input.action === "scroll") await page.mouse.wheel(0, input.dy);
        if (input.action === "type") await page.keyboard.insertText(input.text);
        if (input.action === "key") await page.keyboard.press(input.key);
      }
      const version = s.documentVersion;
      const jpeg = await page.screenshot({
        type: "jpeg",
        quality: 63,
        timeout: 5000,
      });
      if (
        !held() || owner !== input.lease ||
        s.page !== page ||
        version !== s.documentVersion ||
        allowed(s).origin !== origin
      )
        throw Error("화면이 바뀌고 있어요. 새로고침해 주세요.");
      const nextDigest = createHash("sha256").update(jpeg).digest("hex");
      const same = input.action === "frame" && stamp && pageAtCapture === page &&
        documentVersion === version && digest === nextDigest;
      if (!same) stamp = randomUUID();
      digest = nextDigest;
      pageAtCapture = page;
      documentVersion = version;
      return {
        origin,
        stamp,
        width: size.width,
        height: size.height,
        ...(same && input.knownStamp === stamp
          ? { unchanged: true }
          : { image: jpeg.toString("base64") }),
      };
    },
  };
}
