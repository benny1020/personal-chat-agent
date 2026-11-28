import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import OpenAI from 'openai';
import { createChat, OpenAIResponsesModel } from '@personal-assistant/chat-agent';

const { OPENAI_API_KEY: apiKey, OPENAI_MODEL: modelName } = process.env;
if (!apiKey || !modelName) {
  console.error('API로 대화하려면 OPENAI_API_KEY와 OPENAI_MODEL을 지정해 주세요. API 사용료가 적용됩니다.');
  process.exitCode = 1;
} else {
  const chat = createChat({ model: new OpenAIResponsesModel(new OpenAI({ apiKey }), modelName) });
  const input = createInterface({ input: stdin, output: stdout });
  console.log('대화를 끝내려면 /끝 을 입력하세요.');
  try {
    for await (const line of input) {
      if (line.trim() === '/끝') break;
      if (!line.trim()) continue;
      let printed = false;
      const result = await chat.send(line, undefined, event => {
        if (event.type === 'text') { stdout.write(event.delta); printed = true; }
        else if (printed) { stdout.write('\n'); printed = false; }
      });
      if (result.status === 'answered') console.log(printed ? '' : result.text);
    }
  } finally {
    input.close();
  }
}
