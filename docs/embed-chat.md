# 내 앱에 채팅 붙이기

루프리의 채팅 화면을 기존 앱 안에서 열 수 있다. 맥 미니에서는 원래 쓰던 호스트가 모델 호출, 기억, 도구 실행과 승인을 처리한다. 접속할 기기에서 호스트에 연결할 수 있어야 한다. [호스트 실행·연결 방법](../README.md#내-아이폰에서-시작하기)

| 내 앱 | 가져올 것 | 연결 방법 |
| --- | --- | --- |
| 웹·React·Vue·Electron 렌더러 | `@personal-assistant/chat-client/ui`와 `/ui.css` | DOM 요소에 `mountChat` 호출 |
| 아이폰·맥 SwiftUI | Swift Package의 `AgentChatUI` | 기존 화면에 `AgentChatView` 추가 |
| 자체 UI·봇·CLI | `@personal-assistant/chat-client` | `state`, `send`, `decide` 호출 |

## 웹에 붙이기

같은 맥에서 개발한다면 사용할 앱 폴더에서 로컬 패키지를 바로 설치한다. 아래 경로는 루프리 저장소를 복제한 위치로 바꾼다.

```sh
npm install /path/to/personal-chat-agent/packages/chat-client
```

다른 기기나 CI에 고정 버전을 설치할 때는 GitHub에 로그인한 뒤 [패키지 빌드](https://github.com/benny1020/personal-chat-agent/actions/workflows/libraries.yml)에서 성공한 실행의 **library-packages**를 내려받아 압축을 푼다. 앱 디렉터리에서 다음 명령으로 클라이언트 하나를 설치한다.

```sh
npm install /path/to/personal-assistant-chat-client-0.4.1.tgz
```

이미 `@personal-assistant/chat-agent`를 설치했다면 추가 설치 없이 `@personal-assistant/chat-agent/ui`와 `@personal-assistant/chat-agent/ui.css`에서 같은 화면을 가져올 수 있다.

아래는 CSS와 ESM을 지원하는 번들러에서 동작한다. HTML에 채팅을 넣을 `<section id="assistant"></section>`을 준비한다. 높이 제한을 주면 긴 대화는 패널 안에서 스크롤된다.

```js
import { mountChat } from '@personal-assistant/chat-client/ui';
import '@personal-assistant/chat-client/ui.css';

const chat = mountChat(document.querySelector('#assistant'), {
  baseURL: new URL('/assistant/', location.origin),
});
```

`/assistant/`는 이 예제의 앱 백엔드 경로다. 웹 서버에서 사용자의 로그인을 확인하고 `GET state`, `POST messages`, `POST decisions`를 맥 호스트의 동일 경로로 전달한다. 맥의 연결 키는 이 서버에서 Authorization 헤더로 넣는다. 프록시에서는 응답 스트림을 바로 전달하고 Accept, X-Chat-Receipts 및 ETag 관련 헤더를 보존한다. 커스텀 모델 API 키·엔드포인트는 맥 호스트에서 설정한다. 개인용 네이티브 앱은 보안 저장소에서 읽은 연결 키를 직접 넘길 수 있다. [커스텀 모델 설정](../README.md)

### React

```jsx
import { useEffect, useRef } from 'react';
import { mountChat } from '@personal-assistant/chat-client/ui';
import '@personal-assistant/chat-client/ui.css';

export function AssistantChat({ endpoint }) {
  const container = useRef(null);
  useEffect(() => {
    const chat = mountChat(container.current, { baseURL: endpoint });
    return () => chat.destroy();
  }, [endpoint]);
  return <section ref={container} className="assistant-panel" />;
}
```

`endpoint`에는 절대 URL 문자열을 넘긴다. Next.js App Router에서는 컴포넌트 첫 줄에 `'use client'`를 둔다. Vue에서는 같은 두 호출을 `onMounted`, `onUnmounted`에 연결한다. Electron에서 렌더러의 네트워크 접근을 제한했다면 `{ client }`로 기존 preload 브리지를 연결할 수 있다. 필요한 메서드는 `state`, `send`, `decide` 세 개다.

### 내 앱 디자인과 승인 화면

```css
.assistant-panel {
  height: min(70dvh, 44rem);
  --chat-font-family: system-ui, sans-serif;
  --chat-font-size: 1rem;
  --chat-line-height: 1.5;
  --chat-caption-size: .75rem;
  --chat-bubble-radius: 1.1rem;
  --chat-outgoing: light-dark(#ebd2b9, #503d30);
  --chat-action: light-dark(#795537, #ebd2b9);
}
```

화면은 지정한 요소 안에 붙으며 같은 페이지에 여러 개를 띄울 수 있다. `labels`로 버튼·읽음 등 문구를 덮어쓴다. 기본 승인 카드에는 서버의 도구 이름, 상세 내용, 승인·거절 버튼이 뜬다. 전용 폼이나 브라우저 로그인 인계를 넣을 때는 `renderApproval(item, decide)`에서 앱의 DOM 요소를 반환한다. 서버 액션을 마친 뒤 `decide('approve')`나 `decide('reject')`를 호출한다. [브라우저 직접 조작 API](../packages/chat-client/README.md#다른-앱에-같은-작업-화면-붙이기)

`ready`는 첫 조회가 끝날 때 완료된다. 기본적으로 화면이 보일 때 5초마다 서버 변경을 조회하고 탭으로 돌아올 때도 갱신한다. 앱에서 이미 갱신을 관리한다면 `refreshIntervalMs: 0`으로 주기 조회를 끄고 `chat.refresh()`를 호출한다. 화면을 닫을 때 `chat.destroy()`가 요청·타이머·DOM을 정리한다. 전송 중 연결이 끊기면 **다시 연결**이 서버에 저장된 상태를 읽는다. 맥에서 이미 시작된 예약과 주문은 독립적으로 진행될 수 있다.

## 아이폰·맥 앱에 붙이기

Xcode의 **File → Add Package Dependencies**에 이 저장소 URL을 입력한다. 브랜치 `main` 또는 검증한 커밋을 선택하고 앱 타깃에 **AgentChatUI**를 추가한다. iOS 17 이상, macOS 14 이상을 지원한다.

```text
https://github.com/benny1020/personal-chat-agent.git
```

```swift
import SwiftUI
import AgentChatUI

struct AssistantTab: View {
    let host: URL
    let pairingKey: String

    var body: some View {
        AgentChatView(baseURL: host, token: pairingKey)
    }
}
```

`host`는 맥의 HTTPS 주소, `pairingKey`는 기기에서 읽은 연결 키다. 입력, 대화 기록, 읽음, 스트리밍, 승인과 다시 연결이 들어 있다. 외부 폰트 다운로드 없이 Dynamic Type과 동작 줄이기를 따른다.

테마를 바꾸려면 `AgentChatTheme`의 `body`, `caption`, `outgoing`, `surface`, `muted`, `action`, `actionForeground`, `lineSpacing`을 설정하고 `.environment(\.agentChatTheme, theme)`으로 주입한다. 이미 채팅 상태를 관리하는 앱은 `AgentChatTranscript`와 `AgentChatComposer`를 따로 쓸 수 있다. 루프리 아이폰 앱은 이 방식으로 승인 카드와 브라우저 인계 화면, 음성 입력을 연결한다. [아이폰 앱의 실제 사용 코드](../app/iOS/Sources/ContentView.swift)
