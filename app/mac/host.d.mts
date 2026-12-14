import type { Server } from "node:http";
import type { AgentPlugin, ChatOptions, Model } from "@personal-assistant/chat-agent/core";
import type { z } from "zod";

interface ToolDefinition<Schema extends z.ZodObject> {
  name: string;
  title: string;
  scope: string;
  description: string;
  initial?: "off" | "ask" | "auto";
  parameters: Schema;
  mustConfirm?: boolean;
  schedulable?: boolean;
  summary?(input: z.output<Schema>): string;
  run(input: z.output<Schema>): unknown;
}
export function defineHostTool<Schema extends z.ZodObject>(
  definition: ToolDefinition<Schema>,
): ToolDefinition<Schema>;
export function createChatHost(options: {
  token: string;
  model?: Model;
  modelSource?: string;
  database?: string;
  peers?: { id: string; name: string; url: string; key: string }[];
  notify?(
    device: string | undefined,
    title: string,
    message: string,
  ): Promise<void>;
  browser?: {
    sites?: {
      url: string;
      resources?: string[];
      navigation?: string[];
      checkout?: {
        path: string;
        merchant: string;
        currency: string;
        locale: string;
        limit: number;
        total: string;
        items: string;
        reference: string;
        submit: string;
      };
    }[];
    headless?: boolean;
  };
  agent?: Pick<ChatOptions, "name" | "instructions">;
  memoryDir?: string;
  skillsDir?: string;
  plugins?: readonly AgentPlugin[];
  tools?: readonly ToolDefinition<z.ZodObject>[];
}): Server & { resourcesClosed: Promise<void> };
