import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { z } from 'zod';
import { createChat, defineAgentPlugin, defineAgentTool } from '@personal-assistant/chat-core';
import { createAPIModel } from '@personal-assistant/chat-core/openai';
import { selectHostModel } from '../app/mac/api-model.mjs';

const settings = { apiKey: 'gateway-test-key', model: 'tenant/model-1' };

async function gateway(t, reply) {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = { url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(chunks)) };
    requests.push(request);
    reply(res, requests.length, request);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { base: 'http://127.0.0.1:' + server.address().port, requests };
}

function stream(res, parts, finish) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const delta of parts) {
    res.write('data: ' + JSON.stringify({ id: 'chunk-1', object: 'chat.completion.chunk',
      created: 1, model: settings.model, choices: [{ index: 0, delta, finish_reason: null }] }) + '\n\n');
  }
  res.write('data: ' + JSON.stringify({ id: 'chunk-1', object: 'chat.completion.chunk',
    created: 1, model: settings.model, choices: [{ index: 0, delta: {}, finish_reason: finish }] }) + '\n\n');
  res.end('data: [DONE]\n\n');
}

test('a custom chat endpoint authenticates, streams a tool call and resumes only after approval', async t => {
  const { base, requests } = await gateway(t, (res, count) => {
    if (count === 1) stream(res, [{ role: 'assistant', tool_calls: [{ index: 0, id: 'call1', type: 'function',
      function: { name: 'remember', arguments: '{"text":"회의"}' } }] }], 'tool_calls');
    else stream(res, [{ role: 'assistant', content: '기억' }, { content: '했어요.' }], 'stop');
  });
  const saved = [], events = [];
  const plugin = defineAgentPlugin({ id: 'notes', tools: [defineAgentTool({
    name: 'remember', description: 'Remember a note', parameters: z.object({ text: z.string() }),
    run: ({ text }) => { saved.push(text); return 'note-01'; },
  })] });
  const prior = process.env.OPENAI_CUSTOM_HEADERS;
  process.env.OPENAI_CUSTOM_HEADERS = 'Authorization: Bearer unrelated\nX-Private-Other-Service: unrelated';
  t.after(() => { if (prior === undefined) delete process.env.OPENAI_CUSTOM_HEADERS; else process.env.OPENAI_CUSTOM_HEADERS = prior; });
  const chat = createChat({ plugins: [plugin], model: createAPIModel({
    ...settings, baseURL: base + '/tenant/v1/chat/completions',
  }) });
  const pending = await chat.send('기억해 줘', undefined, event => events.push(event));
  assert.equal(pending.requests[0].tool, 'remember');
  assert.deepEqual(saved, []);
  const answer = await chat.decide(pending.requests[0].id, 'approve', undefined, event => events.push(event));
  assert.equal(answer.text, '기억했어요.');
  assert.equal(events.filter(e => e.type === 'text').map(e => e.delta).join(''), answer.text);
  assert.deepEqual(saved, ['회의']);
  assert.equal(requests.length, 2);
  for (const req of requests) {
    assert.equal(req.url, '/tenant/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer ' + settings.apiKey);
    assert.equal(req.headers['x-private-other-service'], undefined);
    assert.equal(req.body.model, settings.model);
    assert.equal(req.body.stream, true);
  }
  assert.ok(requests[1].body.messages.some(row => row.role === 'tool' && row.tool_call_id === 'call1'));
});

test('Responses API prefixes, an exact gateway URL and its query are preserved', async t => {
  const { base, requests } = await gateway(t, res => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'resp_test', object: 'response', created_at: 1, status: 'completed',
      model: settings.model, output: [{ type: 'message', id: 'msg1', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: 'ok', annotations: [] }] }],
      usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }));
  });
  for (const address of [{ baseURL: base + '/team/v1/?version=2' }, { endpoint: base + '/predict?version=3', format: 'responses' }]) {
    const chat = createChat({ model: createAPIModel({ ...settings, ...address }) });
    assert.equal((await chat.send('hello')).text, 'ok');
  }
  assert.deepEqual(requests.map(req => req.url), ['/team/v1/responses?version=2', '/predict?version=3']);
  assert.ok(requests.every(req => req.body.model === settings.model && req.body.input && req.headers.authorization === 'Bearer ' + settings.apiKey));
});

test('explicit auth mode and API routing have deterministic precedence; invalid config never uses a saved login', async t => {
  const never = () => assert.fail('unexpected credential lookup');
  const { base, requests } = await gateway(t, res => {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'invalid key' } }));
  });
  const env = { OPENAI_API_KEY: settings.apiKey, OPENAI_MODEL: settings.model,
    OPENAI_BASE_URL: base + '/api/', OPENAI_API_FORMAT: 'chat-completions' };
  const selected = selectHostModel(env, never, never);
  assert.equal(selected.modelSource, '사용자 설정 API');
  await assert.rejects(createChat(selected).send('test'), { status: 401 });
  assert.equal(requests[0].url, '/api/chat/completions');
  assert.equal(requests.length, 1);
  assert.deepEqual(selectHostModel({ ...env, JJOKJI_MODEL_AUTH: 'chatgpt' }, never, name => name),
    { model: settings.model, modelSource: 'ChatGPT 구독' });
  assert.equal(selectHostModel({}, () => true, () => 'plan').model, 'plan');
  assert.deepEqual(selectHostModel({}, () => false, never), {});
  assert.deepEqual(selectHostModel({ JJOKJI_MODEL_AUTH: 'api' }, never, never), {});
  assert.throws(() => selectHostModel({ OPENAI_BASE_URL: base }, never, never), /키와 모델/);
  assert.throws(() => createAPIModel({ ...settings, endpoint: 'file:///etc/hosts' }), /프로토콜/);
  assert.throws(() => createAPIModel({ ...settings, endpoint: base, baseURL: base }), /하나/);
  assert.throws(() => createAPIModel({ ...settings, endpoint: base + '/responses', format: 'chat-completions' }), /형식/);
});

test('simultaneous SDK sessions keep each provider key and model scoped to its own endpoint', async t => {
  const providers = await Promise.all(['one', 'two'].map(async id => {
    const { base, requests } = await gateway(t, res => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'chat-fixture', object: 'chat.completion', model: id, created: 1,
        choices: [{ index: 0, message: { role: 'assistant', content: id }, finish_reason: 'stop' }] }));
    });
    const model = createAPIModel({ endpoint: base + '/generate', format: 'chat-completions',
      apiKey: 'key-' + id, apiKeyHeader: id === 'two' ? 'X-API-Key' : undefined, model: id });
    return { id, requests, chat: createChat({ model }) };
  }));
  await Promise.all(providers.map(async ({ id, requests, chat }) => {
    assert.equal((await chat.send('ping')).text, id);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].headers.authorization, id === 'one' ? 'Bearer key-one' : undefined);
    assert.equal(requests[0].headers['x-api-key'], id === 'two' ? 'key-two' : undefined);
    assert.equal(requests[0].body.model, id);
  }));
});
