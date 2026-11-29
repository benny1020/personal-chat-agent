import { collectAgentTools, type AgentPlugin } from './plugins.js';
export { collectAgentTools, defineAgentPlugin, defineAgentTool } from './plugins.js';
export type { AgentPlugin, AgentTool } from './plugins.js';
export type ChatEvent = { type: 'text'; delta: string } | { type: 'reset' };
import {
  Agent, MemorySession, Runner, tool as sdkTool,
  type Model, type RunState, type RunToolApprovalItem, type Session, type Tool,
} from '@openai/agents-core';

export { tool, MemorySession } from '@openai/agents-core';
export type { Model, Session } from '@openai/agents-core';

type ChatTool = Extract<Tool, { type: 'function' }>;

export interface ChatOptions {
  model: Model;
  name?: string;
  maxTurns?: number;
  instructions?: string;
  session?: Session;
  plugins?: readonly AgentPlugin[];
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
  send(text: string, signal?: AbortSignal, onEvent?: (event: ChatEvent) => void, onResponseStarted?: () => void): Promise<ChatResult>;
  decide(id: string, decision: 'approve' | 'reject', signal?: AbortSignal, onEvent?: (event: ChatEvent) => void): Promise<ChatResult>;
}

export function createChat(options: ChatOptions): ChatSession {
  if (typeof options.model?.getResponse !== 'function') {
    throw new Error('사용할 모델을 지정해 주세요.');
  }
  const maxTurns = options.maxTurns ?? 8;
  if (!Number.isInteger(maxTurns) || maxTurns < 1) throw new Error("실행 횟수를 확인해 주세요.");
  const names = new Set<string>();
  const tools = (options.tools ?? []).map(({ access, tool }) => {
    if (tool.type !== 'function' || !['read', 'confirm', 'auto'].includes(access)) {
      throw new Error('도구 종류와 실행 권한을 확인해 주세요.');
    }
    if (names.has(tool.name)) throw new Error('중복된 도구 이름: ' + tool.name);
    names.add(tool.name);
    return access === 'confirm' ? { ...tool, needsApproval: async () => true } : tool;
  });

  for (const item of collectAgentTools(options.plugins ?? [], names)) {
    if (item.initial === 'off') continue;
    tools.push(sdkTool({
      name: item.name,
      description: item.description,
      parameters: item.parameters,
      needsApproval: item.mustConfirm === true || item.initial !== 'auto',
      execute: (args) => item.run(args),
    }));
  }

  const agent = new Agent({
    name: options.name ?? 'Assistant',
    instructions: options.instructions,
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

  async function streamed(input: string | State, settings: { session: Session; signal?: AbortSignal; maxTurns:number }, emit: (event: ChatEvent) => void, started: () => void) {
    const stream = await runner.run<typeof agent, unknown>(agent, input, { ...settings, stream: true });
    let hasText = false;
    let itemId: string | undefined;
    let observer: typeof emit | undefined = emit;
    function notify(event: ChatEvent) {
      // Rendering is optional. A broken observer must not abandon an approval.
      try { observer?.(event); } catch { observer = undefined; }
    }
    async function readEvents() {
      for await (const event of stream) {
        if (event.type !== 'raw_model_stream_event') continue;
        const data = event.data;
        if (data.type === 'response_started' || data.type === 'output_text_delta' || data.type === 'response_done') started();
        if (data.type === 'response_started') {
          if (hasText) notify({ type: 'reset' });
          hasText = false;
          itemId = undefined;
        } else if (data.type === 'output_text_delta' && data.delta) {
          if (hasText && data.itemId && itemId && itemId !== data.itemId) {
            notify({ type: 'reset' });
          }
          itemId = data.itemId ?? itemId;
          hasText = true;
          notify({ type: 'text', delta: data.delta });
        }
      }
    }
    await Promise.all([readEvents(), stream.completed]);
    if (stream.error) throw stream.error;
    return stream;
  }

  async function run(input: string | State, signal?: AbortSignal, onEvent?: (event: ChatEvent) => void, onResponseStarted?: () => void): Promise<ChatResult> {
    busy = true;
    try {
      function started() {
        const callback = onResponseStarted;
        onResponseStarted = undefined;
        try { callback?.(); } catch { /* A UI observer cannot cancel an agent turn. */ }
      }
      const settings = { session, signal, maxTurns };
      const result = onEvent && typeof options.model.getStreamedResponse === 'function'
        ? await streamed(input, settings, onEvent, started)
        : await runner.run<typeof agent, unknown>(agent, input, settings);
      started();
      if (result.interruptions.length) {
        const items = new Map<string, RunToolApprovalItem>();
        for (const item of result.interruptions) {
          if (!item.name || typeof item.arguments !== 'string') {
            throw new Error('승인할 도구의 이름과 인자를 확인할 수 없습니다.');
          }
          items.set(crypto.randomUUID(), item);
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
    async send(text, signal, onEvent, onResponseStarted) {
      if (busy) throw new Error('이 대화에서 이전 요청을 처리 중입니다.');
      if (paused) throw new Error('먼저 대기 중인 승인 요청을 처리해 주세요.');
      if (typeof text !== 'string' || !text.trim()) throw new Error('메시지를 입력해 주세요.');
      signal?.throwIfAborted();
      return run(text, signal, onEvent, onResponseStarted);
    },
    async decide(id, decision, signal, onEvent) {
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
      return run(state, signal, onEvent);
    },
  };
}
