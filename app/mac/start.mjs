import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import OpenAI from 'openai';
import { OpenAIResponsesModel } from '@personal-assistant/chat-agent';
import { createService } from './service.mjs';

const { OPENAI_API_KEY: apiKey, OPENAI_MODEL: modelName } = process.env;
if (!apiKey || !modelName) throw new Error('OPENAI_API_KEY와 OPENAI_MODEL을 맥에서 설정해 주세요. 이 모드는 API 사용료가 적용됩니다.');
const directory = join(homedir(), 'Library', 'Application Support', 'Jjokji');
mkdirSync(directory, { recursive: true, mode: 0o700 });
const path = join(directory, 'notes.sqlite');
const db = new DatabaseSync(path);
chmodSync(path, 0o600);
db.exec('CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, text TEXT NOT NULL)');
const notes = {
  list: () => db.prepare('SELECT id,text FROM notes ORDER BY rowid DESC').all(),
  save(text) {
    const id = randomUUID();
    db.prepare('INSERT INTO notes (id,text) VALUES (?,?)').run(id, text);
    return { id, text };
  },
};
const token = process.env.CHAT_APP_TOKEN || randomBytes(32).toString('hex');
const server = createService({ model: new OpenAIResponsesModel(new OpenAI({ apiKey }), modelName), token, notes });
server.listen(Number(process.env.PORT || 4317), '127.0.0.1', () => {
  console.log('쪽지 맥 서버 실행 중 · http://127.0.0.1:' + server.address().port);
  if (!process.env.CHAT_APP_TOKEN) console.log('이 실행의 아이폰 연결 키 · ' + token);
});
