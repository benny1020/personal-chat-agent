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
