import test from "node:test";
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
        .getByRole("heading", { name: "무엇을 맡겨 볼까요?" })
        .waitFor();
      return page;
    };
    let page = await launch();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    if (process.env.JJOKJI_SCREENSHOT)
      await page.screenshot({ path: process.env.JJOKJI_SCREENSHOT, animations: "disabled" });
    await page.getByRole("button", { name: "채팅 메뉴" }).click();
    await page.getByRole("button", { name: "새로고침" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "대화 도구" }).click();
    await page.getByRole("button", { name: "메모 남기기" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "내 취향 기억하기" }).click();
    const input = page.getByRole("textbox", { name: "쪽지에게 말하기" });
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
      await page.screenshot({ path: process.env.JJOKJI_APPROVAL_SCREENSHOT, animations: "disabled" });
    }
    await page.locator(".approval summary").click();
    assert.equal(await page.locator(".approval details").getAttribute("open"), null);
    await page.locator(".approval summary").click();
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
    assert.deepEqual(errors, []);
  },
);
