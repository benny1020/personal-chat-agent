import test from "node:test";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { streamModel, textReply } from "../../../test/stream-model.mjs";
import { createService } from "../../mac/service.mjs";
import { bookingFixture } from "../../../test/booking-fixture.mjs";
import { openStore } from "../../mac/store.mjs";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import electron from "electron";
import { _electron } from "playwright-core";

const root = fileURLToPath(new URL("../", import.meta.url));
test(
  "데스크톱 창에서 한글 조합, 메모 승인·거절, 재실행 복원과 탭 이동을 확인한다",
  { timeout: 60000 },
  async (t) => {
    const profile = await mkdtemp(join(tmpdir(), "jjokji-window-"));
    let app;
    t.after(async () => {
      if (app) await app.close();
      await rm(profile, { recursive: true, force: true });
    });
    const launch = async () => {
      const packed = process.env.JJOKJI_TEST_EXECUTABLE;
      const options = {
        executablePath: packed || electron,
        args: ["--user-data-dir=" + profile],
      };
      if (!packed) options.args.push(root);
      app = await _electron.launch(options);
      const page = await app.firstWindow();
      await page
        .getByRole("heading", { name: "무엇을 기억해 둘까요?" })
        .waitFor();
      return page;
    };
    let page = await launch();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    if (process.env.JJOKJI_SCREENSHOT)
      await page.screenshot({
        path: process.env.JJOKJI_SCREENSHOT,
        animations: "disabled",
      });
    await page.getByRole("button", { name: "채팅 메뉴" }).click();
    await page.getByRole("button", { name: "새로고침" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "대화 도구" }).click();
    await page.getByRole("button", { name: "메모 남기기" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "내 취향 기억하기" }).click();
    const input = page.getByRole("textbox", { name: "루프리에게 말하기" });
    await input.dispatchEvent("compositionstart");
    await input.dispatchEvent("keydown", {
      key: "Enter",
      bubbles: true,
      isComposing: true,
    });
    assert.match(await input.inputValue(), /창가/);
    assert.equal(await page.locator(".approval").count(), 0);
    await input.dispatchEvent("compositionend");
    await input.press("Enter");
    await page.getByRole("button", { name: "승인하기" }).waitFor();
    if (process.env.JJOKJI_APPROVAL_SCREENSHOT) {
      await page.screenshot({
        path: process.env.JJOKJI_APPROVAL_SCREENSHOT,
        animations: "disabled",
      });
    }
    await page.locator(".approval").getByText("기차는 창가 좌석을 좋아해.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "보관함", exact: true }).click();
    await page.getByText("승인해서 저장한 메모 0개").waitFor();
    await page.getByRole("button", { name: "대화", exact: true }).click();
    await page.getByRole("button", { name: "승인하기" }).click();
    await page.getByText("기억해 뒀어요.", { exact: false }).waitFor();
    await input.fill("조용한 자리 기억해 줘");
    await input.press("Enter");
    await page.getByRole("button", { name: "거절", exact: true }).click();
    await page.getByText("네, 이 메모는 저장하지 않았어요.").waitFor();
    await app.close();
    app = undefined;
    const packed = process.env.JJOKJI_TEST_EXECUTABLE;
    app = await _electron.launch({
      executablePath: packed || electron,
      args: ["--user-data-dir=" + profile, ...(packed ? [] : [root])],
    });
    page = await app.firstWindow();
    await page.getByRole("button", { name: "보관함", exact: true }).click();
    await page.getByText("승인해서 저장한 메모 1개").waitFor();
    await page
      .locator(".note")
      .getByText("기차는 창가 좌석을 좋아해.")
      .waitFor();
    await page.getByRole("button", { name: "둘러보기", exact: true }).click();
    await page.getByRole("button", { name: /저장한 메모 꺼내기/ }).click();
    assert.match(await page.locator("#draft").inputValue(), /보여 줘/);
    const transitionCount = (tab) =>
      page.evaluate((next) => {
        document.querySelector('[data-tab="' + next + '"]').click();
        return document.querySelector("#content").getAnimations().length;
      }, tab);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    assert.equal(await transitionCount("archive"), 1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await transitionCount("settings"), 0);
    await page.getByRole("button", { name: "보관함", exact: true }).click();
    await page.getByRole("button", { name: "수정", exact: true }).click();
    await page.getByLabel("기억 내용").fill("오후 기차");
    await page.getByRole("button", { name: "확인", exact: true }).click();
    await page.locator(".note").getByText("오후 기차").waitFor();
    await page.getByRole("button", { name: "삭제", exact: true }).click();
    await page.getByRole("button", { name: "확인", exact: true }).click();
    await page.getByText("승인해서 저장한 메모 0개").waitFor();
    await page.getByRole("button", { name: "내 비서", exact: true }).click();

    // Supply a deterministic document inside the same isolated Chromium session.
    await app.evaluate(({ app }) => {
      app.on("session-created", (ses) => {
        if (ses.isPersistent()) return;
        ses.protocol.handle(
          "https",
          () =>
            new Response(
              '<h1>개인 문서</h1><a href="/second">다음 문서</a><a href="https://other.example/">다른 출처</a><script>document.title="unexpected"</script>',
              { headers: { "Content-Type": "text/html;charset=utf-8" } },
            ),
        );
      });
    });
    await page.getByText("격리 브라우저", { exact: true }).click();
    await page.getByLabel("열람 주소").fill("https://reading.example/");
    const otherWindow = app.waitForEvent("window", {
      predicate: (w) => w !== page,
    });
    await page.getByRole("button", { name: "새 격리 창 열기" }).click();
    const privatePage = await otherWindow;
    await privatePage.getByText("개인 문서").waitFor();
    const privacy = await app.evaluate(({ BrowserWindow, session }) => {
      const wc = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().startsWith("https:"),
      ).webContents;
      const p = wc.getLastWebPreferences();
      return [
        wc.session !== session.defaultSession,
        wc.session.isPersistent(),
        p.javascript,
        p.nodeIntegration,
        p.sandbox,
      ];
    });
    assert.deepEqual(privacy, [true, false, false, false, true]);
    await privatePage.getByText("다음 문서").click();
    await privatePage.waitForURL("https://reading.example/second");
    const denied = app.evaluate(
      ({ BrowserWindow }) =>
        new Promise((resolve) => {
          const wc = BrowserWindow.getAllWindows().find((w) =>
            w.webContents.getURL().startsWith("https:"),
          ).webContents;
          wc.once("will-navigate", (event) => resolve(event.defaultPrevented));
        }),
    );
    await privatePage.getByText("다른 출처").click({ noWaitAfter: true });
    assert.equal(await denied, true);
    assert.equal(privatePage.url(), "https://reading.example/second");
    assert.notEqual(await privatePage.title(), "unexpected");
    await privatePage.close();

    const token = randomUUID();
    const release = Promise.withResolvers();
    const beforeText = Promise.withResolvers();
    const chunks = ["답변이 먼저 보여요.", " 기차 일정이에요."];
    const model = streamModel(() => ({
      chunks,
      output: textReply(chunks.join("")),
      beforeText: () => beforeText.promise,
      afterFirst: () => release.promise,
    }));
    const store = openStore();
    for (let i = 1; i <= 40; i++) store.entry("assistant", "이전 대화 " + i);
    const fixture = await bookingFixture();
    const server = createService({
      token,
      model,
      store,
      browserOptions: { sites: [{ url: fixture.url }], headless: true },
    });
    server.once("close", () => store.close());
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      await page.locator("#port").fill(String(server.address().port));
      await page.locator("#token").fill(token);
      await page.getByRole("button", { name: "연결하기", exact: true }).click();
      await page.getByRole("button", { name: "대화", exact: true }).click();
      await page.emulateMedia({reducedMotion: "no-preference"});
      await page.locator("#draft").fill("일정을 알려 줘");
      await page.locator("#draft").press("Enter");
      let sentBubble, replyBubble;
      try {
        const dots = page.getByRole("status", {name: "답장 작성 중"});
        await dots.waitFor();
        assert.equal(await dots.locator(".typing-dot").count(), 3);
        assert.ok(await dots.evaluate(el => {
          const bounds = el.getBoundingClientRect();
          const viewport = document.querySelector("#scroll").getBoundingClientRect();
          return bounds.bottom <= viewport.bottom + 1 && bounds.top >= viewport.top;
        }), "the dots stay above the composer after sending into a long chat");
        assert.equal(await page.locator(".delivery").innerText(), "읽음");
        assert.ok(await dots.locator("span").first().evaluate(el => el.getAnimations().length > 0));
        if (process.env.JJOKJI_TYPING_SCREENSHOT)
          await page.screenshot({path: process.env.JJOKJI_TYPING_SCREENSHOT});
        await page.emulateMedia({reducedMotion: "reduce"});
        assert.equal(await dots.locator("span").first().evaluate(el => el.getAnimations().length), 0);
        beforeText.resolve();
        await page
          .getByText(chunks[0], { exact: true })
          .waitFor({ timeout: 6000 });
        assert.equal(await dots.count(), 0);
        sentBubble = await page.locator('[data-key="pending"]').elementHandle();
        replyBubble = await page.locator('[data-key="partial"]').elementHandle();
        const overflow = await page.locator("#scroll").evaluate((el) => {
          el.scrollTo({ top: 0, behavior: "instant" });
          return el.scrollHeight - el.clientHeight;
        });
        assert.ok(overflow > 200, "the user can read older messages");
      } finally {
        beforeText.resolve();
        release.resolve();
      }
      await page.getByText(chunks.join(""), { exact: true }).waitFor();
      await page.waitForFunction(() => !document.querySelector('[data-key="partial"]'));
      assert.equal(await page.locator(".delivery").innerText(), "읽음");
      for (const bubble of [sentBubble, replyBubble]) {
        assert.equal(await bubble.evaluate((el) => el.isConnected), true);
        await bubble.dispose();
      }
      assert.ok(
        await page.locator("#scroll").evaluate((el) => el.scrollTop < 8),
        "finishing the answer preserves the reader’s position",
      );
      await page.getByRole("button", { name: "내 비서", exact: true }).click();
      assert.equal(await page.getByLabel("격리 텍스트 분석 권한").isVisible(), false);
      await page.getByText("도구 권한", { exact: true }).click();
      await page.getByText("최근 실행 기록", { exact: true }).click();
      await page
        .getByRole("combobox", { name: "격리 텍스트 분석 권한" })
        .selectOption("off");
      await page.getByText(/격리 텍스트 분석 · 차단 설정/).waitFor();
      await page
        .getByRole("combobox", { name: "격리 텍스트 분석 권한" })
        .selectOption("ask");
      await page.getByText(/격리 텍스트 분석 · 건별 승인 설정/).waitFor();
      if (process.env.JJOKJI_TEST_DOCKER === "1") {
        await page.getByText("샌드박스", { exact: true }).click();
        await page.getByRole("button", { name: "글 분석하기" }).click();
        await page.locator("dialog textarea").fill("기차 좌석");
        await page.getByRole("button", { name: "확인", exact: true }).click();
        await page.getByText(/격리 분석 결과 · 1줄 · 2어절/).waitFor();
      }
      await page.getByText("작업 브라우저", { exact: true }).click();
      await page.getByLabel("작업 사이트 주소").fill(fixture.url);
      await page
        .getByRole("button", { name: "브라우저 열기", exact: true })
        .click();
      const work = page.locator(".work-browser");
      await work.locator("img").waitFor();
      const choose = (label) =>
        work.getByLabel("페이지 항목").selectOption({ label });
      const run = async () => {
        const image = await work.locator("img").getAttribute("src");
        await work.getByRole("button", { name: "동작 실행" }).click();
        await page.waitForFunction(
          (old) =>
            document.querySelector(".work-browser img")?.getAttribute("src") !==
            old,
          image,
        );
      };
      await choose("예약자");
      await work.getByLabel("입력하거나 선택할 값").fill("테스트");
      await run();
      await choose("빈 시간");
      await work.getByLabel("선택할 값", { exact: true }).selectOption("18:30");
      await run();
      await choose("예약 검토");
      await run();
      await choose("예약 확정");
      assert.equal(fixture.reservations.length, 0);
      await run();
      await work.getByText("페이지 내용").click();
      await work.getByText(/예약번호 DEMO-1830/).waitFor();
      if (process.env.JJOKJI_BROWSER_RECEIPT_SCREENSHOT) {
        await page.setViewportSize({ width: 1040, height: 1020 });
        await work.evaluate((node) =>
          node.scrollIntoView({ block: "center", behavior: "instant" }),
        );
        await page.screenshot({
          path: process.env.JJOKJI_BROWSER_RECEIPT_SCREENSHOT,
          animations: "disabled",
        });
      }
      assert.equal(fixture.reservations.length, 1);
      await work.getByRole("button", { name: "창 닫기" }).click();
      await work.getByLabel("작업 사이트 주소").waitFor();
      if (process.env.JJOKJI_MANAGEMENT_SCREENSHOT) {
        await page
          .getByText("샌드박스", { exact: true })
          .scrollIntoViewIfNeeded();
        await page.screenshot({
          path: process.env.JJOKJI_MANAGEMENT_SCREENSHOT,
        });
      }
    } finally {
      release.resolve();
      await new Promise((resolve) => server.close(resolve));
      await fixture.close();
    }
    assert.deepEqual(errors, []);
  },
);
