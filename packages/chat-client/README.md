# @personal-assistant/chat-client

루프리 맥 서비스의 대화·승인을 다른 화면에 연결하는 ESM 클라이언트다. 런타임 의존성은 0개다. Fetch, Web Streams, TextDecoderStream, Web Crypto를 제공하는 환경에서 사용한다. TypeScript 선언을 포함한다.

## 설치

루프리 저장소에서 패키지를 만든 뒤 사용할 프로젝트에 설치한다. 파일명은 npm pack의 마지막 출력에서 확인할 수 있다.

```sh
npm pack ./packages/chat-client --pack-destination /tmp
cd /path/to/your-app
npm install /tmp/personal-assistant-chat-client-0.4.1.tgz
```

엔진 패키지를 이미 사용하는 앱은 같은 함수를 `@personal-assistant/chat-agent/client`에서 가져올 수 있다. 단독 패키지는 모델 SDK까지 설치할 필요가 없다.

## 대화와 승인

아래는 Node.js 24 이상에서 맥 서버에 연결하는 예다. 전송 중에는 임시 답변을 갱신하고, 완료되면 반환된 상태로 대화와 승인 카드를 표시한다.

```js
import { createChatClient } from '@personal-assistant/chat-client';

const chat = createChatClient({
  baseURL: 'http://127.0.0.1:4317',
  token: process.env.CHAT_APP_TOKEN,
});
let preview = '';
const state = await chat.send('기차 좌석은 창가로 기억해 줘', {
  onEvent(event) {
    preview = event.type === 'reset' ? '' : preview + event.delta;
    console.log(preview);
  },
});
console.log(state.messages, state.approvals);
```

- `state()`는 현재 상태를 읽는다. 같은 클라이언트를 재사용하면 변경 없는 조회에서 캐시한 객체를 돌려준다. 전송·승인·관리 직후에도 맥이 같은 상태임을 확인하면 방금 받은 객체를 그대로 돌려준다. 상태는 읽기 전용으로 취급한다.
- `send(text, options)`와 `decide(approvalId, 'approve' | 'reject', options)`는 맥이 확정한 상태를 반환한다. 승인 카드에는 서버가 반환한 도구명과 인자를 표시하고, 사용자가 누른 카드의 ID를 넘긴다.
- `manage(fields, options)`로 맥 서비스에 등록한 관리 작업을 호출한다. 예를 들어 `{ action: 'policy', tool: 'save_note', mode: 'ask' }`는 기억 저장을 건별 승인으로 바꾼다.
- `options.signal`은 요청 수신을 중단한다. 이미 맥이 수락한 실행은 계속될 수 있다. 연결이 끊겼다면 상태와 실행 기록을 먼저 읽는다. 동일한 요청을 재시도할 때는 최초에 정한 `options.id` UUID와 동일한 본문을 사용한다.
- `ChatHttpError.status`로 인증 만료나 처리 중 충돌을 구분할 수 있다. 네트워크와 스트림 해석 오류는 별도로 전달된다.

브라우저에서는 인증된 같은 출처의 백엔드가 맥으로 전달하는 주소를 `baseURL`로 설정할 수 있다. 소유자 연결 키는 이 백엔드에서 관리한다. Electron은 메인 프로세스, iOS는 Keychain에 연결 키를 둔다. 원격 연결 주소는 HTTPS를 사용한다.

기본 타입은 메시지·승인·작업 중 여부를 담는 `ChatState`다. 보관함 등 호스트별 필드는 `createChatClient<MyState>(options)`로 확장할 수 있다. 요청 통계나 테스트 전송기를 연결할 때는 `options.fetch`에 Fetch 호환 함수를 전달한다.


## 작업 브라우저

샌드박스에 연결한 앱은 `state.browser`에서 활성 상태, 화면 버전, 사이트 주소, 조작 가능한 항목과 JPEG 미리보기를 읽을 수 있다. `chat.manage({action:'browserOpen', url})`로 열고, 화면에 표시된 `stamp`와 대상의 `ref`를 `browserAct`에 함께 전달한다. 허용 동작은 click, fill, select, check, uncheck다. 사용자가 명시적으로 누른 조작 한 건에 요청 UUID 하나를 사용한다. `browserRead`는 최근 화면을 갱신하고 `browserClose`는 작업을 끝낸다. `BrowserView`, `BrowserControl` 타입을 함께 제공한다.

브라우저 작업의 진행 문구가 필요하면 `send`나 `decide`의 옵션으로 `onActivity(label)`를 등록한다. 맥 호스트가 실제 실행을 시작할 때 한 줄을 보내며, 대화 본문과 별도로 표시할 수 있다.

## 다른 앱에 같은 작업 화면 붙이기

`state().organizer`에서 현재 공간, 보관한 파일·목표, 예약 작업을 읽는다. 전송 시 `send(text, {space})`에 현재 공간 ID를 넣으면 다른 기기에서 공간을 바꿨을 때 메시지가 엉뚱한 대화에 들어가는 일을 막는다. `importFile(title, bytes, space, mime)`과 `downloadFile(id)`는 인증된 호스트를 통해 PDF·JPEG·PNG를 전송한다.

`browser_handoff` 승인이 대기 중일 때 기기별로 UUID를 하나 생성한다. `client.control({approval,lease,action:"acquire"})`가 반환한 JPEG를 표시한다. 정기 조회 시 표시 중인 이미지의 식별자를 `{action:"frame", knownStamp}`로 보내면 그대로일 때 `unchanged: true`를 받는다. 이때는 기존 이미지를 계속 표시한다. 현재 이미지를 잃어버리면 `knownStamp` 없이 전체 화면을 받는다. 화면을 누르면 같은 제어권과 최신 `stamp`, 0~1 사이 좌표로 `tap`을 보낸다. 정상 반환 시 `release`를 기다린 다음 `decide(approval,"approve")`를 호출한다. 사용자가 잠시 닫으면 `release`만 보낸다. 개인 화면이나 입력값을 앱의 분석 로그에 저장하지 않는다. [기능별 권한과 실행 범위](../../docs/personal-assistant.md)


### 전송과 읽음

`send(text, {onReceipt})`의 콜백은 `{messageId, status}`를 받는다. `received`는 맥이 메시지 행을 저장한 때, `read`는 모델 어댑터가 응답을 시작했다고 확인한 때다. 두 이벤트는 같은 저장 메시지 ID를 사용한다. 스트리밍이 없는 모델은 응답 또는 승인 요청이 반환됐을 때 읽음을 기록한다. 화면을 다시 열면 `state.messages`에 담긴 `readAt`을 사용한다. 과거 기록이나 모델 응답 전 실패에는 시각이 없다. 직접 HTTP를 구현하는 클라이언트는 NDJSON 요청에 `X-Chat-Receipts: 1`을 더해 이 이벤트를 구독한다.

## 화면까지 붙이기

번들러를 쓰는 앱에서 다음 두 모듈을 가져온다. `container`는 화면에 준비한 DOM 요소, `endpoint`는 사용자 인증을 처리하는 앱 백엔드의 채팅 URL이다.

```js
import { mountChat } from '@personal-assistant/chat-client/ui';
import '@personal-assistant/chat-client/ui.css';

const chat = mountChat(container, { baseURL: endpoint });
// 화면을 닫을 때
chat.destroy();
```

텍스트 입력, 읽음, 스트리밍, 도구 승인과 연결 복구가 포함된다. 기존 클라이언트는 `{ client }`로 넘긴다. [React, SwiftUI, 테마와 승인 카드 예제](https://github.com/benny1020/personal-chat-agent/blob/main/docs/embed-chat.md)
