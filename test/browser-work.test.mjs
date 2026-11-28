import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createChatClient } from '@personal-assistant/chat-agent/client';
import { createChatHost } from '@personal-assistant/chat-agent/host';
import { createBrowserSandbox } from '../app/mac/browser-sandbox.mjs';
import { bookingFixture, bookingPlan } from './booking-fixture.mjs';
import { streamModel, textReply } from './stream-model.mjs';

test('the working browser accepts only a user link or configured site', async () => {
  const browser = createBrowserSandbox();
  await assert.rejects(browser.open('https://example.org/', []), /링크/);
  await assert.rejects(
    browser.open('http://127.0.0.1:4399/', undefined),
    /HTTPS/,
  );
  await assert.rejects(
    browser.open('https://127.0.0.1/', undefined),
    /네트워크/,
  );
});

test(
  'real browser reads, fills, selects, clicks and books once through chat approval',
  { skip: !process.env.JJOKJI_TEST_BROWSER, timeout: 90000 },
  async () => {
    const fixture = await bookingFixture();
    const token = crypto.randomUUID();
    const model = streamModel(bookingPlan(fixture.url));
    const server = createChatHost({
      model,
      token,
      browser: {
        sites: [{ url: fixture.url }],
        headless: process.env.JJOKJI_HEADFUL !== '1',
      },
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const client = createChatClient({
      token,
      baseURL: 'http://127.0.0.1:' + server.address().port,
    });
    try {
      let state = await client.send('예약 연습장에서 18:30에 예약해 줘');
      for (const label of ['예약자', '빈 시간', '예약 검토', '예약 확정']) {
        assert.equal(state.approvals.length, 1, JSON.stringify(state.messages));
        assert.match(state.approvals[0].display, new RegExp(label));
        assert.ok(state.browser.image?.length > 100);
        assert.equal(fixture.reservations.length, 0);
        const id = crypto.randomUUID(),
          approval = state.approvals[0].id;
        state = await client.decide(approval, 'approve', { id });
        await client.decide(approval, 'approve', { id });
      }
      assert.match(state.messages.at(-1).text, /예약번호 DEMO-1830/);
      assert.ok(
        state.messages.some(
          (row) =>
            row.role === 'status' && row.text.includes('예약번호 DEMO-1830'),
        ),
      );
      assert.deepEqual(fixture.reservations, [
        { slot: '18:30', guest: '테스트' },
      ]);
      assert.equal(state.browser.active, false);
      assert.equal(
        state.activity.filter(
          (e) => e.tool === 'browser_act' && e.outcome === 'done',
        ).length,
        4,
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await fixture.close();
    }
  },
);

test(
  'a changed offer never consumes a stale approval and a trusted popup stays in the task',
  {
    skip: !process.env.JJOKJI_TEST_BROWSER,
    timeout: 30000,
  },
  async () => {
    const { createServer } = await import('node:http');
    const showPage = (res, markup) => {
      res.setHeader('Content-Type', 'text/html;charset=utf-8');
      res.end(markup);
    };
    let clicks = 0;
    const updated = Promise.withResolvers(),
      release = Promise.withResolvers();
    const destination = createServer((req, res) =>
      showPage(
        res,
        '<h1>예약자 인증</h1><label>접속 비밀번호<input type="password"></label>',
      ),
    );
    destination.listen(0, '127.0.0.1');
    await once(destination, 'listening');
    const next = 'http://127.0.0.1:' + destination.address().port;
    const origin = createServer(async (req, res) => {
      if (req.url === '/price') {
        await release.promise;
        res.end('15000');
        return;
      }
      if (req.url === '/updated') {
        updated.resolve();
        res.end();
        return;
      }
      if (req.url === '/submit') {
        clicks++;
        res.end();
        return;
      }
      showPage(
        res,
        '<p id="amount">10000</p><button onclick="fetch(\'/submit\')">예약 신청</button><a target="_blank" href="' +
          next +
          '/">예약자 인증</a><script>fetch("/price").then(r=>r.text()).then(t=>{document.querySelector("#amount").textContent=t;fetch("/updated")})</script>',
      );
    });
    origin.listen(0, '127.0.0.1');
    await once(origin, 'listening');
    const url = 'http://127.0.0.1:' + origin.address().port + '/';
    const browser = createBrowserSandbox({
      sites: [{ url, navigation: [next] }],
      headless: true,
    });
    try {
      let view = await browser.open(url);
      const button = view.controls.find((c) => c.label === '예약 신청');
      release.resolve();
      await updated.promise;
      await assert.rejects(
        browser.act({
          stamp: view.stamp,
          ref: button.ref,
          operation: 'click',
          value: null,
        }),
        /바뀌어/,
      );
      assert.equal(clicks, 0);
      view = await browser.read();
      const link = view.controls.find((c) => c.label === '예약자 인증');
      view = await browser.act({
        stamp: view.stamp,
        ref: link.ref,
        operation: 'click',
        value: null,
      });
      if (!view.needsOwner) view = await browser.read('예약자 인증');
      assert.equal(view.needsOwner, true);
      assert.equal(view.site, next);
      assert.deepEqual(view.controls, []);
      assert.equal(browser.state().image, undefined);
    } finally {
      release.resolve();
      await browser.close();
      await Promise.all(
        [origin, destination].map(
          (server) => new Promise((resolve) => server.close(resolve)),
        ),
      );
    }
  },
);

test(
  'refusing a proposed browser action closes the work session before submission',
  {
    skip: !process.env.JJOKJI_TEST_BROWSER,
    timeout: 30000,
  },
  async () => {
    const fixture = await bookingFixture(),
      token = crypto.randomUUID();
    const plan = bookingPlan(fixture.url);
    let rejected = false;
    const model = streamModel((request) =>
      rejected ? { output: textReply('작업을 취소했어요.') } : plan(request),
    );
    const host = createChatHost({
      token,
      model,
      browser: { sites: [{ url: fixture.url }], headless: true },
    });
    host.listen(0, '127.0.0.1');
    await once(host, 'listening');
    const client = createChatClient({
      token,
      baseURL: 'http://127.0.0.1:' + host.address().port,
    });
    try {
      const queued = await client.send('예약을 진행해 줘');
      assert.equal(queued.browser.active, true);
      rejected = true;
      const state = await client.decide(queued.approvals[0].id, 'reject');
      assert.equal(state.browser.active, false);
      assert.equal(fixture.reservations.length, 0);
    } finally {
      await new Promise((resolve) => host.close(resolve));
      await fixture.close();
    }
  },
);
