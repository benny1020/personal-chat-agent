import { isZodObject } from '@openai/agents-core/utils';
import { z } from 'zod';

export interface AgentTool<Schema extends z.ZodObject = z.ZodObject> {
  readonly name: string;
  readonly description: string;
  readonly parameters: Schema;
  readonly initial?: 'off' | 'ask' | 'auto';
  readonly mustConfirm?: boolean;
  /** Let a scheduling host queue this tool after explicit approval. */
  readonly schedulable?: boolean;
  readonly title?: string;
  readonly scope?: string;
  summary?(input: z.output<Schema>): string;
  run(input: z.output<Schema>): unknown;
}

export interface AgentPlugin {
  readonly id: string;
  readonly tools: readonly AgentTool[];
}

const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const label = z.string().trim().min(1);
const callback = z.custom(value => typeof value === 'function');
const schema = z.object({
  // The SDK normalizes punctuation; keep policy and approval IDs identical.
  name: z.string().regex(/^[a-zA-Z0-9_]{1,64}$/),
  description: label,
  parameters: z.custom<z.ZodObject>(isZodObject),
  initial: z.enum(['off', 'ask', 'auto']).optional(),
  mustConfirm: z.boolean().optional(),
  schedulable: z.boolean().optional(),
  title: label.optional(),
  scope: label.optional(),
  summary: callback.optional(),
  run: callback,
});

/** Infer the input from the schema and capture a tool definition for reuse. */
export function defineAgentTool<S extends z.ZodObject>(definition: AgentTool<S>): Readonly<AgentTool<S>> {
  schema.parse(definition);
  return Object.freeze({ ...definition });
}

export function defineAgentPlugin(plugin: AgentPlugin): AgentPlugin {
  const id = identifier.parse(plugin.id);
  const names = new Set<string>();
  const tools = plugin.tools.map(definition => {
    const item = defineAgentTool(definition);
    if (names.has(item.name)) throw new Error('중복된 도구 이름: ' + item.name);
    names.add(item.name);
    return item;
  });
  return Object.freeze({ id, tools: Object.freeze(tools) });
}

/** Resolve one application's plugin list; no process-wide registration. */
export function collectAgentTools(plugins: readonly AgentPlugin[], reserved: Iterable<string> = []): readonly AgentTool[] {
  const pluginsSeen = new Set<string>();
  const names = new Set(reserved);
  return plugins.flatMap(definition => {
    const plugin = defineAgentPlugin(definition);
    if (pluginsSeen.has(plugin.id)) throw new Error('중복된 플러그인 ID: ' + plugin.id);
    pluginsSeen.add(plugin.id);
    for (const item of plugin.tools) {
      if (names.has(item.name)) throw new Error('중복된 도구 이름: ' + item.name);
      names.add(item.name);
    }
    return plugin.tools;
  });
}
