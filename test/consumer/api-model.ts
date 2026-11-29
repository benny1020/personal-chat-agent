import { createChat } from '@personal-assistant/chat-core';
import { createAPIModel } from '@personal-assistant/chat-core/openai';

const model = createAPIModel({
  endpoint: 'https://example.invalid/v1/chat/completions',
  apiKey: 'fixture-only',
  model: 'my-model',
});

export const chat = createChat({ model });
