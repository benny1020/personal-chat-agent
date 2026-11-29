import { createChat as createCoreChat, type ChatOptions } from '../packages/chat-core/dist/index.js';

export * from '../packages/chat-core/dist/index.js';
export { createAPIModel, type APIModelOptions, type APIFormat } from '../packages/chat-core/dist/openai.js';
export { OpenAIResponsesModel } from '@openai/agents-openai';

// Keep the original personal assistant defaults for existing integrations.
export function createChat(options: ChatOptions) {
  return createCoreChat({
    ...options,
    name: options.name ?? '개인 비서',
    instructions: options.instructions ?? '한국어로 간결하게 답하고, 도구 결과로 확인한 일만 완료했다고 말하세요.',
  });
}
