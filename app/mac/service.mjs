import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { z } from 'zod';
import { createChat, tool } from '@personal-assistant/chat-agent';

// One private Mac, one paired owner, one conversation.
export function createService({ model, token, notes }) {
  if (typeof token !== 'string' || token.length < 32) throw new Error('연결 키는 32자 이상이어야 합니다.');
  const authorization = Buffer.from('Bearer ' + token);
  const list = tool({
    name: 'list_notes', description: '보관함에 저장한 실제 메모를 조회한다.',
    parameters: z.object({}), execute: () => notes.list(),
  });
  const save = tool({
    name: 'save_note', description: '사용자가 기억해 달라고 한 내용을 보관함에 저장한다.',
    parameters: z.object({ text: z.string().min(1).max(4000) }),
    execute: ({ text }) => notes.save(text),
  });
  const chat = createChat({
    model, instructions: '이름은 쪽지. 한국어로 간결하고 다정하게 답한다. 메모 저장은 save_note, 조회는 list_notes를 사용한다. 외부 예약·결제 도구는 아직 없다. 실행 결과로 확인한 일만 완료로 말한다.',
    tools: [{ access: 'read', tool: list }, { access: 'confirm', tool: save }],
  });
  const messages = [];
  const seen = new Map();
  let approvals = [];
  let busy = false;
  const state = () => ({ messages, approvals, notes: notes.list(), busy });
  const message = (role, text) => messages.push({ id: randomUUID(), role, text });
  const respond = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const send = z.object({ id: z.uuid(), text: z.string().trim().min(1).max(8000) });
  const decision = z.object({ id: z.uuid(), approvalId: z.uuid(), decision: z.enum(['approve', 'reject']) });

  return createServer(async (req, res) => {
    const presented = Buffer.from(req.headers.authorization ?? '');
    if (presented.length !== authorization.length || !timingSafeEqual(presented, authorization))
      return respond(res, 401, { error: '맥의 연결 키를 확인해 주세요.' });
    if (req.method === 'GET' && req.url === '/state') return respond(res, 200, state());
    if (req.method !== 'POST' || !['/messages', '/decisions'].includes(req.url))
      return respond(res, 404, { error: '지원하지 않는 경로입니다.' });

    let body;
    try {
      const chunks = [];
      let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 65536) return respond(res, 413, { error: '내용이 너무 깁니다.' });
        chunks.push(chunk);
      }
      const schema = req.url === '/messages' ? send : decision;
      body = schema.parse(JSON.parse(Buffer.concat(chunks).toString()));
    } catch { return respond(res, 400, { error: '입력 내용을 확인해 주세요.' }); }

    const signature = req.url + JSON.stringify(body);
    if (seen.has(body.id)) {
      const previous = seen.get(body.id);
      if (previous !== signature || busy) return respond(res, 409, { error: '요청 상태를 다시 확인해 주세요.' });
      return respond(res, 200, state());
    }
    if (busy) return respond(res, 409, { error: '앞선 요청을 처리하고 있어요.' });
    if (req.url === '/messages' && approvals.length)
      return respond(res, 409, { error: '대기 중인 승인을 먼저 선택해 주세요.' });
    if (req.url === '/decisions' && !approvals.some(item => item.id === body.approvalId))
      return respond(res, 409, { error: '이미 처리했거나 만료된 요청이에요.' });
    seen.set(body.id, signature);
    busy = true;
    try {
      let result;
      if (req.url === '/messages') {
        message('user', body.text);
        result = await chat.send(body.text, AbortSignal.timeout(120000));
      } else {
        approvals = approvals.filter(item => item.id !== body.approvalId);
        message('status', body.decision === 'approve' ? '승인했어요.' : '거절했어요.');
        result = await chat.decide(body.approvalId, body.decision, AbortSignal.timeout(120000));
      }
      approvals = result.status === 'approval_required' ? result.requests : [];
      if (result.status === 'answered') message('assistant', result.text);
    } catch {
      message('status', '응답을 끝까지 받지 못했어요. 보관함에서 저장 결과를 확인해 주세요.');
    } finally {
      busy = false;
    }
    respond(res, 200, state());
  });
}
