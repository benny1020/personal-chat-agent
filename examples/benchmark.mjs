// Run from the repository. No account, model request or persistent database is used.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createChatClient } from '@personal-assistant/chat-agent/client';
import { createService } from '../app/mac/service.mjs';
import { openStore } from '../app/mac/store.mjs';
import { streamModel, textReply } from '../test/stream-model.mjs';

const chunks = Array.from({ length: 256 }, () => '가');
const answer = chunks.join('');
const store = openStore();
store.transaction(() => {
  for (let i = 0; i < 100; i++) store.save('기억 ' + i);
});
const model = streamModel(() => ({
  chunks,
  output: textReply(answer),
  afterFirst: () => delay(200),
}));
const token = crypto.randomUUID();
const server = createService({ model, token, store });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const baseURL = 'http://127.0.0.1:' + server.address().port;
  let nextRead;
  const client = createChatClient({ baseURL, token, fetch: async (url, init) => {
    const response = await fetch(url, init);
    if (init.method === 'GET') nextRead = {
      status: response.status,
      bytes: (await response.clone().arrayBuffer()).byteLength,
    };
    return response;
  } });
  async function sample() {
    let frames = 0,
      text = '',
      firstMs;
    const start = performance.now();
    const state = await client.send('한 글자씩 보내 줘', {
      onEvent(event) {
        if (event.type !== 'text') return;
        firstMs ??= performance.now() - start;
        frames++;
        text += event.delta;
      },
    });
    assert.equal(text, answer);
    assert.equal(state.messages.at(-1).text, answer);
    return { firstMs, totalMs: performance.now() - start, frames };
  }
  await sample(); // warm up the SDK and connection
  const samples = [];
  for (let i = 0; i < 5; i++) samples.push(await sample());
  function median(field) {
    return +samples
      .map((s) => s[field])
      .sort((a, b) => a - b)[2]
      .toFixed(1);
  }

  await client.state();
  const headers = { Authorization: 'Bearer ' + token };
  const full = await fetch(baseURL + '/state', { headers });
  const tag = full.headers.get('etag');
  assert.ok(tag);
  const snapshotBytes = (await full.arrayBuffer()).byteLength;
  async function bodyBytes(conditional) {
    let bytes = 0;
    for (let i = 0; i < 20; i++) {
      const response = await fetch(baseURL + '/state', {
        headers: conditional ? { ...headers, 'If-None-Match': tag } : headers,
      });
      assert.equal(response.status, conditional ? 304 : 200);
      bytes += (await response.arrayBuffer()).byteLength;
    }
    return bytes;
  }
  console.log(
    JSON.stringify(
      {
        node: process.version,
        inputDeltas: chunks.length,
        medianFrames: median('frames'),
        medianFirstMs: median('firstMs'),
        medianCompleteMs: median('totalMs'),
        firstReadAfterTurn: nextRead,
        snapshotBytes,
        idleReads: 20,
        unconditionalBytes: await bodyBytes(false),
        conditionalBytes: await bodyBytes(true),
      },
      null,
      2,
    ),
  );
} finally {
  await new Promise((resolve) => server.close(resolve));
  store.close();
}
