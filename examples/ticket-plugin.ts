import { defineAgentPlugin, defineAgentTool } from '@personal-assistant/chat-core';
import { z } from 'zod';

export function ticketPlugin(createTicket: (title: string) => Promise<string>) {
  return defineAgentPlugin({
    id: 'support',
    tools: [
      defineAgentTool({
        name: 'create_ticket',
        title: '문의 등록',
        scope: '이 앱의 문의함',
        description: '제목으로 문의 한 건을 등록하고 접수번호를 반환한다.',
        parameters: z.object({ title: z.string().trim().min(1) }),
        mustConfirm: true,
        summary: ({ title }) => title,
        run: ({ title }) => createTicket(title),
      }),
    ],
  });
}
