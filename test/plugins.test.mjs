import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { createChat, defineAgentPlugin, defineAgentTool, tool } from '@personal-assistant/chat-core';
import { createChatHost } from '@personal-assistant/chat-agent/host';
import { streamModel, textReply } from './stream-model.mjs';

function lookup(name, initial = 'auto') {
  return defineAgentTool({
    name, initial, parameters: z.object({}), description: name,
    run: () => 'found',
  });
}

test('plugin registration rejects ambiguous names before starting a session or host', () => {
  const first = lookup('lookup');
  const plugin = defineAgentPlugin({ id: 'first', tools: [first] });
  const model = streamModel(() => assert.fail('unexpected model call'));
  assert.throws(() => lookup('normalizes-to-another-name'));
  assert.throws(() => defineAgentPlugin({ id: 'two', tools: [first, first] }), /중복/);
  assert.throws(() => createChat({ model, plugins: [plugin, plugin] }), /플러그인 ID/);
  assert.throws(() => createChat({ model, plugins: [plugin, { id: 'other', tools: [first] }] }), /도구 이름/);
  assert.throws(() => createChat({
    model, plugins: [plugin],
    tools: [{ access: 'read', tool: tool({ name: first.name, description: 'legacy', parameters: z.object({}), execute: () => '' }) }],
  }), /도구 이름/);
  assert.throws(() => createChatHost({
    token: crypto.randomUUID(), plugins: [{ id: 'reserved', tools: [lookup('browser_read')] }],
  }), /도구 이름/);
});

test('tool visibility and policy belong to each standalone session', async () => {
  const names = [];
  const model = streamModel(request => {
    names.push(request.tools.map(item => item.name));
    return { output: textReply('ok') };
  });
  const plugin = defineAgentPlugin({ id: 'search', tools: [lookup('find_item'), lookup('hidden_item', 'off')] });
  await createChat({ model, plugins: [plugin] }).send('lookup');
  await createChat({ model }).send('other app');
  assert.deepEqual(names, [['find_item'], []]);
});

test('an opted-in plugin can schedule an approved job without acquiring app-specific behavior', async t => {
  const { once } = await import('node:events');
  const { setTimeout: delay } = await import('node:timers/promises');
  const { createChatClient } = await import('@personal-assistant/chat-client');
  const executed = [];
  const scheduledName = 'calendar_import_for_my_project';
  const plugin = defineAgentPlugin({ id: 'importer', tools: [
    defineAgentTool({
      name: scheduledName, description: 'Import one file', schedulable: true, mustConfirm: true,
      parameters: z.object({ file: z.object({ label: z.string().overwrite(value => value + '!') }) }),
      summary: args => args.file.label,
      run: args => { executed.push(args); },
    }),
    lookup('mail_read'),
  ] });
  const now = Date.now();
  const deferred = { tool: scheduledName, at: new Date(now + 1000).toISOString(),
    expires: new Date(now + 30000).toISOString(), arguments: JSON.stringify({ file: { label: 'report' } }) };
  let first = true;
  const model = streamModel(request => {
    if (!first) return { output: textReply('예약했어요') };
    first = false;
    const schedule = request.tools.find(tool => tool.name === 'schedule_action');
    assert.match(schedule.description, new RegExp(scheduledName));
    assert.doesNotMatch(schedule.description, /mail_read/);
    return { output: [{ type: 'function_call', name: 'schedule_action', callId: 'defer', arguments: JSON.stringify(deferred) }] };
  });
  const token = crypto.randomUUID();
  const server = createChatHost({ token, model, plugins: [plugin] }).listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await server.resourcesClosed; });
  await once(server, 'listening');
  const client = createChatClient({ token, baseURL: 'http://127.0.0.1:' + server.address().port });
  const pending = await client.send('가져오기를 예약해 줘');
  assert.equal(pending.connections.google, false);
  assert.match(pending.approvals[0].display, /report!/);
  assert.deepEqual(executed, []);
  await client.decide(pending.approvals[0].id, 'approve');
  let job;
  const deadline = Date.now() + 8000;
  do {
    await delay(100);
    [job] = (await client.state()).organizer.jobs;
  } while (job.status === 'waiting' && Date.now() < deadline);
  assert.equal(job.status, 'done');
  assert.deepEqual(executed, [{ file: { label: 'report!' } }]);
});
