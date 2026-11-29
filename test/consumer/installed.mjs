import assert from 'node:assert/strict';
import { once } from 'node:events';

function absent(name) {
  assert.throws(() => import.meta.resolve(name), { code: 'ERR_MODULE_NOT_FOUND' });
}
const mode = process.argv[2];
const { createChatClient } = await import('@personal-assistant/chat-client');
if (mode === 'client') {
  for (const name of ['@personal-assistant/chat-core', '@openai/agents-core', 'playwright-core', 'pdf-lib']) absent(name);
  const state = { messages: [], approvals: [], busy: false };
  const client = createChatClient({ baseURL: 'https://example.invalid/', fetch: () => Response.json(state) });
  assert.deepEqual(await client.state(), state);
} else {
  const { createChat } = await import('@personal-assistant/chat-core');
  const { ticketPlugin } = await import('./build/ticket-plugin.js');
  const ticketTitles = [];
  const createTicket = async title => { ticketTitles.push(title); return 'T-123'; };
  const title = '배송 문의';
  const args = JSON.stringify({ title });
  let calls = 0;
  const model = {
    async getResponse(request) {
      if (mode === 'host') assert.match(request.systemInstructions, /help desk assistant/);
      const output = ++calls === 1
        ? [{ type: 'function_call', name: 'create_ticket', callId: 't1', arguments: args }]
        : [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'T-123' }] }];
      return { usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 }, output };
    },
  };

  if (mode === 'core') {
    for (const name of ['@personal-assistant/chat-agent', '@openai/agents-openai', 'playwright-core', 'pdf-lib']) absent(name);
    const chat = createChat({ model, plugins: [ticketPlugin(createTicket)] });
    const pending = await chat.send(title);
    assert.deepEqual(ticketTitles, []);
    assert.equal(pending.requests[0].arguments, args);
    assert.equal((await chat.decide(pending.requests[0].id, 'approve')).text, 'T-123');
  } else {
    const { mountChat } = await import('@personal-assistant/chat-agent/ui');
    assert.equal(typeof mountChat, 'function');
    assert.ok(import.meta.resolve('@personal-assistant/chat-agent/ui.css').endsWith('/ui/chat.css'));
    const { host } = await import('./build/host.js');
    const token = crypto.randomUUID();
    const server = host(model, token, createTicket);
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const client = createChatClient({ token, baseURL: 'http://127.0.0.1:' + server.address().port });
      const pending = await client.send(title);
      assert.deepEqual(ticketTitles, []);
      assert.equal(pending.approvals[0].display, title);
      const state = await client.decide(pending.approvals[0].id, 'approve');
      assert.equal(state.messages.at(-1).text, 'T-123');
      assert.ok(state.activity.some(event => event.tool === 'create_ticket' && event.outcome === 'done'));
    } finally {
      server.close();
      await server.resourcesClosed;
    }
  }
  assert.deepEqual(ticketTitles, [title]);
}
console.log('Verified installed package:', mode);
