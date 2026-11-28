import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { z } from 'zod';
import { createChatClient } from '@personal-assistant/chat-agent/client';
import {
  createChatHost,
  defineHostTool,
} from '@personal-assistant/chat-agent/host';
import { streamModel, textReply } from './stream-model.mjs';

test('another app can register a typed tool and use the existing policy, approval and audit routes', async (t) => {
  const executions = [];
  const zone = defineHostTool({
    name: 'zone_label',
    title: '시간대 이름',
    scope: '입력한 도시 한 곳',
    description: '도시 표기를 돌려준다.',
    parameters: z.object({ city: z.string() }),
    run: ({ city }) => {
      executions.push(city);
      return city;
    },
  });
  const args = JSON.stringify({ city: '서울' });
  let round = 0;
  const model = streamModel(() =>
    ++round % 2
      ? {
          output: [
            {
              type: 'function_call',
              name: zone.name,
              callId: 'a' + round,
              arguments: args,
            },
          ],
        }
      : { output: textReply('서울이에요.') },
  );
  const token = crypto.randomUUID();
  assert.throws(() => createChatHost({ token, tools: [zone, zone] }), /중복/);
  const server = createChatHost({ token, model, tools: [zone] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const client = createChatClient({
    token,
    baseURL: 'http://127.0.0.1:' + server.address().port,
  });
  assert.equal(
    (await client.state()).tools.find((item) => item.id === zone.name).mode,
    'ask',
  );
  const pending = await client.send('서울 표기 확인');
  assert.equal(pending.approvals[0].arguments, args);
  assert.deepEqual(executions, []);
  const done = await client.decide(pending.approvals[0].id, 'approve');
  assert.deepEqual(executions, ['서울']);
  assert.ok(
    done.activity.some(
      (event) => event.tool === zone.name && event.outcome === 'done',
    ),
  );
  const second = await client.send('다시 확인');
  await client.manage({ action: 'policy', tool: zone.name, mode: 'off' });
  await client.decide(second.approvals[0].id, 'approve');
  assert.deepEqual(executions, ['서울']);
});
