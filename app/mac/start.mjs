import { randomBytes } from "node:crypto";
import { mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { openStore } from "./store.mjs";
import OpenAI from "openai";
import { OpenAIResponsesModel } from "@personal-assistant/chat-agent";
import { createService } from "./service.mjs";

const { OPENAI_API_KEY: apiKey, OPENAI_MODEL: modelName } = process.env;
const directory = join(homedir(), "Library", "Application Support", "Jjokji");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const path = join(directory, "notes.sqlite");
const store = openStore(path);
chmodSync(path, 0o600);
const token = process.env.CHAT_APP_TOKEN || randomBytes(32).toString("hex");
const model =
  apiKey && modelName
    ? new OpenAIResponsesModel(new OpenAI({ apiKey }), modelName)
    : undefined;
const server = createService({ model, token, store });
server.once("close", () => store.close());
if (!model)
  console.log(
    "로컬 관리 모드 · 기억·도구·샌드박스 사용 가능. GPT 대화는 API 설정이 필요합니다.",
  );
server.listen(Number(process.env.PORT || 4317), "127.0.0.1", () => {
  console.log(
    "쪽지 맥 서버 실행 중 · http://127.0.0.1:" + server.address().port,
  );
  if (!process.env.CHAT_APP_TOKEN)
    console.log("이 실행의 아이폰 연결 키 · " + token);
});
