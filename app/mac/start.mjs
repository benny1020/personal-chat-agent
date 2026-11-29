import { randomBytes } from "node:crypto";
import { mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createChatHost } from "@personal-assistant/chat-agent/host";
import { googleAccess } from "./google-account.mjs";
import { googleTools } from "./google-tools.mjs";
import { appleNotifier } from "./notifications.mjs";
import { squareTools } from "./square-tools.mjs";
import { hasChatGPTAccount } from "./chatgpt-account.mjs";
import { personalPlanModel } from "./chatgpt-model.mjs";
import OpenAI from "openai";
import { OpenAIResponsesModel } from "@personal-assistant/chat-agent";

const { OPENAI_API_KEY: apiKey, OPENAI_MODEL: modelName } = process.env;
const directory =
  process.env.JJOKJI_DATA_DIR ||
  join(homedir(), "Library", "Application Support", "Jjokji");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const path = join(directory, "notes.sqlite");
const token = process.env.CHAT_APP_TOKEN || randomBytes(32).toString("hex");
const usePlan =
  process.env.JJOKJI_MODEL_AUTH === "chatgpt" ||
  (!process.env.JJOKJI_MODEL_AUTH && hasChatGPTAccount());
const model = usePlan
  ? personalPlanModel(modelName || "gpt-6.2-sol")
  : apiKey && modelName
    ? new OpenAIResponsesModel(new OpenAI({ apiKey }), modelName)
    : undefined;
const sites = JSON.parse(process.env.JJOKJI_BROWSER_SITES || "[]");
const server = createChatHost({
  model,
  token,
  database: path,
  modelSource: model ? (usePlan ? "ChatGPT 구독" : "OpenAI API") : "연결 전",
  peers: JSON.parse(process.env.JJOKJI_PEERS || "[]"),
  notify: appleNotifier({
    team: process.env.JJOKJI_APNS_TEAM,
    keyId: process.env.JJOKJI_APNS_KEY_ID,
    keyFile: process.env.JJOKJI_APNS_KEY_FILE,
    topic: process.env.JJOKJI_APNS_TOPIC,
    production: process.env.JJOKJI_APNS_ENV === "production",
  }),
  tools: [
    ...(process.env.JJOKJI_GOOGLE_CLIENT_ID ? googleTools(googleAccess()) : []),
    ...(process.env.JJOKJI_SQUARE_TOKEN
      ? squareTools({
          token: process.env.JJOKJI_SQUARE_TOKEN,
          location: process.env.JJOKJI_SQUARE_LOCATION,
          customer: process.env.JJOKJI_SQUARE_CUSTOMER,
          merchant: process.env.JJOKJI_SQUARE_MERCHANT,
          currency: process.env.JJOKJI_SQUARE_CURRENCY,
          limit: Number(process.env.JJOKJI_SQUARE_LIMIT),
          source: process.env.JJOKJI_SQUARE_SOURCE,
          products: JSON.parse(process.env.JJOKJI_SQUARE_PRODUCTS || "[]"),
          services: JSON.parse(process.env.JJOKJI_SQUARE_SERVICES || "[]"),
          production: process.env.JJOKJI_SQUARE_ENV === "production",
          signingKey: token,
        })
      : []),
  ],
  browser: { sites },
});
chmodSync(path, 0o600);
if (!model)
  console.log(
    "로컬 관리 모드 · 기억·도구·샌드박스 사용 가능. GPT 대화는 API 설정이 필요합니다.",
  );
server.listen(Number(process.env.PORT || 4317), "127.0.0.1", () => {
  console.log(
    "쪽지 작업 샌드박스 실행 중 · http://127.0.0.1:" + server.address().port,
  );
  if (!process.env.CHAT_APP_TOKEN)
    console.log("이 실행의 아이폰 연결 키 · " + token);
});

function shutdown() {
  server.close();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
