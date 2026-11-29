import { webCheckout, checkoutRules } from "./web-checkout.mjs";
import { ownerControl } from "./owner-control.mjs";
import { randomUUID, createHash } from "node:crypto";
import { chromium } from "playwright-core";
import { z } from "zod";
import { createSiteProxy, webURL } from "./browser-network.mjs";

const operations = {
  click: "누르기",
  fill: "입력",
  select: "선택",
  check: "체크",
  uncheck: "체크 해제",
};
export const actFields = {
  stamp: z.uuid(),
  ref: z.string().regex(/^(?:f\d+)?e\d+$/),
  operation: z.enum(Object.keys(operations)),
  value: z.string().max(1000).nullable(),
};
const secrets =
  'input[type=password],input[type=file],input[autocomplete^="cc-"],input[autocomplete="one-time-code"]';
const interactive =
  /^\s*- (button|link|textbox|searchbox|spinbutton|combobox|checkbox|radio|option|switch|tab|menuitem)\b/;
const closed = { active: false };
const ttl = 5 * 60 * 1000;

export function linksInMessage(message) {
  return [...String(message).matchAll(/https?:\/\/[^\s<>"'）)\]]+/giu)]
    .map(([link]) => link.replace(/[.,!?，。]+$/u, ""))
    .flatMap((link) => {
      try {
        return [new URL(link).href];
      } catch {
        return [];
      }
    });
}

export function createBrowserSandbox({
  sites = [],
  claimCheckout,
  sessions,
  headless = false,
  onChange = () => {},
} = {}) {
  const entries = sites.map(
    ({ url, resources = [], navigation = [], checkout }) => ({
      url: new URL(url),
      checkout: checkout && checkoutRules.parse(checkout),
      navigation: navigation.map((value) => new URL(value).origin),
      resources: resources.map((value) => new URL(value).origin),
    }),
  );
  // Loopback is available only for an exact, operator-configured local booking service.
  const localOrigins = entries
    .flatMap((site) => [
      site.url,
      ...site.navigation.map((origin) => new URL(origin)),
    ])
    .filter((url) => url.protocol === "http:" && url.hostname === "127.0.0.1")
    .map((url) => url.origin);
  let session,
    timer,
    latest,
    view = closed,
    epoch = 0;
  const enabled = () => {
    if (!session?.page || session.page.isClosed())
      throw Error("브라우저 작업이 끝났어요. 사이트를 다시 열어 주세요.");
    return session;
  };
  function touch() {
    clearTimeout(timer);
    timer = setTimeout(() => void close(), ttl);
    timer.unref();
  }
  const checkout = webCheckout(entries, enabled, needsOwner, claimCheckout);
  const control = ownerControl(enabled, pageAllowed, touch);
  async function close() {
    control.release();
    checkout.reset();
    epoch++;
    clearTimeout(timer);
    const prior = session;
    session = latest = undefined;
    view = closed;
    onChange();
    if (prior) {
      try {
        await prior.browser?.close();
      } finally {
        await prior.proxy.close();
      }
    }
  }
  function publish(next) {
    view = next;
    onChange();
  }
  function pageAllowed(s) {
    const url = new URL(s.page.url());
    if (!s.navigation.has(url.origin))
      throw Error("작업 사이트를 벗어났어요. 새 사이트를 직접 열어 주세요.");
    return url;
  }
  async function needsOwner(s) {
    const visible = await Promise.all(
      s.page
        .frames()
        .map((frame) =>
          frame
            .locator(secrets)
            .evaluateAll((nodes) =>
              nodes.some((node) => node.getClientRects().length > 0),
            ),
        ),
    );
    return visible.some(Boolean);
  }
  async function inspect(s) {
    const url = pageAllowed(s);
    if (await needsOwner(s))
      return {
        url,
        privateForm: true,
        controls: [],
        text: "인증·결제 입력 화면이에요. 사용자에게 작업 브라우저를 넘겨 주세요.",
      };
    const tree = await s.page.ariaSnapshot({ mode: "ai", timeout: 5000 });
    // Bind the actual document and the entire accessibility tree to the action,
    // even when the model sees only the bounded excerpt.
    const signature = createHash("sha256")
      .update(url.href + "\n" + tree)
      .digest("hex");
    const controls = [];
    for (const line of tree.split("\n")) {
      const role = interactive.exec(line)?.[1];
      const ref = /\[ref=((?:f\d+)?e\d+)\]/.exec(line)?.[1];
      if (role && ref && !line.includes("[disabled]")) {
        const name = /^\s*- [\w]+ "((?:[^"\\]|\\.)*)"/.exec(line)?.[1];
        const choices =
          role === "combobox"
            ? await s.page
                .getByRef(ref)
                .evaluate((node) =>
                  node.tagName === "SELECT"
                    ? Array.from(node.options)
                        .slice(0, 80)
                        .map((option) => option.label.slice(0, 160))
                    : [],
                )
                .catch(() => [])
            : [];
        controls.push({
          ref,
          role,
          label: name ? name.slice(0, 220) : role + " (" + ref + ")",
          ...(choices.length ? { choices } : {}),
        });
      }
      if (controls.length >= 100) break;
    }
    return { url, signature, controls, text: tree.slice(0, 14000) };
  }
  async function read(waitFor = null) {
    const s = enabled();
    // A click can switch the active tab while its preview is being captured.
    // Retry observation only, without dispatching the action a second time.
    for (let attempt = 0; attempt < 3; attempt++) {
      const page = s.page;
      try {
        const result = await readScreen(s, waitFor);
        if (s.page === page) return result;
      } catch (error) {
        if (s !== session || s.page === page) throw error;
      }
    }
    throw Error("작업 탭이 변경되고 있어요. 화면을 갱신해 주세요.");
  }

  async function readScreen(s, waitFor) {
    touch();
    if (s.page.url() === "about:blank")
      await s.page.waitForURL((url) => s.navigation.has(url.origin), {
        timeout: 5500,
        waitUntil: "domcontentloaded",
      });
    const observedPage = s.page;
    if (waitFor)
      await s.page
        .getByText(waitFor, { exact: false })
        .first()
        .waitFor({ state: "visible", timeout: 6000 });
    const data = await inspect(s);
    if (data.privateForm) {
      latest = undefined;
      publish({
        active: true,
        origin: data.url.origin,
        title: "맥에서 직접 입력해 주세요",
        excerpt: data.text,
        controls: [],
      });
      return {
        site: data.url.origin,
        needsOwner: true,
        page: data.text,
        controls: [],
      };
    }
    const title = (await s.page.title()).slice(0, 200);
    const excerpt = (await s.page.locator("body").innerText()).slice(0, 1800);
    const image = await s.page
      .screenshot({
        type: "jpeg",
        quality: 38,
        timeout: 3500,
        mask: [s.page.locator(secrets)],
      })
      .catch(() => null);
    if (s !== session || s.page !== observedPage)
      throw Error("작업 창이 바뀌었어요. 화면을 다시 확인해 주세요.");
    const stamp =
      latest?.signature === data.signature ? latest.stamp : randomUUID();
    latest = { ...data, stamp };
    publish({
      active: true,
      origin: data.url.origin,
      title,
      excerpt,
      stamp,
      controls: data.controls,
      uncertain: Boolean(s.uncertain),
      image: image && image.length <= 180000 ? image.toString("base64") : null,
    });
    return {
      site: data.url.origin,
      title,
      stamp,
      controls: data.controls,
      page: data.text,
    };
  }
  async function open(raw, userLinks) {
    const url = webURL(raw, localOrigins);
    const entry = entries.find((x) => x.url.href === url.href);
    if (userLinks && !entry && !userLinks.includes(url.href))
      throw Error("사용자가 보낸 링크나 등록된 예약 주소를 열어 주세요.");
    if (session?.uncertain && userLinks)
      throw Error(
        "처리 결과가 불확실해요. 사용자가 사이트 기록을 확인해야 해요.",
      );
    await close();
    const ticket = epoch;
    const navigation = new Set([url.origin, ...(entry?.navigation ?? [])]);
    const origins = new Set([...navigation, ...(entry?.resources ?? [])]);
    const proxy = await createSiteProxy(origins, localOrigins);
    if (ticket !== epoch) {
      await proxy.close();
      throw Error("열기 요청이 취소됐어요.");
    }
    const s = {
      proxy,
      navigation,
      clicks: new Set(),
      registered: entry && url.origin,
    };
    session = s;
    try {
      const browser = await chromium.launch({
        channel: "chrome",
        env: Object.fromEntries(
          [
            "HOME",
            "PATH",
            "TMPDIR",
            "LANG",
            "LC_ALL",
            "LC_CTYPE",
            "DISPLAY",
            "XAUTHORITY",
            "SystemRoot",
          ]
            .filter((key) => process.env[key] !== undefined)
            .map((key) => [key, process.env[key]]),
        ),
        headless,
        chromiumSandbox: true,
        proxy: { server: proxy.url, bypass: "<-loopback>" },
        args: [
          "--disable-quic",
          "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
          "--disable-extensions",
        ],
      });
      if (s !== session) {
        await browser.close();
        throw Error("작업 창이 닫혔어요.");
      }
      s.browser = browser;
      browser.once("disconnected", () => {
        if (s === session) void close();
      });
      const context = await browser.newContext({
        viewport: { width: 1000, height: 700 },
        acceptDownloads: false,
        serviceWorkers: "block",
        permissions: [],
      });
      if (s.registered && url.protocol === "https:" && sessions) {
        const cookies = await sessions.read(s.registered);
        if (cookies.length) await context.addCookies(cookies);
      }
      context.setDefaultTimeout(5500);
      await context.route("**/*", (route) => {
        const request = route.request();
        let destination;
        try {
          destination = new URL(request.url());
        } catch {
          return route.abort();
        }
        const navigation = request.isNavigationRequest();
        if (
          !origins.has(destination.origin) ||
          (navigation && !s.navigation.has(destination.origin))
        )
          return route.abort();
        return route.continue();
      });
      await context.routeWebSocket("**/*", (ws) => ws.close());
      function activate(page) {
        s.page = page;
        s.documentVersion = randomUUID();
        page.on("framenavigated", () => {
          if (s.page === page) s.documentVersion = randomUUID();
        });
        latest = undefined;
        page.on("dialog", (dialog) => void dialog.dismiss().catch(() => {}));
        page.once("close", () => {
          if (s !== session || s.page !== page) return;
          latest = undefined;
          const previous = context
            .pages()
            .findLast((p) => p !== page && !p.isClosed());
          if (previous) s.page = previous;
          else void close();
        });
      }
      activate(await context.newPage());
      context.on("page", (popup) => {
        if (context.pages().length > 3 || (!s.interacted && !s.handoff)) {
          void popup.close().catch(() => {});
          return;
        }
        // A fresh tab survives only inside this task's own context and network scope.
        activate(popup);
      });
      await s.page.goto(url.href, {
        waitUntil: "domcontentloaded",
        timeout: 20000,
      });
      return await read();
    } catch (error) {
      if (session === s) await close();
      throw Error(
        "작업 브라우저를 열지 못했어요. Chrome 설치와 사이트 주소를 확인해 주세요.",
        { cause: error },
      );
    }
  }
  function target(args) {
    if (!latest || latest.stamp !== args.stamp)
      throw Error("이전 화면이에요. 새 화면을 확인해 주세요.");
    const control = latest.controls.find((item) => item.ref === args.ref);
    if (!control) throw Error("현재 화면에서 조작할 항목을 찾지 못했어요.");
    return control;
  }
  function describe(args) {
    const control = target(args);
    const field = "‘" + control.label + "’";
    const value = "‘" + (args.value ?? "") + "’";
    const action = {
      fill: field + " 칸에 " + value + " 입력",
      select: field + "에서 " + value + " 선택",
      click: field + " 누르기",
      check: field + " 체크",
      uncheck: field + " 체크 해제",
    }[args.operation];
    let excerpt = "";
    if (args.operation === "click" && view.excerpt) {
      const lines = view.excerpt.trim().split(/\n/);
      if (lines.at(-1)?.trim() === control.label) lines.pop();
      excerpt = lines.join("\n").trim().slice(0, 550);
    }
    return [action, view.origin, excerpt].filter(Boolean).join("\n");
  }
  async function act(args) {
    const s = enabled();
    if (checkout.ruleFor(new URL(s.page.url())))
      throw Error(
        "등록된 결제 화면은 견적을 확인하고 browser_checkout으로 제출해 주세요.",
      );
    target(args);
    touch();
    const before = latest;
    latest = undefined;
    const now = await inspect(s);
    if (now.signature !== before.signature) {
      await read();
      throw Error(
        "사이트 내용이 바뀌어 조작하지 않았어요. 새 화면을 확인해 주세요.",
      );
    }
    const element = s.page.getByRef(args.ref);
    const targetInfo = await element.evaluate((node) => ({
      origin: node.ownerDocument.location.origin,
      href: node.closest("a[href]")?.href,
    }));
    if (
      targetInfo.href &&
      args.operation === "click" &&
      !s.navigation.has(new URL(targetInfo.href).origin)
    )
      throw Error("이 링크의 출처는 현재 작업에 등록되어 있지 않아요.");
    if (targetInfo.origin !== now.url.origin)
      throw Error("이 작업 사이트의 항목만 조작할 수 있어요.");
    if (
      await element.evaluate(
        (node, selector) => node.matches(selector),
        secrets,
      )
    )
      throw Error("인증·결제 비밀값은 맥의 작업 창에서 직접 입력해 주세요.");
    if (args.operation === "click") {
      s.interacted = true;
      const click = before.signature + ":" + args.ref;
      if (s.clicks.has(click))
        throw Error(
          "같은 화면에서 이미 누른 항목이에요. 사이트 결과를 확인해 주세요.",
        );
      s.clicks.add(click);
    }
    try {
      switch (args.operation) {
        case "click":
          await element.click();
          break;
        case "fill":
          await element.fill(args.value ?? "");
          break;
        case "select":
          await element.selectOption({ label: args.value ?? "" });
          break;
        case "check":
          await element.check();
          break;
        case "uncheck":
          await element.uncheck();
          break;
      }
      return await read();
    } catch (error) {
      // After a dispatched action the remote site may already have committed.
      // Keep the browser available for inspection, never repeat automatically.
      s.uncertain = true;
      if (s === session) publish({ ...view, uncertain: true });
      throw Error(
        "조작 결과를 확인할 수 없어요. 같은 동작을 반복하지 말고 사이트의 결과를 확인해 주세요.",
        { cause: error },
      );
    }
  }
  let working = false;
  const exclusive =
    (fn) =>
    async (...args) => {
      if (working) throw Error("브라우저에서 앞선 동작을 처리하고 있어요.");
      working = true;
      try {
        return await fn(...args);
      } finally {
        working = false;
      }
    };
  return {
    open: exclusive(open),
    read: exclusive(async (...args) => {
      if (enabled().handoff) throw Error("직접 조작을 마친 뒤 계속해 주세요.");
      return read(...args);
    }),
    resume: exclusive(async () => {
      enabled().handoff = false;
      return read();
    }),
    quote: exclusive(checkout.prepare),
    checkout: exclusive(checkout.submit),
    checkoutDetail: checkout.describe,
    control: exclusive(control.command),
    controlled: control.held,
    remember: exclusive(async (origin) => {
      const s = enabled(),
        url = pageAllowed(s);
      if (
        url.protocol !== "https:" ||
        origin !== url.origin ||
        s.registered !== origin ||
        !sessions
      )
        throw Error("등록한 HTTPS 사이트에서 로그인한 뒤 저장해 주세요.");
      await sessions.save(origin, await s.page.context().cookies([url.href]));
    }),
    handoff() {
      enabled().handoff = true;
      checkout.reset();
      publish({
        active: true,
        origin: pageAllowed(enabled()).origin,
        title: "직접 조작",
        excerpt: "사용자가 작업 화면을 보고 있어요.",
        controls: [],
      });
      touch();
    },
    describe,
    close,
    state: () => view,
    receipt: exclusive(async ({ reference, evidence }) => {
      const s = enabled();
      if (!s.clicks.size)
        throw Error("먼저 이 작업 창에서 사이트의 접수 결과를 확인해 주세요.");
      const url = pageAllowed(s);
      if (await needsOwner(s))
        throw Error(
          "인증 정보를 입력하는 화면에서는 확인 문구를 보관할 수 없어요.",
        );
      const normalize = (value) => value.replace(/\s+/g, " ").trim();
      const text = normalize(await s.page.locator("body").innerText());
      const quote = normalize(evidence);
      if (!quote.includes(reference) || !text.includes(quote))
        throw Error(
          "현재 사이트 화면에서 해당 번호와 결과 문구를 찾을 수 없어요.",
        );
      s.uncertain = false;
      publish({ ...view, uncertain: false });
      return { origin: url.origin, reference, evidence: quote };
    }),
    sites: entries.map((entry) => entry.url.href),
    act: exclusive(async (args) => {
      if (enabled().uncertain)
        throw Error(
          "이 작업의 처리 여부가 불확실해 추가 조작을 멈췄어요. 사이트 기록을 확인해 주세요.",
        );
      return act(args);
    }),
  };
}
