import test from 'node:test';
import assert from 'node:assert/strict';
import { Usage } from '@openai/agents-core';
import OpenAI from 'openai';
import { z } from 'zod';
import { createChat, OpenAIResponsesModel, tool } from '@personal-assistant/chat-agent';

function reply(text) {
  return { type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }] };
}

function call(name, id, args) {
  return { type: 'function_call', name, callId: id, arguments: JSON.stringify(args) };
}

function scriptedModel(...rounds) {
  return {
    async getResponse(request) {
      assert.ok(rounds.length, '예상치 않은 추가 모델 호출');
      return { usage: new Usage(), output: await rounds.shift()(request) };
    },
    getStreamedResponse() { throw new Error('Unexpected streaming request'); },
  };
}

function exampleTool(name, execute) {
  return tool({ name, description: name, parameters: z.object({ label: z.string() }), execute });
}

test('같은 대화는 원문과 도구 결과를 이어받고 다른 대화는 분리한다', async () => {
  const model = scriptedModel(
    () => [call('lookup', 'c1', { label: '회의' })],
    request => {
      assert.match(JSON.stringify(request.input), /테스트 시간표/);
      return [reply('오후 세 시입니다.')];
    },
    request => {
      assert.match(JSON.stringify(request.input), /오후 세 시/);
      return [reply('회의 시간입니다.')];
    },
    request => {
      assert.doesNotMatch(JSON.stringify(request.input), /회의|테스트 시간표/);
      return [reply('안녕하세요.')];
    },
  );
  const chat = createChat({ model, tools: [
    { access: 'read', tool: exampleTool('lookup', ({ label }) => '테스트 시간표 ' + label) },
  ] });
  assert.deepEqual(await chat.send('회의 알려줘'), { status: 'answered', text: '오후 세 시입니다.' });
  assert.equal((await chat.send('그게 뭔데?')).text, '회의 시간입니다.');
  assert.equal((await createChat({ model }).send('안녕')).text, '안녕하세요.');
});

test('승인 전에는 동작하지 않고 한 요청만 승인하고 다른 요청은 거절한다', async () => {
  const executed = [];
  const model = scriptedModel(
    () => [call('save_note', 'a', { label: '첫째' }), call('save_note', 'b', { label: '둘째' })],
    () => [reply('처리했습니다.')],
  );
  const chat = createChat({ model, tools: [
    { access: 'confirm', tool: exampleTool('save_note', ({ label }) => { executed.push(label); return label; }) },
  ] });
  const result = await chat.send('기록해줘');
  assert.equal(result.status, 'approval_required');
  const [first, second] = result.requests;
  assert.equal(first.tool, 'save_note');
  assert.deepEqual(JSON.parse(first.arguments), { label: '첫째' });
  assert.deepEqual(executed, []);
  await assert.rejects(chat.send('새 메시지'), /승인/);
  await assert.rejects(chat.decide(first.id, null), /승인 또는 거절/);
  await assert.rejects(createChat({ model }).decide(first.id, 'approve'), /승인 요청이 없/);
  const rest = await chat.decide(first.id, 'approve');
  assert.deepEqual(rest.requests, [second]);
  assert.deepEqual(executed, []);
  assert.equal((await chat.decide(second.id, 'reject')).status, 'answered');
  assert.deepEqual(executed, ['첫째']);
  await assert.rejects(chat.decide(first.id, 'approve'), /승인 요청이 없/);
});

test('처리 중 다른 전송, 빈 메시지, 이미 취소된 요청을 거른다', async () => {
  const release = Promise.withResolvers();
  const model = scriptedModel(async () => { await release.promise; return [reply('완료')]; });
  const chat = createChat({ model });
  await assert.rejects(chat.send('  '), /메시지/);
  await assert.rejects(chat.send('중단', AbortSignal.abort()), { name: 'AbortError' });
  const first = chat.send('처음');
  await assert.rejects(chat.send('중복'), /처리 중/);
  release.resolve();
  assert.equal((await first).text, '완료');
});

test('공식 Responses 모델 어댑터와 왕복한다 (모의 HTTP 전송)', async () => {
  let contacted = 0;
  const client = new OpenAI({
    apiKey: 'fixture-key',
    fetch: async (url, options) => {
      assert.match(String(url), /\/responses$/);
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'fixture-model');
      assert.equal(body.store, false);
      assert.match(JSON.stringify(body.input), /안녕/);
      contacted++;
      return Response.json({
        id: 'resp_fixture', object: 'response', created_at: 0,
        status: 'completed', model: body.model,
        output: [{ id: 'msg_fixture', ...reply('반가워요.') }],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: {}, output_tokens_details: {} },
      });
    },
  });
  const chat = createChat({ model: new OpenAIResponsesModel(client, 'fixture-model') });
  assert.equal((await chat.send('안녕')).text, '반가워요.');
  assert.equal(contacted, 1);
});
