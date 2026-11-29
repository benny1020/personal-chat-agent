# 다른 앱에 쪽지 비서를 붙이는 방법

2026년 11월 29일 기준. 쪽지는 **대화 엔진**, **맥에서 도구를 실행하는 호스트**, **화면에서 호출하는 클라이언트**를 각각 가져다 쓸 수 있다. 새 앱에 화면만 추가하거나, 내 앱의 도구 한 개를 기존 아이폰과 맥에 연결하거나, 별도 저장소를 쓰는 비서를 만들 수 있다.

## GitHub 오픈소스에서 채택한 설계

npm의 패키지별 안정판을 확인하고, 아래 링크의 소스에서 실제 호출 경로를 대조했다. 모노레포는 패키지마다 릴리스 시점이 다르므로 표에는 검토한 패키지의 버전을 적었다.

| 프로젝트와 안정판 | 소스에서 확인한 부분 | 쪽지에 적용한 판단 |
| --- | --- | --- |
| OpenAI Agents SDK for JS · `@openai/agents-core 0.22.0` · MIT | 모델이 내보내는 텍스트 조각과 실행 결과가 따로 도착한다. 도구 승인 대기 시 반환된 실행 상태로 승인·거절 후 재개할 수 있다. | 엔진에 직접 채택했다. 화면에는 출력 텍스트만 전달한다. 승인 ID는 맥에서 생성하고 최종 결과와 실행 기록은 호스트가 확정한다. [스트림 결과 구현](https://github.com/openai/openai-agents-js/blob/ccceb64ff6ceb6d1d10b475d24c2ebeb7eb04ed8/packages/agents-core/src/result.ts) · [승인과 재개](https://openai.github.io/openai-agents-js/guides/human-in-the-loop/) |
| Vercel AI SDK · `ai 7.0.184` · Apache-2.0 | `ChatTransport`가 전송, 스트림 재연결, 취소 신호와 UI 청크의 계약을 정의한다. | 화면과 HTTP 처리를 분리하고 Fetch를 주입할 수 있게 했다. 현재는 사용자 한 명의 맥 서버가 상태를 보유한다. 중간에 연결이 사라지면 저장된 결과를 조회하며, 끊긴 위치에서 부분 답변을 재생하는 기능은 후속이다. [전송 인터페이스](https://github.com/vercel/ai/blob/71aa4dd03a840c9a98bc7426402a96fb9fe147c2/packages/ai/src/ui/chat-transport.ts) |
| assistant-ui · `@assistant-ui/react 0.15.38` · MIT | 대화 뷰포트가 자동 스크롤을 관리한다. 사용자가 이전 내용을 읽는 동작과 새 출력을 따라가는 동작을 조정한다. | 맥에서는 하단 근처에서만 응답을 따라가고, 아이폰은 스크롤 제스처와 하단 표시 위치를 사용한다. React 전용 컴포넌트 의존성 없이 SwiftUI와 Electron이 각자 렌더링한다. [실제 스크롤 구현](https://github.com/assistant-ui/assistant-ui/blob/43713e99207ac074225c83e242d5e74545edb91e/packages/react/src/primitives/thread/useThreadViewportAutoScroll.ts) |
| AG-UI · `@ag-ui/core 1.0.5` · MIT | 메시지 시작·내용·종료, 도구 호출, 상태 스냅샷과 실행 종료를 별도 이벤트로 표현한다. | 임시 텍스트와 확정 상태의 수명을 분리했다. 쪽지의 NDJSON은 자체 규약이다. AG-UI 소비자를 직접 연결하려면 실행 ID·메시지 ID·도구 생명주기와 승인 입력을 매핑하는 어댑터가 필요하다. [이벤트 정의](https://github.com/ag-ui-protocol/ag-ui/blob/96caee88f5e441d4901d626b5d199a3e9de7c667/sdks/typescript/packages/core/src/generated/types.ts) · [11월 27일 릴리스](https://github.com/ag-ui-protocol/ag-ui/releases/tag/release/2026-11-27) |

모델을 호출하는 `openai` 패키지는 11월 26일 안정판 7.65.0으로 올렸다. `@openai/agents-openai`와 애플리케이션이 같은 버전을 사용한다. 도구 인자는 Zod 4.6.7로 검사한다. 세 UI 참고 프로젝트는 런타임 의존성에 추가하지 않았다. 웹 화면을 붙일 때 OpenAI SDK나 Electron을 함께 내려받을 필요가 없기 때문이다. [OpenAI Node 릴리스](https://github.com/openai/openai-node/releases/tag/v7.65.0) · [고정된 의존성](../package-lock.json)

### 브라우저·기억·외부 도구·백그라운드 실행 후보

| 기술 | 확인한 기능과 버전 | 쪽지에서 쓰는 시점 |
| --- | --- | --- |
| Playwright | 안정 릴리스 1.65.1. 브라우저 컨텍스트별 쿠키와 웹 저장소를 분리한다. [릴리스](https://github.com/microsoft/playwright/releases/tag/v1.65.1) · [컨텍스트 격리](https://playwright.dev/docs/browser-contexts) | 같은 버전으로 별도 Chromium 프로필과 패키징된 Electron을 실제 조작해 검증했다. 현재 작업 브라우저는 입력·선택·클릭과 사용자 인계·재개를 지원한다. 작업 종료 시 브라우저 컨텍스트를 닫는다. 소유자가 로그인을 기억하도록 지정한 사이트는 해당 호스트의 Secure 쿠키를 암호화해 복원할 수 있다. 브라우저 컨텍스트에 OS 수준 권한 경계를 맡기지 않는다. |
| SQLite FTS5 | 이 맥의 Node에 포함된 SQLite 3.53.3에서 trigram을 비교했다. ‘다음 기차는 창가 좌석’ 한 건에 구문 검색 `"창가"`는 0건, `"창가 좌석"`은 1건이었다. 토큰 최소 길이가 한국어 짧은 취향 검색에 영향을 준다. [SQLite 소스](https://github.com/sqlite/sqlite) · [FTS5 trigram 문서](https://www.sqlite.org/fts5.html#the_trigram_tokenizer) | 현재 기억 도구는 두 글자 검색도 처리하는 부분 문자열 검색을 유지한다. 보관함이 커질 때 짧은 검색어의 보조 경로와 수정·삭제 동기화를 포함해 색인을 비교한다. |
| Model Context Protocol TypeScript SDK | 안정 릴리스 2.4.0. 서버의 도구 목록·입력 스키마를 조회하고 도구를 이름과 인자로 호출할 수 있다. [SDK 릴리스](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.4.0) · [2026-07-28 도구 규약](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) | 현재는 호스트 개발자가 직접 등록한 함수 도구를 지원한다. MCP 서버를 연결할 때는 허용한 서버·도구와 스키마를 호스트의 등록 도구로 매핑하고 같은 승인·기록 경로를 사용한다. |
| Temporal TypeScript SDK | 안정 릴리스 1.27.0. 워크플로의 작업 이력을 보존하며 실패한 Activity를 재시도할 수 있다. 외부 효과를 가진 Activity는 멱등성이 필요하다. [SDK 릴리스](https://github.com/temporalio/sdk-typescript/releases/tag/v1.27.0) · [Activity 정의와 멱등성](https://docs.temporal.io/activity-definition) | 현재 맥 하나의 대화는 SQLite와 한 실행 핸들로 처리한다. 앱을 닫아도 맥의 SQLite 큐가 감시와 예약 실행을 이어간다. 여러 맥의 워커로 확장할 때에는 Temporal 도입을 검토할 수 있다. 결제 응답이 끊기면 같은 거래 키로 공급자 상태부터 조회해야 한다. |

## 어디에 무엇을 설치할까

| 원하는 사용처 | 가져올 것 | 검증 범위 |
| --- | --- | --- |
| 서버·CLI·백그라운드 작업 안에서 모델과 도구 실행 | `@personal-assistant/chat-agent`의 `createChat({ model, tools, session, instructions })` | Node.js의 도구 호출, 복수 승인, 거절, 동시 입력과 대화 간 분리 검증. 실제 API 예제 제공 |
| 내 도구를 쪽지의 아이폰·맥 화면에서 실행 | `@personal-assistant/chat-agent/host`의 `createChatHost()`와 `defineHostTool()` | 별도 도구를 등록하고 기존 정책·승인·기록 경로를 통해 실행. 대기 중 철회 검증 |
| 웹·Electron·Node.js에서 기존 맥 비서 사용 | `@personal-assistant/chat-client` | 별도 npm 프로젝트에 설치와 타입 검사, 실제 Chromium 페이지와 Apple Silicon용 Electron 패키지에서 한글 답변 검증 |
| iOS의 네이티브 화면 | Swift의 `URLSession`으로 같은 HTTP 규약 사용 | 시뮬레이터에서 첫 문장과 완성 문장을 각각 확인. 실기기 프로비저닝은 별도. [아이폰 UI 검증](https://github.com/benny1020/personal-chat-agent/actions/runs/46160626831) |
| React·Vue·Svelte, 봇, Android·Python | JS는 기존 앱 상태에 클라이언트 이벤트를 연결하고, 다른 언어는 UTF-8 HTTP 규약 구현 | 전용 React 훅·Kotlin·Python 패키지와 해당 환경의 종단 테스트는 제공하지 않는다. 봇의 사용자별 인증·대화 분리는 봇 호스트가 맡는다. |

```mermaid
flowchart LR
  E[Electron 메인] --> C[Fetch 클라이언트]
  W[웹 · Node 앱] --> C
  C -->|HTTPS 또는 루프백| H[호스트 · 정책과 실행 기록]
  I[iOS · URLSession] --> H
  H --> A[대화 엔진 · 모델과 세션]
  A -->|도구 요청| H
  H --> T[등록한 도구]
  H --> D[(SQLite)]
  H -->|부분 답변 · 승인 · 결과| C
```

맥 서비스는 소유자 한 명을 전제로 한다. 소유자의 여러 기기가 같은 호스트에 연결하고, 활성 공간에 해당하는 기록을 읽는다. 여러 사람이 각자 쓰는 서비스는 사용자와 대화별로 인증, 저장소와 실행 핸들을 분리해야 한다. 웹에 연결할 때는 로그인한 사용자를 확인하는 같은 출처 백엔드가 요청을 전달하고 맥의 연결 키를 보관한다.

## 예시 하나로 도구를 끝까지 연결하기

아래 예는 현재 시각을 서울 시간으로 읽는 도구를 추가한다. 호스트에 등록하면 기존 앱의 **내 비서**에 제목·권한이 나타난다. 한 번만 허용하면 그 요청만 실행되고, 사용자가 권한을 철회하면 이미 대기 중인 요청에도 반영된다.

```js
import OpenAI from 'openai';
import { z } from 'zod';
import { OpenAIResponsesModel } from '@personal-assistant/chat-agent';
import { createChatHost, defineHostTool } from '@personal-assistant/chat-agent/host';

const seoulTime = defineHostTool({
  name: 'seoul_time',
  title: '서울 시각',
  scope: '맥 시계 조회',
  description: '현재 서울 현지 시각을 읽는다.',
  parameters: z.object({}),
  run() {
    return new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul', timeStyle: 'long',
    }).format(new Date());
  },
});

const host = createChatHost({
  model: new OpenAIResponsesModel(new OpenAI(), process.env.OPENAI_MODEL),
  token: process.env.CHAT_APP_TOKEN,
  database: './my-assistant.sqlite',
  tools: [seoulTime],
});
host.listen(4317, '127.0.0.1');
```

엔진 패키지는 저장소에서 `npm ci`, `npm pack --pack-destination /tmp` 순서로 만든다. 사용할 프로젝트에서 `npm install /tmp/personal-assistant-chat-agent-0.2.0.tgz openai@7.65.0 zod@4.6.7`을 실행한다. 서버 예제는 맥에 `OPENAI_API_KEY`, 사용 가능한 `OPENAI_MODEL`, 32자 이상의 `CHAT_APP_TOKEN`을 설정한다. SQLite 파일은 소유자 전용 디렉터리에 둔다. 새 도구의 기본 권한은 건별 승인이다. 인자의 TypeScript 타입은 도구 스키마로부터 결정된다. 호스트에 코드를 등록하는 주체는 앱 개발자다. [호스트 구현](../app/mac/host.mjs) · [도구 확장 통합 테스트](../test/host.test.mjs) · [클라이언트 단독 설치](../packages/chat-client/README.md)

## 화면에서 지켜야 하는 대화 계약

1. 메시지를 보내면 사용자 말풍선을 먼저 표시한다. 처음 받은 텍스트로 임시 답변 말풍선을 만들고, 이후에는 도착한 부분만 덧붙인다. 모델이 새 출력 메시지로 전환할 때의 `reset`은 임시 답변만 비운다.
2. 화면 아래를 읽고 있으면 답변이 늘어나는 만큼 따라간다. 사용자가 지난 대화를 읽고 있으면 그 위치를 유지한다. 한글 조합 중 Enter, 동작 줄이기, 승인 버튼 연속 입력도 이 경로에 포함한다.
3. `send()` 또는 `decide()`가 끝나면 반환된 상태의 메시지와 승인 목록으로 화면을 교체한다. 모델이 중간에 “예약했어요”라고 출력해도 이것을 거래 영수증으로 쓰지 않는다. 실제 거래 도구는 공급자에게서 받은 예약·주문 번호를 보관하도록 설계해야 한다.
4. 다른 기기에서 변경했는지 읽을 때는 지난 상태의 ETag를 보낸다. 그대로면 304이고 서버는 SQLite 목록 조회와 JSON 직렬화를 건너뛴다. 맥 앱은 화면이 보이고 작업 중이 아닐 때만 주기적으로 확인한다. 아이폰은 앱 활성화·직접 새로고침에서 재검증한다.
5. 앱을 닫거나 연결이 끊겨도 이미 호스트가 수락한 작업은 계속될 수 있다. 완성 상태 없이 스트림이 끝나면 클라이언트는 오류를 표시한다. 먼저 상태·실행 기록을 읽고, 같은 요청을 재전송할 때는 같은 UUID와 인자를 유지한다. 맥 프로세스가 종료되면 미완료 승인과 부분 출력은 만료된다.

| 요청 | 입력과 반환 |
| --- | --- |
| `GET /state` | 소유자 Bearer 인증. 200이면 메시지·승인·기억·도구·활동·실행 상태, 조건부 조회가 적중하면 304와 빈 본문 |
| `POST /messages` | `{id, text}`. 기본 응답은 JSON. `Accept: application/x-ndjson`이면 아래 프레임의 UTF-8 스트림 |
| `POST /decisions` | `{id, approvalId, decision}`. decision은 approve 또는 reject. 아이폰과 맥 어디서든 같은 승인 ID를 처리 |
| `POST /manage` | `{id, action, ...}`. 기억 수정·삭제는 이전 본문을 함께 보내 다른 기기에서 먼저 고친 기억을 보호. 도구 정책, 대화 지우기, 격리 글 분석 지원 |

```jsonl
{"type":"text","delta":"확인했어요."}
{"type":"state","state":{"messages":[{"id":"example","role":"assistant","text":"확인했어요."}],"approvals":[],"busy":false}}
```

마지막 줄은 화면에 필요한 최소 필드의 예다. 실제 호스트는 보관함과 실행 기록도 반환한다. 패킷 경계에서 한글이나 이모지가 나뉠 수 있어 UTF-8 스트림 디코더를 쓰고 줄 단위로 JSON을 해석한다. 클라이언트가 느려서 서버 출력 버퍼가 커지면 해당 전송을 종료한다. 명령의 접수·승인 상태는 맥이 계속 보유한다. [전송 구현](../app/mac/stream.mjs) · [중복·스트림 회귀 테스트](../test/transport.test.mjs)

## 실측한 성능과 비용

Apple M4, Node.js 26.4.0, 로컬 HTTP, 메모 100건으로 측정했다. 한 글자씩 256조각을 내보내는 모의 모델이 첫 조각 다음에 200ms 대기한다. 한 번 예열하고 다섯 번 실행한 중앙값이다. `npm ci && npm run bench:transport`로 재현할 수 있다.

| 측정 항목 | 결과 | 해석 |
| --- | --- | --- |
| 요청 후 첫 텍스트 / 확정 상태 | 6.9ms / 214.2ms | 로컬 전송과 모의 실행 시간이다. 실제 GPT 응답 시간은 모델·네트워크에 따라 달라진다. |
| 입력 조각 / 클라이언트 텍스트 이벤트 | 256개 / 3개 | 첫 조각은 바로 쓰고, 후속 조각은 최대 약 40ms 단위로 묶는다. 인위적으로 글자 애니메이션을 지연시키지 않는다. |
| 상태가 그대로인 20회 조회의 HTTP 본문 | 일반 조회 363,260바이트 / 조건부 조회 0바이트 | 첫 전체 상태는 18,163바이트다. 두 경우 모두 요청과 HTTP 헤더 비용은 든다. |
| 단독 클라이언트 npm 압축 파일 | 4,492바이트, 런타임 의존성 0개 | JS·타입 선언·설치 안내를 포함한 배포 파일의 크기다. 실제 브라우저 메모리 사용량과는 다른 지표다. |

결과가 변한 요청의 마지막 응답에는 현재 전체 보관함이 들어간다. 메모 수가 크게 늘면 보관함 페이지 조회와 변경분 동기화가 다음 최적화 지점이다. 다중 사용자 부하, 셀룰러 연결, 배터리 사용량과 실기기 프레임률은 이번 측정 범위 밖이다. [측정 프로그램](../examples/benchmark.mjs)

## 피클·뮤즈 수준으로 확장할 기능

| 사용자가 맡길 일 | 현재 쪽지 | 다음 실행기에서 필요한 것 |
| --- | --- | --- |
| 대화, 기억, 도구 제어 | 스트리밍 텍스트, 기억 검색·저장·편집·삭제, 도구별 차단·건별 승인·자동 실행, 기록 조회 | 음성 입출력과 사진·파일 첨부, 작업 완료 푸시. 전역 자율성 설정과 개별 권한이 충돌할 때의 우선순위 |
| 브라우저에서 진행 중인 일 확인 | 전용 Chrome 프로필, 폼 조작, 단계별 화면, 사용자 인계·재개, 작업 종료 시 세션 정리 | 공급자별 로그인 연결과 장기 작업 복원 |
| 검색·구매·배송·취소 | 도구 등록과 승인·실행 기록을 공유 | 판매처·품목·수량·배송비·통화·총액을 묶은 견적, 승인 범위 내 결제, 거래 원장과 판매처 영수증, 배송·취소·환불 조회 |
| 예약·예매·취소표 | 웹 예약 폼 조회·제출과 사이트에 표시된 확인번호 보관. [작업 브라우저](browser-work.md) | 공급자별 가용 시간·좌석 조회, 기한 있는 견적, 승인과 확정 분리, 중복 예약 방지, 확인 번호·취소 조건, 자리 감시 작업 |
| 전화·대리 문의·지인 약속 | 텍스트 대화 및 도구 인터페이스 | 통화 제공자, 상대·목적 확인, 실시간 경과·종료 요약, 일정 충돌 확인, 연락처별 공유 범위와 상대 동의 |
| 메일·캘린더·쇼핑몰 연결과 선제 제안 | 맥의 소유자 인증과 등록 도구 설정 | 서비스별 OAuth와 권한 철회, 필요한 범위의 이벤트 수집, 예약된 작업의 디스크 보관과 재시작 복구, 알림 중복 방지 |
| 문서·이미지·파일을 넘나드는 작업 | 도구에 구조화된 결과를 반환할 수 있다 | 파일 선택·권한·산출물 저장과 버전 관리, 미리보기, 원본을 추적하는 결과 링크 |

피클 한국 배포판은 주문 후 배송·취소, 전화 경과, 취소표, 친구의 비서 간 일정 조율과 선제 제안을 명시한다. 메타는 지속되는 격리 브라우저, 백그라운드 목표 추적, 커넥터, 문서·이미지 생성과 권한 관리를 공개했다. 두 제품의 비공개 프롬프트·검색 인덱스·실제 전환 시간은 공개 자료만으로 재현 여부를 판정할 수 없다. [피클 한국 앱 설명](https://apps.apple.com/kr/app/id6795790129) · [메타 뮤즈 공식 기능](https://ai.meta.com/muse/) · [기기별 UI 비교](design.md) · [기억·권한·격리 상세 설계](memory-tools-sandbox.md)

현재 제공하는 맥 서버는 실행·기억·도구 관리를 로컬에서 담당하며, GPT 추론 요청은 OpenAI에 보낸다. 개인 구독을 쓰는 경로에는 자격을 충족한 Pro·Business의 API 조직 크레딧과, 대상 앱이 등록·동의를 거쳐 사용하는 ChatGPT 플랜 연동이 있다. 쪽지의 현재 연결 방식은 API 키다. 쪽지 앱의 구독 로그인, 개인 아이폰 설치, 실예약과 실결제는 이번 검증에 포함되지 않았다. [구독 크레딧](https://developers.openai.com/api/docs/guides/chatgpt-api-credits) · [공식 구독 연동](https://developers.openai.com/siwc/quickstart)
