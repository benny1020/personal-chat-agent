import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createChatClient } from '@personal-assistant/chat-agent/client';
import { createChatHost } from '@personal-assistant/chat-agent/host';
import { ownerControl } from '../app/mac/owner-control.mjs';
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

test('private frame reuse is scoped to the same image, document and lease', async () => {
  let pixels = 'first';
  const page = {
    viewportSize: () => ({width: 1000, height: 700}),
    screenshot: async () => Buffer.from(pixels),
  };
  const session = {page, handoff: true, documentVersion: 1};
  const controller = ownerControl(() => session, () => new URL('https://booking.example'), () => {});
  const lease = crypto.randomUUID();
  const request = (action, fields = {}) => controller.command({action, lease, ...fields});
  const first = await request('acquire');
  pixels = 'second';
  const changed = await request('frame', {knownStamp: first.stamp});
  assert.ok(changed.image);
  assert.notEqual(changed.stamp, first.stamp);

  session.documentVersion++;
  await assert.rejects(request('tap', {stamp: changed.stamp, x: 0, y: 0}), /페이지가 바뀌/);
  const navigated = await request('frame', {knownStamp: changed.stamp});
  assert.equal(navigated.image, changed.image);
  assert.notEqual(navigated.stamp, changed.stamp);
  await request('release');
  const next = await request('acquire', {lease: crypto.randomUUID()});
  assert.ok(next.image);
  assert.notEqual(next.stamp, navigated.stamp);
  await assert.rejects(request('frame', {knownStamp: next.stamp}), /다른 기기/);
  controller.release();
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

test(
  'owner handoff pauses the agent in the same window until the owner continues',
  {
    skip: !process.env.JJOKJI_TEST_BROWSER,
    timeout: 30000,
  },
  async () => {
    const fixture = await bookingFixture(),
      token = crypto.randomUUID();
    let round = 0;
    const model = streamModel((request) => {
      if (round < 2) {
        const open = round++ === 0;
        return {
          output: [
            {
              type: 'function_call',
              callId: 'handoff' + round,
              name: open ? 'browser_open' : 'browser_handoff',
              arguments: JSON.stringify(open ? { url: fixture.url } : {}),
            },
          ],
        };
      }
      const last = request.input
        .filter((item) => item.type === 'function_call_result')
        .at(-1);
      const snapshot = JSON.parse(
        typeof last.output === 'string' ? last.output : last.output.text,
      );
      assert.equal(snapshot.site, new URL(fixture.url).origin);
      assert.equal(snapshot.title, '루프리 예약 연습장');
      return { output: textReply('같은 창에서 작업을 이어받았어요.') };
    });
    const server = createChatHost({
      model,
      token,
      browser: { sites: [{ url: fixture.url }], headless: true },
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const client = createChatClient({
      token,
      baseURL: 'http://127.0.0.1:' + server.address().port,
    });
    try {
      const pending = await client.send('직접 확인하게 창을 열어 줘');
      assert.equal(pending.approvals[0].tool, 'browser_handoff');
      assert.ok(pending.browser.active);
      const refreshed = await client.manage({ action: 'browserRead' });
      assert.equal(refreshed.browser.stamp, pending.browser.stamp);
      const lease = crypto.randomUUID();
      const owner = (fields) => fetch('http://127.0.0.1:' + server.address().port + '/control', {
        method:'POST', headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:JSON.stringify({lease,approval:pending.approvals[0].id,...fields})
      });
      const frame = await (await owner({action:'acquire'})).json();
      assert.ok(frame.image && frame.stamp);
      // An older iPhone sends stamp on every command and expects a full image.
      assert.equal((await (await owner({action:'frame',stamp:frame.stamp})).json()).image, frame.image);
      const idle = await (await owner({action:'frame',knownStamp:frame.stamp})).json();
      assert.equal(idle.stamp, frame.stamp);
      assert.equal(idle.unchanged, true);
      assert.equal(idle.image, undefined);
      assert.ok((await (await owner({action:'frame',knownStamp:crypto.randomUUID()})).json()).image);
      await assert.rejects(client.decide(pending.approvals[0].id,'approve'), /직접 조작/);
      assert.equal((await owner({action:'acquire',lease:crypto.randomUUID()})).status,409);
      const focus = await (await owner({action:'key', key:'Tab', stamp:frame.stamp})).json();
      assert.ok(focus.image);
      assert.notEqual(focus.stamp, frame.stamp);
      const typed = await owner({action:'type',text:'synthetic owner input', stamp:focus.stamp});
      assert.equal(typed.status,200);
      assert.equal((await owner({action:'type',text:'duplicate',stamp:focus.stamp})).status,409);
      assert.equal(JSON.stringify(await client.state()).includes('synthetic owner input'),false);
      assert.equal((await owner({action:'release'})).status,200);
      const final = await client.decide(pending.approvals[0].id, 'approve');
      assert.equal(
        final.messages.at(-1).text,
        '같은 창에서 작업을 이어받았어요.',
      );
      assert.equal(final.browser.active, false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await fixture.close();
    }
  },
);

test(
  'a redirect cannot contact an unregistered origin outside the job',
  {
    skip: !process.env.JJOKJI_TEST_BROWSER,
    timeout: 20000,
  },
  async () => {
    const { createServer } = await import('node:http');
    let requests = 0;
    const other = createServer((_req, res) => {
      requests++;
      res.end('other site');
    });
    other.listen(0, '127.0.0.1');
    await once(other, 'listening');
    const main = createServer((_req, res) =>
      res
        .writeHead(302, {
          Location: 'http://127.0.0.1:' + other.address().port + '/',
        })
        .end(),
    );
    main.listen(0, '127.0.0.1');
    await once(main, 'listening');
    const url = 'http://127.0.0.1:' + main.address().port + '/';
    const browser = createBrowserSandbox({ sites: [{ url }], headless: true });
    try {
      await assert.rejects(browser.open(url), /열지 못했어요/);
      assert.equal(requests, 0);
      assert.equal(browser.state().active, false);
    } finally {
      await browser.close();
      await Promise.all(
        [main, other].map(
          (server) => new Promise((resolve) => server.close(resolve)),
        ),
      );
    }
  },
);

test(
  'automatic mode completes the booking from one message without any confirmation taps',
  { skip: !process.env.JJOKJI_TEST_BROWSER, timeout: 45000 },
  async () => {
    const fixture = await bookingFixture();
    const token = crypto.randomUUID();
    const server = createChatHost({
      model: streamModel(bookingPlan(fixture.url)),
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
      await client.manage({ action: 'policy', tool: 'browser_act', mode: 'auto' });
      const id = crypto.randomUUID();
      const text = '예약 연습장에서 18:30 한 명 무료로 예약해 줘';
      const activities = [];
      const completed = await client.send(text, { id, onActivity: (label) => activities.push(label) });
      assert.ok(activities.includes("작업 사이트를 열고 있어요"));
      assert.ok(activities.includes("브라우저에서 작업 중이에요"));
      assert.equal(activities.at(-1), "사이트의 접수번호를 확인하고 있어요");
      assert.deepEqual(completed.approvals, []);
      assert.equal(completed.browser.active, false);
      assert.match(completed.messages.at(-1).text, /예약번호 DEMO-1830/);
      assert.equal(completed.activity.filter((item) => item.outcome === 'requested').length, 0);
      assert.equal(completed.activity.filter((item) => item.tool === 'browser_act' && item.outcome === 'done').length, 4);
      await client.send(text, { id });
      assert.deepEqual(fixture.reservations, [{ guest: '테스트', slot: '18:30' }]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await fixture.close();
    }
  },
);
