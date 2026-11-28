import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { Usage } from '@openai/agents-core';
import { createService } from '../app/mac/service.mjs';

test('맥 API는 승인 전 메모를 쓰지 않고 같은 요청을 재전송해도 한 번만 저장한다', async t => {
  const notes = [];
  let round = 0;
  const model = {
    async getResponse() {
      round++;
      const output = round === 1
        ? { type: 'function_call', name: 'save_note', callId: 'note1', arguments: '{"text":"창가 좌석"}' }
        : { type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: '기억했어요.' }] };
      return { usage: new Usage(), output: [output] };
    },
  };
  const token = randomUUID();
  const server = createService({ model, token, notes: {
    list: () => notes,
    save: text => { const note = { id: randomUUID(), text }; notes.push(note); return note; },
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  const call = (path, body) => fetch(url + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal((await fetch(url + '/state')).status, 401);
  const req = { id: randomUUID(), text: '창가 좌석을 기억해 줘' };
  const pending = await (await call('/messages', req)).json();
  assert.equal(pending.approvals.length, 1);
  assert.equal(pending.notes.length, 0);
  assert.deepEqual(pending, await (await call('/messages', req)).json());
  assert.equal((await call('/messages', { ...req, text: '다른 지시' })).status, 409);
  const decision = { id: randomUUID(), approvalId: pending.approvals[0].id, decision: 'approve' };
  const confirmed = await (await call('/decisions', decision)).json();
  assert.equal(confirmed.messages.at(-1).text, '기억했어요.');
  assert.equal(confirmed.approvals.length, 0);
  assert.deepEqual(await (await call('/decisions', decision)).json(), confirmed);
  assert.equal((await call('/decisions', { ...decision, id: randomUUID() })).status, 409);
  assert.equal(notes.length, 1);
  assert.deepEqual((await (await call('/state')).json()).notes, notes);
  assert.equal(round, 2);
});
