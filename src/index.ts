import { randomUUID } from 'node:crypto';
import {
  Agent, MemorySession, Runner,
  type Model, type RunState, type RunToolApprovalItem, type Session, type Tool,
} from '@openai/agents-core';

export { OpenAIResponsesModel } from '@openai/agents-openai';
export { tool, MemorySession } from '@openai/agents-core';
export type { Model, Session } from '@openai/agents-core';

type ChatTool = Extract<Tool, { type: 'function' }>;

export interface ChatOptions {
  model: Model;
  instructions?: string;
  session?: Session;
  tools?: ReadonlyArray<{ access: 'read' | 'confirm' | 'auto'; tool: ChatTool }>;
}

export interface ApprovalRequest {
  id: string;
  tool: string;
  /** Exact arguments proposed by the model, before the host authorizes the call. */
  arguments: string;
}

export type ChatResult =
  | { status: 'answered'; text: string }
  | { status: 'approval_required'; requests: ApprovalRequest[] };

export interface ChatSession {
  send(text: string, signal?: AbortSignal): Promise<ChatResult>;
  decide(id: string, decision: 'approve' | 'reject', signal?: AbortSignal): Promise<ChatResult>;
}

export function createChat(options: ChatOptions): ChatSession {
  if (typeof options.model?.getResponse !== 'function') {
    throw new Error('사용할 모델을 지정해 주세요.');
  }
  const names = new Set<string>();
  const tools = (options.tools ?? []).map(({ access, tool }) => {
    if (tool.type !== 'function' || !['read', 'confirm', 'auto'].includes(access)) {
      throw new Error('도구 종류와 실행 권한을 확인해 주세요.');
    }
    if (names.has(tool.name)) throw new Error('중복된 도구 이름: ' + tool.name);
    names.add(tool.name);
    return access === 'confirm' ? { ...tool, needsApproval: async () => true } : tool;
  });

  const agent = new Agent({
    name: '개인 비서',
    instructions: options.instructions ?? '한국어로 간결하게 답하고, 도구 결과로 확인한 일만 완료했다고 말하세요.',
    model: options.model,
    modelSettings: { store: false },
    tools,
  });
  const runner = new Runner({ tracingDisabled: true });
  const session = options.session ?? new MemorySession();
  type State = RunState<unknown, typeof agent>;
  let paused: { state: State; items: Map<string, RunToolApprovalItem> } | undefined;
  let busy = false;

  function approvalList(items: Map<string, RunToolApprovalItem>): ChatResult {
    const requests = Array.from(items, ([id, item]) => ({
      id, tool: item.name!, arguments: item.arguments!,
    }));
    return { status: 'approval_required', requests };
  }

  async function run(input: string | State, signal?: AbortSignal): Promise<ChatResult> {
    busy = true;
    try {
      const result = await runner.run<typeof agent, unknown>(agent, input, { session, signal, maxTurns: 8 });
      if (result.interruptions.length) {
        const items = new Map<string, RunToolApprovalItem>();
        for (const item of result.interruptions) {
          if (!item.name || typeof item.arguments !== 'string') {
            throw new Error('승인할 도구의 이름과 인자를 확인할 수 없습니다.');
          }
          items.set(randomUUID(), item);
        }
        paused = { state: result.state, items };
        return approvalList(items);
      }
      if (typeof result.finalOutput !== 'string') throw new Error('모델이 답변을 완료하지 못했습니다.');
      return { status: 'answered', text: result.finalOutput };
    } finally {
      busy = false;
    }
  }

  return {
    async send(text, signal) {
      if (busy) throw new Error('이 대화에서 이전 요청을 처리 중입니다.');
      if (paused) throw new Error('먼저 대기 중인 승인 요청을 처리해 주세요.');
      if (typeof text !== 'string' || !text.trim()) throw new Error('메시지를 입력해 주세요.');
      signal?.throwIfAborted();
      return run(text, signal);
    },
    async decide(id, decision, signal) {
      if (busy) throw new Error('이 대화에서 이전 요청을 처리 중입니다.');
      const item = paused?.items.get(id);
      if (!paused || !item) throw new Error('현재 대화에 해당 승인 요청이 없습니다.');
      signal?.throwIfAborted();
      if (decision === 'approve') paused.state.approve(item);
      else if (decision === 'reject') paused.state.reject(item);
      else throw new Error('승인 또는 거절을 선택해 주세요.');
      paused.items.delete(id);
      if (paused.items.size) return approvalList(paused.items);
      const state = paused.state;
      paused = undefined;
      return run(state, signal);
    },
  };
}
