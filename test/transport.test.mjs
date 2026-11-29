import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createService } from '../app/mac/service.mjs';
import { createChatClient } from '@personal-assistant/chat-agent/client';
import { streamModel, textReply } from './stream-model.mjs';

test(
  'partial text reaches another consumer before completion and conditional reads omit the body',
  { timeout: 10000 },
  async (t) => {
    const gate = Promise.withResolvers(),
      first = Promise.withResolvers();
    t.after(() => gate.resolve());
    const received = Promise.withResolvers(), startModel = Promise.withResolvers();
    t.after(() => startModel.resolve());
    const chunks = ['안녕', '하세요 🌿'];
    const model = streamModel(async () => {
      await startModel.promise;
      return {
        chunks,
        output: textReply(chunks.join('')),
        afterFirst: () => gate.promise,
      };
    });
    const token = randomUUID();
    const server = createService({ token, model });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((r) => server.close(r)));
    const baseURL = 'http://127.0.0.1:' + server.address().port;
    const responses = [];
    const client = createChatClient({
      baseURL,
      token,
      fetch: async (...args) => {
        const r = await fetch(...args);
        responses.push(r.status);
        return r;
      },
    });
    assert.equal((await client.state()).messages.length, 0);
    assert.equal((await client.state()).messages.length, 0);
    assert.deepEqual(responses, [200, 304]);
    const receipts = [];
    let text = '';
    const id = randomUUID();
    const pending = client.send('인사', {
      id,
      onReceipt: (r) => {
        receipts.push(r);
        if (r.status === 'received') received.resolve();
      },
      onEvent: (e) => {
        if (e.type === 'text') {
          text += e.delta;
          first.resolve(text);
        }
      },
    });
    try {
      await received.promise;
      const queued = await client.state();
      assert.equal(queued.messages[0].readAt, null);
      assert.equal(queued.replying, false);
      startModel.resolve();
      assert.equal(await first.promise, '안녕');
      assert.deepEqual(receipts.map(r => r.status), ['received', 'read']);
      assert.equal(receipts[0].messageId, receipts[1].messageId);
      assert.equal((await client.state()).busy, true);
    } finally {
      startModel.resolve();
      gate.resolve();
    }
    const state = await pending;
    assert.equal(text, chunks.join(''));
    assert.equal(state.messages[0].id, receipts[0].messageId);
    assert.ok(Date.parse(state.messages[0].readAt));
    assert.equal(state.messages.at(-1).text, text);
    assert.equal(
      (
        await client.send('인사', {
          id,
          onEvent: () => assert.fail('중복 재실행'),
        })
      ).messages.length,
      2,
    );
    assert.equal((await client.state()).messages.length, 2);
    assert.equal(responses.at(-1), 304);
    await client.state();
    assert.equal(responses.at(-1), 304);
  },
);

test('streamed tool approval executes once and resumes on the same handle', async (t) => {
  let round = 0;
  const model = streamModel(() =>
    ++round === 1
      ? {
          output: [
            {
              type: 'function_call',
              name: 'save_note',
              callId: 'note',
              arguments: '{"text":"창가"}',
            },
          ],
        }
      : { chunks: ['저장했어요.'], output: textReply('저장했어요.') },
  );
  const token = randomUUID(),
    server = createService({ model, token });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const client = createChatClient({
    baseURL: 'http://127.0.0.1:' + server.address().port,
    token,
  });
  const queued = await client.send('기억해줘', { onEvent: () => {} });
  assert.equal(queued.notes.length, 0);
  const frames = [];
  const final = await client.decide(queued.approvals[0].id, 'approve', {
    onEvent: (e) => frames.push(e),
  });
  assert.deepEqual(frames, [{ type: 'text', delta: '저장했어요.' }]);
  assert.equal(final.notes[0].text, '창가');
  assert.equal(await client.state(), final);
  const managed = await client.manage({action: 'policy', tool: 'save_note', mode: 'ask'});
  assert.equal(await client.state(), managed);
  const other = createChatClient({ baseURL: 'http://127.0.0.1:' + server.address().port, token });
  await other.send('새 대화');
  const updated = await client.state();
  assert.notEqual(updated, managed);
  assert.equal(updated.messages.length, managed.messages.length + 2);
});

test('portable client preserves split UTF-8, accepts JSON servers, and rejects incomplete streams', async () => {
  const state = { messages: [], approvals: [], busy: false };
  const data = new TextEncoder().encode(
    '{"type":"text","delta":"한글🌿"}\n' +
      JSON.stringify({ type: 'state', state }) +
      '\n',
  );
  const response = (bytes) =>
    new Response(
      new ReadableStream({
        start(c) {
          for (const b of bytes) c.enqueue(Uint8Array.of(b));
          c.close();
        },
      }),
      { headers: { 'Content-Type': 'application/x-ndjson' } },
    );
  const make = (fetch) =>
    createChatClient({ baseURL: 'https://example.test/assistant', fetch });
  const events = [];
  assert.deepEqual(
    await make(async (u) => {
      assert.equal(u.pathname, '/assistant/messages');
      return response(data);
    }).send('안녕', { onEvent: (e) => events.push(e) }),
    state,
  );
  assert.deepEqual(events, [{ type: 'text', delta: '한글🌿' }]);
  assert.deepEqual(
    await make(async () => Response.json(state)).send('안녕', {
      onEvent: () => assert.fail(),
    }),
    state,
  );
  await assert.rejects(
    make(async () => response(data.slice(0, -2))).send('안녕', {
      onEvent: () => {},
    }),
    /끊겼/,
  );
  assert.throws(
    () =>
      createChatClient({ baseURL: 'http://remote.example', token: 'secret' }),
    /HTTPS/,
  );
});

test('stream frames preserve Unicode line separators across native line readers', async (t) => {
  const text = '첫\u2028줄\u0085다음\u2029문단';
  const token = randomUUID();
  const server = createService({
    token,
    model: streamModel(() => ({ chunks: [text], output: textReply(text) })),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/messages';
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/x-ndjson',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: randomUUID(), text: '글을 보여줘' }),
  });
  const frames = (await response.text())
    .trim()
    .split(/[\n\u0085\u2028\u2029]/)
    .map((line) => JSON.parse(line));
  assert.equal(frames[0].delta, text);
  assert.equal(frames.at(-1).state.messages.at(-1).text, text);
});

test('a failed progress observer leaves a tool request available for approval', async () => {
  const { createChat, tool } = await import('@personal-assistant/chat-agent');
  const { z } = await import('zod');
  let executions = 0,
    rounds = 0;
  const model = streamModel(() =>
    ++rounds === 1
      ? {
          chunks: ['확인'],
          output: [
            {
              type: 'function_call',
              name: 'remember',
              callId: 'a',
              arguments: '{}',
            },
          ],
        }
      : { output: textReply('완료') },
  );
  const chat = createChat({
    model,
    tools: [
      {
        access: 'confirm',
        tool: tool({
          name: 'remember',
          description: '메모',
          parameters: z.object({}),
          execute: () => ++executions,
        }),
      },
    ],
  });
  const result = await chat.send('메모', undefined, () => {
    throw Error('view closed');
  });
  assert.equal(executions, 0);
  assert.equal(result.status, 'approval_required');
  assert.equal(
    (await chat.decide(result.requests[0].id, 'approve')).text,
    '완료',
  );
  assert.equal(executions, 1);
});

test('rejects a stream that declares completion without a usable state', async () => {
  const chat = createChatClient({
    baseURL: 'https://example.test',
    fetch: async () =>
      new Response('{"type":"state"}\n', {
        headers: { 'Content-Type': 'application/x-ndjson' },
      }),
  });
  await assert.rejects(chat.send('상태', { onEvent() {} }), /상태 형식/);
});

test('a provider failure before response start leaves the stored message unread', async t => {
  const model = streamModel(() => { throw Error('provider unavailable'); });
  const token = randomUUID();
  const server = createService({token, model});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const client = createChatClient({baseURL: 'http://127.0.0.1:' + server.address().port, token});
  const receipts = [];
  const state = await client.send('연결 확인', {onReceipt: r => receipts.push(r.status)});
  assert.deepEqual(receipts, ['received']);
  assert.equal(state.messages[0].readAt, null);
  assert.equal(state.replying, false);
});
