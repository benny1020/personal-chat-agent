import { Usage } from "@openai/agents-core";
import OpenAI from "openai";
import { OpenAIResponsesModel } from "@personal-assistant/chat-agent";
import { chatGPTAccess } from "./chatgpt-account.mjs";

// Personal-plan usage accepts stateless streamed requests and client-defined additional_tools.
export function personalPlanModel(
  name,
  getAccess = chatGPTAccess(),
  transport = fetch,
) {
  const client = new OpenAI({
    apiKey: getAccess,
    baseURL: "https://api.openai.com/v1",
    maxRetries: 0,
    fetch: async (url, init) => {
      if (String(url) !== "https://api.openai.com/v1/responses")
        throw Error("지원하지 않는 ChatGPT 요청입니다.");
      const original = JSON.parse(init.body);
      const input = Array.isArray(original.input)
        ? original.input
        : [{ role: "user", content: original.input }];
      const body = { model: original.model, store: false, stream: true, input };
      if (original.instructions) body.instructions = original.instructions;
      if (original.tools?.length)
        input.unshift({
          type: "additional_tools",
          role: "developer",
          tools: original.tools,
        });
      return transport(url, {
        ...init,
        body: JSON.stringify(body),
        redirect: "error",
      });
    },
  });
  const model = new OpenAIResponsesModel(client, name);
  return {
    getStreamedResponse: (request) => model.getStreamedResponse(request),
    async getResponse(request) {
      for await (const frame of model.getStreamedResponse(request)) {
        if (frame.type === "response_done")
          return {
            output: frame.response.output,
            usage: new Usage(frame.response.usage),
          };
      }
      throw Error("ChatGPT 응답이 중단됐어요.");
    },
  };
}
