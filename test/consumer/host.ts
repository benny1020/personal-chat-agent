import { createChatHost, defineHostTool } from '@personal-assistant/chat-agent/host';
import { type Model } from '@personal-assistant/chat-core';
import { z } from 'zod';
import { ticketPlugin } from './ticket-plugin.js';

export function host(model: Model, token: string, createTicket: (title: string) => Promise<string>) {
  const lookup = defineHostTool({
    name: 'find_topic', title: '주제 검색', scope: '도움말',
    description: '번호에 해당하는 주제를 반환한다.',
    parameters: z.object({ number: z.number() }),
    run: ({ number }) => number.toFixed(0),
  });
  return createChatHost({
    token, model, plugins: [ticketPlugin(createTicket)], tools: [lookup],
    agent: { name: 'Helpdesk', instructions: 'You are the help desk assistant.' },
  });
}
