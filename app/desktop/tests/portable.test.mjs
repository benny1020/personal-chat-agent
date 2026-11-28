import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";

test(
  "an installed standalone client streams Korean text in an independent Chromium page",
  { skip: !process.env.JJOKJI_TEST_CHROME, timeout: 20000 },
  async (t) => {
    const profile = await mkdtemp(join(tmpdir(), "jjokji-client-chrome-"));
    t.after(() => rm(profile, { recursive: true, force: true }));
    const source = await readFile(
      new URL(import.meta.resolve("@personal-assistant/chat-client")),
    );
    const state = {
      messages: [{ id: "m", role: "assistant", text: "안녕하세요 🌿" }],
      approvals: [],
      busy: false,
    };
    const gate = Promise.withResolvers();
    const site = createServer(async (req, res) => {
      if (req.url === "/client.js") {
        res.setHeader("Content-Type", "text/javascript");
        res.end(source);
        return;
      }
      if (req.url === "/api/messages" && req.method === "POST") {
        res.setHeader("Content-Type", "application/x-ndjson");
        res.write(JSON.stringify({ type: "text", delta: "안녕" }) + "\n");
        await gate.promise;
        res.end(JSON.stringify({ type: "state", state }) + "\n");
        return;
      }
      res.setHeader("Content-Type", "text/html;charset=utf-8");
      res.end(
        '<output></output><script type="module">import {createChatClient} from "/client.js";const el=document.querySelector("output");const client=createChatClient({baseURL:location.origin+"/api"});const state=await client.send("안녕",{onEvent:e=>{el.textContent=e.delta}});el.textContent=state.messages.at(-1).text;</script>',
      );
    });
    site.listen(0, "127.0.0.1");
    await once(site, "listening");
    let browser;
    try {
      browser = await chromium.launchPersistentContext(profile, {
        executablePath: process.env.JJOKJI_TEST_CHROME,
        headless: true,
      });
      const page = browser.pages()[0];
      await page.goto("http://127.0.0.1:" + site.address().port, {
        waitUntil: "commit",
      });
      await page.getByText("안녕", { exact: true }).waitFor({ timeout: 5000 });
      gate.resolve();
      await page
        .getByText("안녕하세요 🌿", { exact: true })
        .waitFor({ timeout: 5000 });
    } finally {
      gate.resolve();
      await browser?.close();
      await new Promise((resolve) => site.close(resolve));
    }
  },
);
