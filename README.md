# 루프리 (roopre)

Node.js 서버·봇·CLI에서 대화와 도구를 실행하고, 웹·Electron에서는 같은 비서에 연결할 수 있는 공통 라이브러리다. 아이폰·맥 앱 **루프리(roopre)**가 이 라이브러리를 사용한다.

**다른 앱에 채팅 화면 붙이기** · 웹은 `mountChat(element, { baseURL })`, 아이폰은 `AgentChatView(baseURL:token:)`로 기존 화면에 넣는다. 입력창, 읽음, 답장 스트리밍과 도구 승인까지 함께 들어간다. [설치와 React·SwiftUI 예제](docs/embed-chat.md)

| 필요한 기능 | 설치할 패키지 |
| --- | --- |
| 내 모델과 도구로 비서 실행 | `@personal-assistant/chat-core` · 세션, 스트리밍, 승인, 도구 플러그인 |
| 웹·Electron·Node 화면에서 기존 호스트 연결 | `@personal-assistant/chat-client` · Fetch 기반, 런타임 의존성 없음 |
| 아이폰·맥 앱에 채팅 화면 넣기 | Swift Package `AgentChatUI` · SwiftUI 화면과 공통 테마 |
| SQLite, 작업 브라우저, 도구 권한과 실행 기록이 있는 개인용 HTTP 서버 | `@personal-assistant/chat-agent/host` · 호스트 패키지 `@personal-assistant/chat-agent`에 포함 |

### 다른 프로젝트에 설치하기

[패키지 빌드](https://github.com/benny1020/personal-chat-agent/actions/workflows/libraries.yml)에서 성공한 실행의 `library-packages`를 내려받아 압축을 푼다. 아래 명령은 엔진을 사용할 프로젝트에서 실행한다.

~~~sh
npm install ./personal-assistant-chat-core-0.3.0.tgz zod@^4.6.7
~~~

브라우저·저장소를 포함한 호스트를 함께 쓸 프로젝트는 공개 GitHub URL에서 직접 설치할 수 있다. npm은 설치한 커밋을 프로젝트의 lockfile에 기록한다.

~~~sh
npm install 'git+https://github.com/benny1020/personal-chat-agent.git#main'
~~~

이 방식은 엔진을 `@personal-assistant/chat-agent/core`, 호스트를 `@personal-assistant/chat-agent/host`에서 가져온다.

도구는 한 번 정의한다. 같은 플러그인을 봇에서는 `createChat({ model, plugins: [plugin] })`, 루프리 서버에서는 `createChatHost({ token, model, plugins: [plugin] })`에 전달한다. [공통 라이브러리 사용법](packages/chat-core/README.md) · [타입이 있는 플러그인 예제](examples/ticket-plugin.ts) · [화면용 클라이언트](packages/chat-client/README.md)

## 루프리 앱

<img src="app/desktop/ui/avatar.png" width="72" height="72" alt="루프리의 강아지 미미">

아이폰이나 맥에서 일을 맡기면 맥 미니의 작업 샌드박스가 실행하는 개인 비서다. 예약 폼을 채우다가 로그인이 필요하면 **아이폰 채팅에서 같은 브라우저를 직접 조작**하고 비서에게 돌려줄 수 있다. 메일·PDF·일정, 예약 감시, 매장별 주문·결제와 위임 예산을 한 대화에서 다룬다. 실제 사용하는 서비스에는 내 계정과 매장 설정이 필요하다.

[기능별 구현·검증표와 계정 설정](docs/personal-assistant.md) · [피클·뮤즈 영상 10편 비교](docs/video-review.md) · [기기별 화면 설계](docs/design.md)

## 아이폰에서 예약 맡기기

“저녁 6시 반에 한 명 예약해 줘.” 아이폰에서 예약 조건과 사이트 화면을 확인하고 승인하면, 맥의 작업 브라우저가 폼을 제출하고 접수번호를 대화로 돌려준다.

<img src="docs/iphone-booking-demo.gif" width="295" alt="아이폰 채팅에 한국어로 예약을 요청하고 사이트 미리보기를 확대해 확인한 뒤, 예약을 승인하고 접수번호를 받는 과정">

iPhone 16e 시뮬레이터의 예약 과정을 녹화해 재생 속도를 높였다. 이 영상과 아래 맥 시연은 테스트 모델과 무료 예약 연습장을 사용한다. 아이폰에서 확대되는 화면은 최근 사이트 캡처다. 맥 브라우저를 직접 조작하는 장면은 아래의 [로그인 인계 시연](#내-아이폰에서-시작하기)에서 볼 수 있다.

[아이폰 첫 화면](docs/chat-preview.png) · [정지 화면으로 예약 승인 보기](docs/browser-approval.png) · [아이폰 시연 검증 기록](https://github.com/benny1020/personal-chat-agent/actions/runs/46277117262)

아이폰은 피클 한국 앱의 대화 배치와 중앙 프로필을 참고했다. 바탕은 밝은 크림색이고, 내가 보낸 메시지는 미미의 털색을 닮은 밀크티색 말풍선에 담긴다. 첫 화면에는 입력창 위에 예시 하나만 둔다. 하단에는 네 개의 탐색 아이콘을 둔다. 왼쪽 메뉴에서 활동 기록을 열 수 있다. 아이폰과 맥의 앱 아이콘, 채팅 프로필에는 반려견 미미의 얼굴이 보인다. 비서의 방에서는 같은 그림의 전신을 볼 수 있다. [피클 공식 앱 스크린샷](https://apps.apple.com/kr/app/id6795790129) · [기기별 디자인과 기능 비교](docs/design.md)

## 기억·도구·샌드박스

보관함에서 기억을 고치거나 지울 수 있다. **내 비서**에서 맥에 연결하고 **도구 권한**을 펼치면 기억·글 분석·브라우저 도구의 실행 범위를 정할 수 있다. 작업 내역은 **최근 실행 기록**에서 확인한다. **브라우저 조작 → 자동 실행**을 선택하면 비서가 입력부터 예약 확정까지 이어서 처리한다. 기본값은 건별 승인이다. 맥용 앱의 격리 브라우저는 서버 연결 전에도 사용할 수 있다. [피클·뮤즈 조사와 루프리의 설계·실행 방법](docs/memory-tools-sandbox.md)

## 내 아이폰에서 시작하기

1. Xcode에서 [Jjokji.xcodeproj](app/iOS/Jjokji.xcodeproj)를 연다. iOS 17 이상이 필요하다.
2. 앱 타깃의 Signing & Capabilities에서 본인 Team과 사용 가능한 고유 Bundle Identifier를 선택한다. 연결한 아이폰을 실행 대상으로 골라 실행한다.
3. 열자마자 기기에서 체험할 수 있다. **내 취향 기억하기 → 전송 → 승인하기 → 보관함** 순으로 메모를 확인한다. 체험 모드의 응답은 정해진 예시이며, 메모와 대기 중인 승인은 이 기기에 보존한다.

**대화할 때** · 보낸 메시지 아래에 ‘읽음’이 뜨고, 첫 답변이 도착하면 세 점이 문장으로 바뀐다. 아이폰 시뮬레이터와 테스트 모델에서 녹화한 장면이다.

<img src="docs/iphone-chat-motion.gif" width="285" alt="아이폰 대화에서 보낸 메시지에 읽음이 표시되고, 왼쪽의 점 세 개가 움직이다 스트리밍 답변으로 바뀌는 모습">

[모션 비교와 구현](docs/design.md#읽음과-답장-모션) · [시연을 녹화한 실행](https://github.com/benny1020/personal-chat-agent/actions/runs/46277117262)

**로그인이 필요할 때** · 아이폰에서 ‘브라우저 열기’를 누르면 맥에 열려 있던 탭을 직접 조작한다. 화면을 손가락으로 확대해 입력칸을 고른 뒤 ‘다 했어요’를 누르면 비서가 같은 페이지에서 이어간다. 아래는 아이폰 시뮬레이터와 맥 호스트에서 녹화한 장면이다.

<img src="docs/iphone-handoff-demo.gif" width="285" alt="대화에서 직접 조작을 열어 예약 폼의 입력칸을 선택하고 비서에게 탭을 돌려주는 아이폰 시연">

[직접 조작 정지 화면](docs/iphone-owner-browser.png) · [시연을 녹화한 실행](https://github.com/benny1020/personal-chat-agent/actions/runs/46277117262) · [화면 전송량 측정](docs/chat-browser-handoff.md#11월-29일-전송량과-조작-화면)

## 맥에서 루프리 앱 열기

맥용 Electron판은 메타 뮤즈 맥 공개 화면의 좁은 왼쪽 아이콘 바, 상단 중앙 프로필, 하단 채팅 영역과 입력창을 기준으로 구현했다. 아이폰과 같은 밀크티색 말풍선과 짙은 카라멜색 버튼을 쓴다. 맥이 사이트를 열거나 접수번호를 확인하면 진행 문구가 바뀐다. 브라우저 승인 카드의 첫 줄에는 곧 실행할 동작이 표시된다. 왼쪽 메뉴나 ⌘1~4로 이동한다. Enter로 보내기, Shift + Enter로 줄바꿈을 지원한다. 한글 조합 중의 Enter는 전송을 보류한다. 시스템의 동작 줄이기 설정을 따른다.

**맥에서 자동 실행한 예약** · 왼쪽은 루프리 앱, 오른쪽은 예약 작업 중인 Chrome 탭에서 캡처한 화면이다. 이름 입력, 시간 선택, 폼 제출 후 예약번호가 채팅에 도착하면 작업 창이 닫힌다.

<img src="docs/mac-browser-demo.gif" width="920" alt="왼쪽 맥 앱에서 예약 한 건을 요청하면 오른쪽 전용 Chrome이 이름과 시간을 입력해 접수하고 왼쪽 대화에 결과를 남기는 모습">

[맥 대화 첫 화면](docs/desktop-preview.png) · [정지 화면으로 예약 결과 보기](docs/desktop-browser-receipt.png) · [메타 뮤즈 맥 공개 화면](https://ai.meta.com/muse/download/)

저장소에서 아래 명령을 실행하면 맥 앱이 열린다. 체험 모드에서 승인한 메모와 대기 중인 요청은 앱을 닫아도 보존한다.

~~~sh
npm --prefix app/desktop ci
npm --prefix app/desktop start
~~~

Apple Silicon용 단독 앱은 `npm --prefix app/desktop run package:mac`으로 만든다. 결과는 `app/desktop/out/roopre-darwin-arm64/roopre.app`이다. 이 빌드는 개인 맥용 로컬 서명을 사용한다.

아이폰과 같은 대화·승인을 보려면 아래 작업 샌드박스를 실행하고 데스크톱의 **내 비서**에서 같은 서버의 포트와 연결 키를 입력한다. 연결 키는 앱을 닫을 때 지워진다. 각 기기의 독립 체험 기록은 맥 서버로 복사하지 않는다.

## 맥의 GPT와 연결하기

**기존 ChatGPT 구독으로 연결**하려면 맥에서 `npm ci`, `npm run chatgpt:connect`, `npm run sandbox` 순서로 실행한다. 브라우저에서 루프리의 구독 사용을 승인한다. 이 비공개 앱으로 자신의 플랜을 쓸 수 있는지는 첫 모델 응답까지 확인해야 한다. 모델은 OpenAI에서 추론하고 도구는 맥 미니에서 실행한다. [구독 연결과 모델 선택](docs/personal-assistant.md#chatgpt-구독으로-시작하기)

**직접 지정한 API로 연결**하려면 맥의 `~/Library/Application Support/Jjokji/host.env`에 아래 값을 설정하고 저장소에서 `npm run sandbox`를 실행한다. 키는 해당 제공자가 발급한 값, 모델명은 해당 서버의 모델 ID다.

~~~dotenv
JJOKJI_MODEL_AUTH=api
OPENAI_API_ENDPOINT=https://gateway.example.com/v1/chat/completions
OPENAI_API_KEY=YOUR_PROVIDER_KEY
OPENAI_MODEL=your-model-id
~~~

`/v1/responses` 주소도 지원한다. 로컬 모델처럼 기본 주소만 제공하는 서버는 `OPENAI_API_ENDPOINT` 대신 `OPENAI_BASE_URL=http://127.0.0.1:8000/v1`과 `OPENAI_API_FORMAT=chat-completions`를 사용한다. 인증은 기본 Bearer이며, 전용 키 헤더를 쓰는 게이트웨이는 `OPENAI_API_KEY_HEADER=api-key`처럼 지정한다. 아이폰에 입력하는 주소와 키는 맥 샌드박스의 연결 정보다. [외부 프로젝트 SDK 예제](packages/chat-core/README.md#커스텀-api-연결)

아이폰에서 접근하려면 개인 VPN의 HTTPS 프록시가 이 루프백 주소를 가리키도록 설정한다. **내 비서 → 맥 연결하기**에서 HTTPS 주소와 서버가 출력한 연결 키를 입력한다. 시뮬레이터는 맥의 루프백 HTTP 주소도 사용할 수 있다. 연결 키는 맥 재시작 뒤에도 유지한다. `npm run pairing:show`로 확인하거나 `CHAT_APP_TOKEN`으로 지정한다. 키는 아이폰 Keychain에 보관한다.

GPT를 설정한 맥에 연결하면 실제 모델로 대화하고 도구별 권한에 따라 메모를 검색·저장하거나 글을 분석할 수 있다. 맥의 메모는 SQLite에 보존한다. 맥 서버는 최근 화면 기록 200개와 완료된 최근 12문답의 문맥을 복원한다. 재시작 전 대기 승인은 만료된다. 아이폰 체험 보관함과 맥 보관함은 각각 관리한다. 작업 브라우저는 사이트의 예약 폼을 제출할 수 있다. 상용 제공자별 예약 호환성과 실결제는 별도 검증이 필요하다.

네이버 MY플레이스와 네이버 메일에서 시작하려면 [국내 사이트 설정](docs/personal-assistant.md#네이버-예약과-메일-열기)을 사용한다. 로그인 단계에서는 아이폰에서 직접 조작할 수 있다.

## 채팅 라이브러리

모델과 자체 도구를 실행하는 앱은 `@personal-assistant/chat-core`의 `createChat()`을 사용한다. 기존 `@personal-assistant/chat-agent` 경로로도 같은 엔진을 호출할 수 있다. 맥에 있는 비서를 다른 앱에서 호출할 때는 런타임 의존성이 없는 `@personal-assistant/chat-client`만 설치하면 된다. 같은 연결로 메시지를 보내고 생성 중인 답을 읽고 승인 요청을 처리한다. 아이폰은 같은 HTTP 규약을 Swift로 읽는다. 내 도구를 기존 두 앱에 추가하려면 `@personal-assistant/chat-agent/host`에 인자 스키마, 표시 이름, 실행 함수를 등록한다. 승인과 실행 기록은 호스트가 처리한다.

```js
import { createChatClient } from '@personal-assistant/chat-client';

const chat = createChatClient({ baseURL: 'http://127.0.0.1:4317', token: process.env.CHAT_APP_TOKEN });
const state = await chat.send('저장한 기억을 보여 줘');
console.log(state.messages.at(-1)?.text);
```

[다른 프로젝트에 설치하고 스트리밍 연결하기](packages/chat-client/README.md) · [GitHub 오픈소스 비교·실측 성능·확장 설계](docs/portable-chat.md)

## 맥에서 실행하기

Node.js 24 이상에서 `npm ci`로 설치하고 `npm test`로 검증한다. 테스트는 모의 모델과 로컬 HTTP 응답을 사용한다. 인터넷으로 모델을 호출하지 않는다.

터미널 대화는 같은 API 설정으로 `npm run chat:api`를 실행한다. 외부 API의 비용은 지정한 공급자 요금제에 따른다. 예제는 대화 기록을 메모리에 보관한다. 종료는 `/끝`이다.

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
| 아이폰과 백그라운드 작업 | 연결된 기기는 한 소유자의 공간을 공유한다. 공간별로 대화 이력과 예약 작업을 보관한다. 실행 중인 대화와 충돌하는 요청은 완료 뒤 다시 보낸다. |

개발자가 각 도구의 실제 효과를 확인하고 등록 권한을 정한다. 이 버전의 승인 대기는 프로세스 메모리에 있으므로 재시작 후에는 복원되지 않는다. 등록 매장 결제는 가격과 주문번호를 다시 확인한다. 자동 위임은 매장·통화·건별 한도·남은 예산·만료를 실행 시점에 검사한다.

[OpenAI Agents SDK 세션](https://openai.github.io/openai-agents-js/guides/sessions/) · [승인과 재개](https://openai.github.io/openai-agents-js/guides/human-in-the-loop/)
