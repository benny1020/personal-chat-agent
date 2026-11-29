import type { Model } from '@openai/agents-core';
import { OpenAIChatCompletionsModel, OpenAIResponsesModel } from '@openai/agents-openai';
import OpenAI from 'openai';

export type APIFormat = 'responses' | 'chat-completions';

export interface APIModelOptions {
  model: string;
  apiKey: string;
  /** Authorization uses Bearer; a custom header (e.g. api-key) carries the raw key. */
  apiKeyHeader?: string;
  /** API directory, including any version or gateway prefix. */
  baseURL?: string | URL;
  /** Exact model request URL for a gateway with its own route. */
  endpoint?: string | URL;
  format?: APIFormat;
}

const officialBase = 'https://api.openai.com/v1';

export function createAPIModel(options: APIModelOptions): Model {
  const apiKey = options.apiKey?.trim();
  const model = options.model?.trim();
  if (!apiKey || /[\r\n]/.test(apiKey) || !model)
    throw Error('API 키와 모델명을 확인해 주세요.');
  const keyHeader = (options.apiKeyHeader ?? 'authorization').trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(keyHeader))
    throw Error('API 키를 보낼 HTTP 헤더 이름을 확인해 주세요.');
  if (options.baseURL !== undefined && options.endpoint !== undefined)
    throw Error('API 기본 주소와 전체 엔드포인트 중 하나를 지정해 주세요.');

  let url: URL;
  try {
    url = new URL(options.endpoint ?? options.baseURL ?? officialBase);
  } catch {
    throw Error('API 주소는 http 또는 https로 시작하는 전체 주소여야 합니다.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash)
    throw Error('API 주소의 프로토콜과 인증 정보·프래그먼트 포함 여부를 확인해 주세요.');
  const path = url.pathname.replace(/\/+$/, '');
  const inferred = path.endsWith('/chat/completions') ? 'chat-completions'
    : path.endsWith('/responses') ? 'responses' : undefined;
  const format = options.format ?? inferred ?? 'responses';
  if (!['responses', 'chat-completions'].includes(format) || (inferred && inferred !== format))
    throw Error('API 주소와 요청 형식(responses 또는 chat-completions)을 확인해 주세요.');
  const base = new URL(url);
  if (inferred) {
    const suffix = inferred === 'responses' ? '/responses' : '/chat/completions';
    base.pathname = path.slice(0, -suffix.length) || '/';
  }
  const exact = options.endpoint !== undefined;
  if (exact) base.search = '';
  const external = url.origin !== new URL(officialBase).origin;
  const client = new OpenAI({
    apiKey,
    baseURL: base.href,
    ...(external && { organization: null, project: null, adminAPIKey: null }),
    fetch: async (request, init) => {
      const original = new Headers(init?.headers);
      // Only this provider's key and ordinary HTTP headers belong at another origin.
      const headers = external ? new Headers() : original;
      if (external) {
        for (const name of ['accept', 'content-type', 'user-agent']) {
          const value = original.get(name);
          if (value) headers.set(name, value);
        }
      }
      headers.delete('authorization');
      headers.set(keyHeader, keyHeader === 'authorization' ? 'Bearer ' + apiKey : apiKey);
      return fetch(exact ? url : request, { ...init, headers, redirect: 'error' });
    },
  });
  return format === 'chat-completions'
    ? new OpenAIChatCompletionsModel(client, model)
    : new OpenAIResponsesModel(client, model);
}
