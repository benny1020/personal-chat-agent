import { pairingKey, dataDirectory } from "./pairing.mjs";
import { mkdirSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { createChatHost } from "@personal-assistant/chat-agent/host";
import { googleAccess } from "./google-account.mjs";
import { googleTools, googleProactiveSignals } from "./google-tools.mjs";
import { appleNotifier } from "./notifications.mjs";
import { squareTools } from "./square-tools.mjs";
import { hasChatGPTAccount } from "./chatgpt-account.mjs";
import { personalPlanModel } from "./chatgpt-model.mjs";
import { selectHostModel } from "./api-model.mjs";

const directory = dataDirectory();
mkdirSync(directory, { recursive: true, mode: 0o700 });
const path = join(directory, "notes.sqlite");
const token = pairingKey(directory);
const { model, modelSource } = selectHostModel(
  process.env,
  hasChatGPTAccount,
  personalPlanModel,
);
const sites = JSON.parse(process.env.JJOKJI_BROWSER_SITES || "[]");
const google = process.env.JJOKJI_GOOGLE_CLIENT_ID ? googleAccess() : null;
const server = createChatHost({
  model,
  token,
  database: path,
  memoryDir: join(directory, "memory-home"),
  skillsDir: join(directory, "skills-home"),
  modelSource,
  peers: JSON.parse(process.env.JJOKJI_PEERS || "[]"),
  notify: appleNotifier({
    team: process.env.JJOKJI_APNS_TEAM,
    keyId: process.env.JJOKJI_APNS_KEY_ID,
    keyFile: process.env.JJOKJI_APNS_KEY_FILE,
    topic: process.env.JJOKJI_APNS_TOPIC,
    production: process.env.JJOKJI_APNS_ENV === "production",
  }),
  tools: [
    ...(google ? googleTools(google) : []),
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
  proactiveSignals: google ? googleProactiveSignals(google) : undefined,
});
chmodSync(path, 0o600);
if (!model)
  console.log(
    "로컬 관리 모드 · 기억·도구·샌드박스 사용 가능. GPT 대화는 ChatGPT 구독이나 API 연결이 필요합니다.",
  );
server.listen(Number(process.env.PORT || 4317), "127.0.0.1", () => {
  console.log(
    "루프리 작업 샌드박스 실행 중 · http://127.0.0.1:" + server.address().port,
  );
  if (!process.env.CHAT_APP_TOKEN && process.stdout.isTTY)
    console.log("아이폰 연결 키 · " + token);
});

function shutdown() {
  server.close();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
