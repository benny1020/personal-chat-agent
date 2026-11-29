import { z } from "zod";
import { catalog, openStore } from "./store.mjs";
import { createService } from "./service.mjs";

const descriptor = z.object({
  name: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  title: z.string().trim().min(1),
  scope: z.string().trim().min(1),
  description: z.string().trim().min(1),
  initial: z.enum(["off", "ask", "auto"]).default("ask"),
  mustConfirm: z.boolean().optional(),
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
  parameters: z.instanceof(z.ZodObject),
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
  browser,
  notify,
  peers,
  modelSource,
}) {
  const extensions = tools.map(defineHostTool);
  const names = new Set(catalog.map((item) => item.id));
  for (const item of extensions) {
    if (names.has(item.name)) throw Error("중복된 도구 이름: " + item.name);
    names.add(item.name);
  }
  const store = openStore(
    database,
    extensions.map(({ name: id, title, scope, initial, mustConfirm }) => ({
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
      browserOptions: browser,
      notify,
      peers,
      modelSource,
    });
    void server.resourcesClosed.then(() => store.close());
    return server;
  } catch (error) {
    store.close();
    throw error;
  }
}
