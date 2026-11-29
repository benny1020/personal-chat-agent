# 쪽지의 아이폰·맥 디자인

공개 사용 영상에서 예약이나 주문 하나가 대화 안에서 어떻게 시작되고 끝나는지 살폈다. 쪽지는 캐릭터·대화·입력창을 중심에 남기고, 사이트의 실제 조건을 읽거나 결정을 내려야 할 때 카드 한 장을 펼친다. [장면별 영상 비교](video-review.md)

![아이폰과 맥의 메모 저장 승인 화면](design-preview.png)

## 기기별 화면

| 사용자가 하는 일 | 아이폰 · 피클 기준 | 맥 · 뮤즈 기준 |
| --- | --- | --- |
| 대화 시작 | 복잡한 이름표 대신 중앙에 작은 캐릭터와 이름을 한 줄로 둔다. 짧은 대화는 입력창 가까이에서 시작한다. | 좁은 아이콘 바와 중앙 프로필을 두고 입력창 바로 위에 예시 한 개를 놓는다. |
| 메시지 읽기 | 내 말은 연두색 말풍선, 비서 답변은 흰 바탕에 검은 글자로 표시한다. | 내 말은 하늘색 말풍선으로 표시한다. 비서가 브라우저를 조작하는 동안 같은 위치에서 진행 문구만 바뀐다. |
| 입력과 탐색 | 예시를 누르면 입력창이 채워진다. 입력창을 눌러 고치거나 바로 보낼 수 있다. 키보드가 열리면 하단의 네 아이콘을 숨긴다. | Enter로 보내고 Shift + Enter로 줄을 바꾼다. 한글 조합을 확정하는 Enter는 메시지를 보내지 않는다. |
| 실행 승인 | 실제 행동 → 사이트·조건 → 미리보기 → 승인 또는 거절 순으로 읽는다. 오른쪽 아래 확대 표시를 누르면 최근 캡처를 원본 비율로 본다. | 행동과 조건을 같은 카드에서 즉시 확인한다. 확대 버튼과 승인 버튼의 역할을 구분하고 거절은 보조 버튼으로 둔다. |
| 관리 | 내 비서에 연결 상태를 먼저 표시한다. 도구 권한·샌드박스·실행 기록과 직접 조작은 필요할 때 펼친다. | 연결 정보 아래에 기능별로 접힌 행이 있다. 권한을 바꾸거나 실행 기록이 바뀌어도 펼쳐 보던 행을 유지한다. |
| 빠른 이동 | 하단의 대화·둘러보기·보관함·내 비서, 또는 왼쪽 위의 활동 기록을 연다. | 아이콘 바, 채팅 메뉴, ⌘1부터 ⌘4까지의 단축키를 쓴다. |

![맥 앱의 비서의 방에 앉은 미미](mimi-room.png)

모션은 기기의 동작 줄이기 설정을 따른다. 앱 아이콘과 채팅 프로필은 반려견 미미의 얼굴을 가까이 잘라 쓴다. 비서의 방에서는 같은 원본의 전신을 보여주고, 방의 색을 바꿔도 미미의 털색은 유지한다. 아이폰의 조작 버튼은 SF Symbols, 웹과 맥 앱의 조작 버튼은 Lucide를 쓴다. [피클 앱 화면 안내](https://pickle.com/help/start/app-layout) · [뮤즈 맥 공개 화면](https://ai.meta.com/muse/download/)

## 승인 버튼으로 가능한 일

쪽지는 기억 검색·저장·수정·삭제, 도구별 권한과 오프라인 텍스트 분석을 지원한다. [기억·도구·샌드박스 설계](memory-tools-sandbox.md) 아이폰에서 맥 서버에 연결하면 두 앱이 같은 대기 요청을 읽는다. 각 앱의 체험 모드에서는 해당 기기의 메모를 사용한다. 작업 샌드박스에서 Chrome을 조작하고 예약 폼을 제출할 수 있다. 전화, 실결제와 상용 예약처별 보장은 별도 연동이 필요하다. [브라우저 예약 흐름](browser-work.md) 맥에서는 사용자가 직접 격리 열람 창을 열 수 있다.

| 참고 제품에서 보이는 행동 | 개인 비서에 연결할 때 필요한 동작 |
| --- | --- |
| 피클의 전화 대행, 통화 경과와 종료 요약 | 발신 대상과 목적 확인, 발신·통화·종료 상태 표시, 중단과 결과 요약. [피클 앱 설명](https://apps.apple.com/kr/app/id6795790129) |
| 피클의 주문·결제, 예약·예매·취소표 | 주문에는 판매처·총액을, 예약에는 일시·인원·취소 조건을 표시한다. 승인 뒤 금액이 오르면 변경분을 다시 보여준다. 실거래 완료는 공급자의 주문·예약 번호로 확인한다. [피클 결제 전 확인](https://pickle.com/help/tasks/confirm-before-payment?lang=ko) |
| 피클의 실시간 브라우저, 사용자의 직접 조작 | 현재 페이지와 진행 단계를 보여준다. 로그인·패스키·은행 확인 때 사용자에게 제어를 넘기고 완료 후 에이전트가 이어간다. [피클 이용약관](https://www.pickle.com/ko/terms-of-service) |
| 피클의 연락처·서비스 연결, 비서 간 약속 조율 | 서비스 연결·해제, 상대별 정보 공개 범위, 일정 후보와 전송·예약 결과가 필요하다. 피클은 연락처별 정보 공유 범위를 네 가지로 설명한다. [피클 공유 설정](https://pickle.com/help/privacy/sharing-settings) |
| 피클의 선제 제안, 뮤즈의 백그라운드 작업 | 맥에서 조건과 기한을 보관하고 실행 결과를 전달한다. 사용자가 앱을 닫은 뒤에도 추적하려면 작업 상태를 디스크에 보존해야 한다. [피클 앱 설명](https://apps.apple.com/kr/app/id6795790129) · [뮤즈 기능 안내](https://ai.meta.com/muse/) |
| 뮤즈의 이번만 허용·항상 허용·거부 | 쪽지는 등록한 로컬 도구마다 자동 실행·건별 승인·차단을 저장하고 철회할 수 있다. 외부 거래에는 가맹점·한도·만료 등 추가 조건이 필요하다. [뮤즈 권한 안내](https://ai.meta.com/muse/) |

피클의 자율성 설정은 2026년 11월 20일 업데이트에 추가됐다. 피클 측 서면 인터뷰를 실은 이데일리는 세 단계의 이름을 ‘최소·중간·최고’로 소개한다. 중간 단계에서는 이메일 확인을 자동으로 진행하고, 전화 발신이나 결제에는 사전 승인을 받는다고 설명한다. 최소·최고 단계의 작업별 예외는 이번에 확인한 자료에서 특정할 수 없었다. 쪽지의 현재 버전에는 이 전역 설정이 없고 도구별 차단·건별 승인·자동 실행 규칙이 적용된다. [피클 측 인터뷰와 업데이트 설명](https://www2.edaily.co.kr/News/Read?mediaCodeNo=257&newsId=02341926645649328)

## 구현 위치

| 구성 | 책임 |
| --- | --- |
| [SwiftUI 화면](../app/iOS/Sources/ContentView.swift) · [아이폰 스타일](../app/iOS/Sources/Design.swift) | 메뉴, 탭, 입력, 승인 카드, 포커스와 화면 전환 |
| [Electron 화면](../app/desktop/ui/) | 맥 창의 대화 배치, 키보드 조작, 카드와 메뉴 |
| [채팅 라이브러리](../src/index.ts) | 모델 실행, 조회 도구와 승인 대상 도구 등록, 승인 뒤 실행 재개 |
| [맥 서비스](../app/mac/) | 기기 연결, 대화 상태, 승인 처리, SQLite 메모 저장 |

기능을 추가할 때는 모델이 제안한 작업을 맥 서비스가 보관하고, 두 앱은 같은 작업 내용을 표시한다. 예를 들어 예약 실행기는 예약 후보·확정 조건·최종 결과를 반환해야 한다. 그래야 아이폰에서 승인한 후 맥에서 같은 예약 결과를 확인할 수 있다.

## 웹과 Electron에 적용한 오픈소스

2026년 11월 29일에 GitHub의 별 수와 최근 푸시, 각 프로젝트의 공식 사용법을 확인했다. 이 프로젝트의 웹 UI는 일반 DOM에 붙이며 Electron은 오프라인에서도 실행된다.

| 후보 | GitHub 별 | 적용 판단 |
| --- | ---: | --- |
| [Lucide](https://github.com/lucide-icons/lucide) | 26,082 | 사이드바, 메뉴와 입력창에 쓰는 벡터 아이콘 8개를 선택했다. 작은 창과 고배율 디스플레이에서도 같은 선 굵기를 유지한다. |
| [Motion](https://github.com/motiondivision/motion) | 35,791 | 프레임워크 독립형 `motion/mini`를 사용한다. 새 말풍선·승인 카드·읽음·탭 전환에만 짧게 적용한다. |
| [AutoAnimate](https://github.com/formkit/auto-animate) | 13,982 | 자식 요소 추가·삭제·이동을 관찰하는 방식이다. 이 채팅은 저장된 기록 복원과 실제 새 답변에 서로 다른 동작이 필요해 표시 시점을 직접 제어했다. |
| [Radix Primitives](https://github.com/radix-ui/primitives) | 19,645 | React용 접근성 컴포넌트다. 공통 위젯은 일반 웹·Electron·React에서 같은 DOM 모듈을 사용한다. |

Lucide 1.84.0은 11월 29일, Motion 14.14.0은 11월 13일 npm에 게시된 버전이다. 두 패키지에서 실제 쓰는 코드만 묶은 ES 모듈은 10,177바이트, gzip 4,032바이트다. 브라우저는 배포 파일을 그대로 읽으며 CDN이나 아이콘 폰트를 요청하지 않는다. 버전을 올린 뒤 저장소에서 `npm run build:chat-visuals`를 실행하면 모듈과 라이선스가 함께 갱신된다. CI가 배포 파일의 재현성을 검사한다. [Lucide 사용법](https://github.com/lucide-icons/lucide/blob/main/docs/guide/lucide/getting-started.md) · [Motion mini 사용법](https://motion.dev/docs/animate) · [선택한 코드와 빌드 설정](../scripts/build-chat-visuals.mjs)

짧은 승인 카드는 내용 폭에 맞춘다. 승인과 거절은 각각 최소 44px(웹·맥) 또는 44pt(아이폰) 높이로 누를 수 있고, 아이폰에서 글자를 키우면 버튼이 다음 줄에 들어간다. 브라우저 인계에서는 먼저 누를 ‘브라우저 열기’를 강조한다. [맥 승인 화면](desktop-approval.png) · [아이폰 승인 화면](approval-preview.png) · [시뮬레이터 검증 기록](https://github.com/benny1020/personal-chat-agent/actions/runs/46260304601)

## 읽음과 답장 모션

피클 숙소 예약 클립의 처음 5초를 0.25초 간격으로 살펴보면 사용자의 요청은 오른쪽, 답변과 이어지는 브라우저 카드는 왼쪽에 나타난다. 이 구간에서 읽음 문구의 정확한 위치나 점의 주기를 식별하기는 어렵다. 뮤즈 쇼핑 클립의 약 11~13초에는 왼쪽 회색 캡슐의 점 세 개가 차례로 위로 움직인 뒤 답변이 들어온다. 원본 30fps 일부 프레임에서 점 중심의 높이 차는 약 9~10 영상 픽셀이었다. 두 제품의 비공개 모션 값은 확인되지 않았다. [피클 예약 영상](https://d3h202kifjtcwm.cloudfront.net/landing/pickle-com/2026-11-14-01/videos/intro_phone_booking-300.webm) · [뮤즈 쇼핑 영상](https://about.fb.com/wp-content/uploads/2026/09/Muse_Shopping.mp4)

쪽지는 가장 최근에 보낸 말풍선 아래에 전송 상태 하나를 표시한다. 맥이 저장하면 ‘전송됨’, 모델의 응답 시작 신호를 받으면 ‘읽음’으로 전환한다. 첫 텍스트가 도착하면 바로 점을 치우고 문장을 보여준다. 도구 실행 중에는 현재 작업 문구를 보여주고, 승인이 필요하면 승인 카드가 이어진다. 응답을 늦추는 연출용 대기 시간은 없다.

아이폰은 SwiftUI의 `KeyframeAnimator`, 맥 Electron은 CSS `@keyframes`로 점 세 개만 움직인다. 지름 8, 최대 이동 5, 점 사이의 시간차 140ms, 한 주기 1.08초는 쪽지에서 정한 값이다. 시스템의 동작 줄이기를 켜면 고정된 세 점을 표시한다. 스크린 리더에는 ‘답장 작성 중’이라는 상태 하나를 노출한다. 점의 위치·밝기는 레이아웃 크기에 영향을 주지 않는다. [Apple 키프레임 애니메이션](https://developer.apple.com/documentation/swiftui/keyframeanimator) · [Apple 동작 줄이기](https://developer.apple.com/documentation/swiftui/environmentvalues/accessibilityreducemotion) · [웹 애니메이션 성능](https://web.dev/articles/animations-guide) · [W3C 상태 메시지](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22)

## 한글과 글자 크기

피클의 예약 영상은 한국어 본문을 보통 굵기로, 보조 문구를 더 작게 표시한다. 뮤즈의 영문 쇼핑 영상도 대화 본문과 상품명 굵기에 차이를 둔다. 두 회사가 쓰는 정확한 폰트 파일·포인트 크기는 공개 영상에서 식별하기 어렵다. 아래 값은 쪽지에서 정하고 측정한 값이다. [피클 예약 영상](https://d3h202kifjtcwm.cloudfront.net/landing/pickle-com/2026-11-14-01/videos/intro_phone_booking-300.webm) · [뮤즈 쇼핑 영상](https://about.fb.com/wp-content/uploads/2026/09/Muse_Shopping.mp4)

| 화면 | 대화 본문·입력창 | 읽음 |
| --- | --- | --- |
| macOS Electron · 웹 기본값 | 1rem, 행간 1.5배. 맥 패키지 실측 16px / 24px | 0.75rem. 맥 실측 12px |
| iOS SwiftUI | 시스템 `.callout`, 기본 16pt. 추가 줄 간격은 기본 2pt이고 글자 크기 설정에 따라 확대 | 시스템 `.caption`, 기본 12pt |

맥 패키지에서 한글과 영문·숫자가 섞인 문장을 렌더링한 뒤 실제 글리프에 쓰인 폰트를 조사했다. 한글은 Apple SD Gothic Neo Regular, 영문·숫자는 San Francisco Regular였다. iPhone 시뮬레이터의 Core Text도 한글에 Apple SD Gothic Neo, 시스템 본문에 SF를 선택했다. 큰 손쉬운 사용 크기로 다시 실행해 ‘읽음’의 실제 높이가 커지는 것을 검증했다. 웹의 한글 문장은 어절 단위로 줄을 바꾸며 긴 URL이나 한 덩어리로 붙인 글자는 말풍선 폭에 맞춰 나뉜다. 다른 운영체제에서는 해당 기기의 시스템 글꼴을 따른다. [Apple 시스템 글꼴](https://developer.apple.com/fonts/) · [Apple 타이포그래피](https://developer.apple.com/design/human-interface-guidelines/typography) · [W3C 한국어 조판 요구 사항](https://www.w3.org/TR/klreq/) · [iPhone 글자 확대 검증](https://github.com/benny1020/personal-chat-agent/actions/runs/46257246586)
