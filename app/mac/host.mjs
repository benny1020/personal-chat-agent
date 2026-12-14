import { z } from "zod";
import { isZodObject } from "@openai/agents-core/utils";
import { collectAgentTools } from "@personal-assistant/chat-agent/core";
import { catalog, openStore } from "./store.mjs";
import { createService } from "./service.mjs";

const descriptor = z.object({
  name: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  title: z.string().trim().min(1),
  scope: z.string().trim().min(1),
  description: z.string().trim().min(1),
  initial: z.enum(["off", "ask", "auto"]).default("ask"),
  mustConfirm: z.boolean().optional(),
  schedulable: z.boolean().optional(),
  spending: z
    .object({
      merchant: z.string(),
      location: z.string(),
      currency: z.string(),
      limit: z.number().int().positive(),
    })
    .optional(),
  quoteTerms: z.custom((value) => typeof value === "function").optional(),
  summary: z.custom((value) => typeof value === "function").optional(),
  parameters: z.custom(isZodObject),
  run: z.custom((value) => typeof value === "function"),
});

// Capture the relationship between a tool's schema and its callback at registration.
export function defineHostTool(definition) {
  return Object.freeze(descriptor.parse(definition));
}

export function createChatHost({
  token,
  model,
  database = ":memory:",
  tools = [],
  plugins = [],
  agent,
  browser,
  notify,
  peers,
  modelSource,
  proactiveSignals,
  memoryDir,
  skillsDir,
}) {
  const extensions = tools.map(defineHostTool);
  const names = new Set(catalog.map((item) => item.id));
  for (const item of extensions) {
    if (names.has(item.name)) throw Error("중복된 도구 이름: " + item.name);
    names.add(item.name);
  }
  const pluginTools = collectAgentTools(plugins, names).map((item) =>
    defineHostTool({
      name: item.name,
      title: item.title ?? item.name,
      scope: item.scope ?? item.description,
      description: item.description,
      parameters: item.parameters,
      initial: item.mustConfirm && item.initial === "auto" ? "ask" : item.initial,
      mustConfirm: item.mustConfirm,
      schedulable: item.schedulable,
      summary: item.summary,
      run: (args) => item.run(args),
    }),
  );
  const store = openStore(
    database,
    [...extensions, ...pluginTools].map(({ name: id, title, scope, initial, mustConfirm }) => ({
      id,
      title,
      scope,
      initial,
      mustConfirm,
    })),
  );
  try {
    const server = createService({
      model,
      token,
      store,
      extensions,
      pluginTools,
      browserOptions: browser,
      notify,
      peers,
      modelSource,
      agent,
      proactiveSignals,
      memoryDir,
      skillsDir,
    });
    void server.resourcesClosed.then(() => store.close());
    return server;
  } catch (error) {
    store.close();
    throw error;
  }
}
