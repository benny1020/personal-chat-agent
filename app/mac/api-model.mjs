import { createAPIModel } from '@personal-assistant/chat-agent/openai';

export function apiModel(env) {
  return createAPIModel({
    model: env.OPENAI_MODEL,
    apiKey: env.OPENAI_API_KEY,
    apiKeyHeader: env.OPENAI_API_KEY_HEADER,
    baseURL: env.OPENAI_BASE_URL,
    endpoint: env.OPENAI_API_ENDPOINT,
    format: env.OPENAI_API_FORMAT,
  });
}

export function selectHostModel(env, hasPlan, planModel) {
  const mode = env.JJOKJI_MODEL_AUTH;
  if (mode && mode !== 'api' && mode !== 'chatgpt')
    throw Error('JJOKJI_MODEL_AUTH는 api 또는 chatgpt를 선택해 주세요.');
  const custom = env.OPENAI_API_ENDPOINT !== undefined || env.OPENAI_BASE_URL !== undefined;
  const explicitAPI = custom || env.OPENAI_API_FORMAT !== undefined || env.OPENAI_API_KEY_HEADER !== undefined;
  if (mode === 'chatgpt' || (!mode && !explicitAPI && hasPlan()))
    return { model: planModel(env.OPENAI_MODEL || 'gpt-6.2-sol'), modelSource: 'ChatGPT 구독' };
  if (explicitAPI || (env.OPENAI_API_KEY && env.OPENAI_MODEL))
    return { model: apiModel(env), modelSource: custom ? '사용자 설정 API' : 'OpenAI API' };
  return {};
}
