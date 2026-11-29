# @personal-assistant/chat-core

서버, 봇, CLI에 대화와 도구 실행을 붙이는 ESM 라이브러리다. Node.js 24 이상에서 사용한다. 앱이 모델과 도구를 전달하면 세션이 대화 문맥, 답변 스트리밍, 도구의 승인·거절을 관리한다.

## 설치

비공개 저장소의 **Library packages** 워크플로에서 `library-packages` 아티팩트를 내려받고 필요한 파일을 프로젝트에 설치한다. 저장소에 접근할 수 있는 계정이 필요하다.

~~~sh
npm install ./personal-assistant-chat-core-0.3.0.tgz zod@^4.6.7
~~~

저장소 체크아웃에서 직접 만들 때는 루트에서 `npm ci` 후 `npm run pack:libs -- --pack-destination /tmp`를 실행한다. 공개 npm 레지스트리에는 배포하지 않았다.

## 같은 도구를 여러 앱에 연결하기

문의 도구를 한 모듈에 두고 실제 문의함에 저장하는 함수를 앱마다 전달한다. `run`과 `summary`의 인자는 Zod 스키마에서 추론된다.

~~~ts
import { defineAgentPlugin, defineAgentTool } from '@personal-assistant/chat-core';
import { z } from 'zod';

export function ticketPlugin(createTicket: (title: string) => Promise<string>) {
  return defineAgentPlugin({
    id: 'support',
    tools: [defineAgentTool({
      name: 'create_ticket',
      title: '문의 등록',
      description: '문의 한 건을 등록하고 접수번호를 반환한다.',
      parameters: z.object({ title: z.string().trim().min(1) }),
      mustConfirm: true,
      summary: ({ title }) => title,
      run: ({ title }) => createTicket(title),
    })],
  });
}
~~~

CLI나 봇은 대화별로 세션을 하나 만들어 재사용한다. `model`에는 Agents SDK의 `Model`을 구현한 어댑터를 전달한다. 모델 호출 인증과 비용은 선택한 어댑터에서 관리한다.

~~~ts
import { createChat, type Model } from '@personal-assistant/chat-core';
import { ticketPlugin } from './ticket-plugin.js';

export function supportChat(model: Model, createTicket: (title: string) => Promise<string>) {
  return createChat({
    name: '고객지원',
    instructions: '접수한 문의에는 접수번호를 알려 주세요.',
    model,
    plugins: [ticketPlugin(createTicket)],
  });
}
~~~

`await chat.send(text)`는 답변 또는 승인 요청 배열을 반환한다. `approval_required`이면 화면에 `request.tool`과 `request.arguments`를 표시하고, 사용자의 선택을 `await chat.decide(request.id, 'approve' | 'reject')`에 전달한다. 여러 건이면 반환된 나머지 요청도 같은 세션에서 처리한다. 스트리밍 출력은 `chat.send(text, signal, onEvent)`와 `chat.decide(id, decision, signal, onEvent)`에서 받는다.

## 커스텀 API 연결

모델 제공자의 주소, API 키, 모델 ID를 서버에서 전달한다. 단독 엔진을 쓸 때는 어댑터 의존성을 추가한다.

~~~sh
npm install @openai/agents-openai@0.22.0 openai@7.65.0
~~~

~~~js
import { createChat } from '@personal-assistant/chat-core';
import { createAPIModel } from '@personal-assistant/chat-core/openai';

const model = createAPIModel({
  endpoint: 'https://gateway.example.com/v1/chat/completions',
  apiKey: process.env.MY_MODEL_KEY,
  model: 'my-model',
});
const chat = createChat({ model });
console.log((await chat.send('안녕!')).text);
~~~

- `endpoint`는 요청할 전체 URL이다. `/chat/completions`와 `/responses`는 주소로 요청 형식을 판별한다. 자체 경로에서는 `format: 'chat-completions'` 또는 `'responses'`로 지정한다.
- API 기본 주소만 있다면 `baseURL: 'http://127.0.0.1:8000/v1', format: 'chat-completions'`를 쓴다. 경로와 쿼리를 보존하고 API 경로를 한 번 붙인다. 형식을 생략한 기본 주소는 Responses API를 사용한다.
- 주소를 생략하면 OpenAI의 공식 Responses API를 호출한다. 기본 인증은 `Authorization: Bearer`다. 키 원문을 별도 헤더로 받는 게이트웨이는 `apiKeyHeader: 'api-key'` 또는 공급자가 지정한 이름을 추가한다. 도구를 사용하는 앱은 제공 모델의 함수 호출 지원이 필요하고, 실시간 출력을 받을 때는 공급자가 SSE 스트리밍을 지원해야 한다.
- 호스트 패키지에는 어댑터가 포함돼 있다. `@personal-assistant/chat-agent/openai`에서 같은 함수를 가져오며, 웹·아이폰은 기존처럼 호스트에 연결한다.

쪽지의 HTTP 호스트에는 같은 플러그인 인스턴스를 `createChatHost({ token, model, plugins: [plugin] })`으로 등록한다. 건별 승인, 도구 권한 변경과 실행 기록은 호스트가 처리한다. 웹·Electron 화면은 단독 패키지 `@personal-assistant/chat-client`로 그 호스트에 연결한다.

## 확장 규약

| 바꾸려는 부분 | 사용하는 API |
| --- | --- |
| 모델·문맥 | `createChat({ model, session, name, instructions, maxTurns })`. 기본 기록은 세션별 메모리에 보관한다. 장기 대화 기록은 앱에서 구현한 SDK `Session`을 전달한다. 승인 대기 상태는 실행 중인 프로세스에 있다. |
| 도구 입력·실행 | `defineAgentTool({ name, description, parameters, run })`. 모델용 이름에는 영문·숫자·밑줄을 쓰고, 화면 표기는 `title`, 승인 설명은 `summary`로 정한다. |
| 기본 권한 | `initial`의 기본값은 `ask`. `auto`는 실행 허용, `off`는 엔진의 모델 도구 목록에서 제외한다. `mustConfirm: true`는 자동 권한에서도 승인이 필요하다. 호스트에서는 저장된 도구별 설정도 적용된다. |
| 플러그인 조합 | 필요한 플러그인만 `plugins` 배열로 전달한다. 같은 세션에서 도구명 또는 플러그인 ID가 겹치면 시작 시 오류가 발생한다. SDK 함수 도구도 기존 `tools`에 함께 전달할 수 있다. |
| 나중에 실행 | HTTP 호스트에서 예약 가능한 도구만 `schedulable: true`로 등록한다. 예약 시각·인자를 한 번 승인하고, 실행 직전에 해당 도구의 권한과 입력을 다시 확인한다. |
| 자체 실행기 | `collectAgentTools(plugins, reservedNames)`로 이름 충돌을 검사한 도구 목록을 얻는다. 자체 실행기는 스키마 검증과 권한 처리를 담당한다. |

각 사용자의 모델·데이터 연결을 플러그인 팩토리에 주입하고, 대화별로 `createChat`을 호출한다. 같은 사용자라도 별도 대화로 시작하면 독립된 실행 핸들을 받는다. 동시 접속자의 인증과 저장소 선택은 이 라이브러리를 호출하는 앱에서 담당한다.
