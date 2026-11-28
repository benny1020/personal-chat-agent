# 개인 비서 채팅 에이전트

맥에서 실행하는 TypeScript 라이브러리다. 아이폰 앱, CLI, 백그라운드 작업이 같은 코드로 대화를 시작하고 도구를 호출할 수 있다. OpenAI Agents SDK가 여러 차례의 모델 호출, 도구 결과 전달, 승인 후 이어서 실행하는 과정을 처리한다.

## 맥에서 실행하기

Node.js 24 이상에서 `npm ci`로 설치하고 `npm test`로 검증한다. 테스트는 모의 모델과 로컬 HTTP 응답을 사용한다. 인터넷으로 모델을 호출하지 않는다.

실제 API 대화는 `OPENAI_API_KEY`와 계정에서 사용할 `OPENAI_MODEL`을 맥 환경에 설정한 뒤 `npm run chat:api`로 시작한다. 이 명령에는 API 사용료가 적용된다. 예제는 대화 기록을 메모리에 보관한다. 종료는 `/끝`이다.

ChatGPT 구독을 연결하려면 앱의 공식 연동 자격을 확인한 뒤 해당 인증을 쓰는 모델을 전달한다. 현재 제공하는 터미널 예제는 API 키 방식이다. [OpenAI 구독 연동 조건](https://developers.openai.com/siwc/quickstart)

## 첫 번째 도구 연결

다음은 실제 외부 서비스 대신 로컬 배열로 승인 흐름을 확인하는 예다. `model`은 호출하는 코드에서 선택한 SDK 모델 객체다.

```ts
import { createChat, tool, type Model } from '@personal-assistant/chat-agent';
import { z } from 'zod';

export function openNotebook(model: Model) {
  const notes: string[] = [];
  const saveNote = tool({
    name: 'save_note',
    description: '현재 대화의 노트에 한 줄을 추가한다.',
    parameters: z.object({ text: z.string() }),
    execute({ text }) {
      notes.push(text);
      return '저장했습니다.';
    },
  });

  return createChat({ model, tools: [{ access: 'confirm', tool: saveNote }] });
}
```

`await chat.send(text)`는 답변 또는 승인 요청 목록을 반환한다. 승인 화면에는 요청의 도구 이름과 인자를 표시한다. 사용자가 선택하면 같은 대화에 `await chat.decide(id, 'approve')` 또는 `await chat.decide(id, 'reject')`를 전달한다. 한 번에 여러 요청이 있으면 각 요청에 대한 선택이 끝난 뒤 실행을 재개한다. 승인 ID는 해당 대화 한 번에만 유효하다.

## 확장할 곳

| 연결할 기능 | 사용하는 인터페이스 |
| --- | --- |
| 다른 모델이나 허가된 구독 인증 | `model`로 SDK의 `Model` 구현을 전달한다. |
| 일정·빈자리 조회 | 신뢰하는 애플리케이션 코드가 조회 도구를 `access: 'read'`로 등록한다. |
| 예약·외부 전송 | `access: 'confirm'`으로 등록한다. 실행기는 모델이 제안한 정확한 인자를 승인받은 뒤 호출된다. |
| 맥 재시작 후 대화 기록 복구 | SDK의 `Session` 저장소를 `session`에 주입한다. 기본은 `MemorySession`이다. |
| 아이폰과 백그라운드 작업 | 맥 서비스에서 대화 ID마다 한 핸들을 유지하고, 두 클라이언트가 그 핸들에 요청을 전달한다. 처리 중 입력은 오류를 반환하므로 클라이언트에서 대기시킨다. |

개발자가 각 도구의 실제 효과를 확인하고 등록 권한을 정한다. 이 버전의 승인 대기는 프로세스 메모리에 있으므로 재시작 후에는 복원되지 않는다. 실예약·결제를 연결하는 단계에서는 거래 조건·승인 원장·멱등 키를 지속 저장하고, 응답이 끊긴 거래의 공급자 상태를 조회할 수 있어야 한다. 자동 위임의 금액·가맹점·만료 조건은 그 실행 단계에서 검사한다.

[OpenAI Agents SDK 세션](https://openai.github.io/openai-agents-js/guides/sessions/) · [승인과 재개](https://openai.github.io/openai-agents-js/guides/human-in-the-loop/)
