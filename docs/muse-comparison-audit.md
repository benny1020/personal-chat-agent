# Muse 비교 감사 — 루프리(roopre)

감사 기준은 Muse의 **관찰 가능한 동작과 계약**이다. Muse 내부 코드, 모델,
정확한 색상·모션 값은 공개되지 않았으므로 접근할 수 없고, 글자·픽셀 단위
동일성은 이 감사에서 주장하지 않는다. 근거는 이 저장소의 코드와 문서다.

판정 기준:

- **같음** — 사용자가 보는 계약이 본질적으로 같다. 내부 구현과 세부 수치는 다를 수 있다.
- **부분** — 비슷한 기능이 있으나 범위, 형태, 검증 수준 중 하나 이상이 다르다.
- **없음** — 대응하는 사용자 경험이 없다. 다른 기능으로 흉내 낼 수 있어도 없음으로 적는다.

## 요약

| 판정 | 개수 |
| --- | ---: |
| 같음 | 3 |
| 부분 | 28 |
| 없음 | 5 |
| 합계 | 36 |

루프리는 채팅, 승인, 별도 PC 브라우저, 보관함, 예약 작업처럼 개인 에이전트의
뼈대는 이미 갖췄다. 격차는 주로 **모델이 만드는 선택지, 신호 기반 선제 제안의
입력 범위, 커넥터 폭, 산출물(아티팩트) 종류, 실기기·실계정 검증**에 있다.

## 화면

루프리 화면은 네 탭으로 나뉜다. 아이폰은 대화·둘러보기·보관함·내 비서
(`app/iOS/Sources/ContentView.swift`), 맥 Electron도 같은 네 탭을 좁은 왼쪽
아이콘 바와 중앙 프로필로 보여준다(`app/desktop/ui/index.html`,
`app/desktop/ui/ui.js`). 웹 임베드는 채팅만 제공한다
(`packages/chat-client/ui/`). Muse의 메인 채팅, 피드, 아이디어, 목표,
라이브러리, 사이드 채팅이 각각 독립 표면인 것과 달리, 루프리는 피드·아이디어·
목표·문서가 둘러보기와 보관함 안에 접혀 있다.

## 시나리오 대조

| # | 시나리오 | 판정 | 근거와 차이 |
| --- | --- | --- | --- |
| 1 | 온보딩·이름 정하기 | 부분 | 첫 화면 환영 문구와 예시 하나(`app/desktop/ui/index.html`, `app/iOS/Sources/ContentView.swift`), 비서의 방에서 이름 변경(`app/iOS/Sources/PersonalPanel.swift`)은 있다. 첫 실행에서 이름을 정하고 커넥터를 연결하고 팁 투어를 받는 흐름은 없다. |
| 2 | 채팅 말풍선·읽음·타이핑·스트리밍 | 같음 | 전송됨→읽음, 세 점 타이핑, 부분 텍스트 스트리밍, 활동 문구가 있다(`packages/chat-client/ui/transcript.js`, `packages/chat-swiftui/Sources/AgentChatUI/Transcript.swift`, `docs/design.md`). |
| 3 | 본문 렌더링 | 부분 | 확정된 비서 답변은 Markdown으로 렌더링된다. 웹·맥은 제목·목록·표·인용·코드 블록·강조·안전한 링크를 원문 HTML 삽입 없이 DOM으로 만들고(`packages/chat-client/ui/markdown.js`, 골든 테스트 `test/markdown.test.mjs`), 아이폰은 인라인 Markdown까지만 된다(`packages/chat-swiftui/Sources/AgentChatUI/Transcript.swift`, Swift 컴파일러가 없어 빌드 미검증). 코드 구문 강조·수식·위젯 렌더링은 없다. |
| 4 | 선택지 옵션 버튼 | 부분 | 모델이 답 끝에 `[[options: A | B]]`를 붙이면 웹·맥·아이폰에서 점선 알약 버튼으로 렌더링되고 탭하면 그 문장이 전송된다(`packages/chat-client/ui/transcript.js`, `packages/chat-swiftui/Sources/AgentChatUI/Transcript.swift`). Muse의 네이티브 선택지 계약과 달리 마커 규약에 의존한다. |
| 5 | 승인 카드 | 같음 | 도구 이름·조건·미리보기·승인/거절, 건별 승인·자동 실행·차단 모드가 있다(`app/desktop/ui/ui.js`, `app/iOS/Sources/ContentView.swift`, `packages/chat-core/src/index.ts`). 단, 재시작하면 대기 승인이 만료된다(`README.md`). |
| 6 | 보안 로그인 카드와 브라우저 인계 | 부분 | 보안 입력 카드 대신 아이폰에서 맥 브라우저를 직접 조작하는 인계가 있고, 로그인 인계 상태 흐름(시작 안내·최대 2시간 대기 표시·약 12분 뒤 재알림 1회·만료 시 창 닫기와 다시 시작 제안·같은 화면 재개 확인·취소 시 하루 재제안 억제)이 배선됐다(`app/mac/login-handoff.mjs`, `app/mac/service.mjs`, 골든 테스트 `test/login-handoff.test.mjs`). 인계 상태에는 사이트 origin과 시각만 남고 경로·쿼리·자격증명은 저장하지 않는다. 비밀번호 원문 저장과 기기 간 동기화는 제공하지 않으며(`docs/personal-assistant.md`), 실사이트 로그인 재개는 아직 검증 전이다. |
| 7 | 별도 PC 브라우저 작업 | 부분 | 맥 호스트의 전용 Chrome 샌드박스가 폼을 채우고 접수번호를 돌려준다(`app/mac/browser-sandbox.mjs`, `app/mac/service.mjs`). 클라우드 전용 컴퓨터가 아니라 본인 맥이 켜져 있어야 하고, 열 수 있는 주소는 사용자 링크와 등록 주소로 제한된다. |
| 8 | 먼저 제안·프로액티브 | 부분 | 신호→후보→점수/필터→전달 결정→피드백 게이트, 조용한 시간, 중복 방지, 만료가 있다(`app/mac/proactive.mjs`, `app/mac/feed.mjs`). 후보 출처는 목표 피드에 더해 답장할 메일·준비 필요한 일정·하루 넘은 미완료 요청까지 넓어졌고, 수집기가 출처를 모아 한 번에 최대 1개만 보내게 경쟁시킨다(골든 테스트 `test/proactive-signals.test.mjs`). Gmail 안읽음 메일·24시간 내 일정·하루 넘은 미완료 작업을 15분마다 폴링해 변환기에 넣는 라이브 배선이 있고(`app/mac/proactive-live.mjs`, `app/mac/google-tools.mjs`의 `googleProactiveSignals`, 골든 테스트 `test/proactive-live.test.mjs`), 전달된 제안은 idea로 보관돼 맥 UI의 해보기/괜찮아요 버튼이 피드백 게이트로 환류한다. 답장 필요·준비 필요 판정은 키워드 휴리스틱이라 모델 판단보다 거칠고, 실계정 폴링은 아직 검증 전이다. |
| 9 | 피드 | 부분 | 선호 문구와 시각을 정해 하루 한 번 제안을 받는다(`app/desktop/ui/ui.js`, `app/iOS/Sources/LibraryPanel.swift`). 편집 가능한 피드 프롬프트, 단위별 재생성·삭제, 출처 표시는 없다. |
| 10 | 아이디어 | 부분 | 제안이 `idea` 항목으로 보관되고 최근 3개가 보인다(`app/mac/organizer.mjs`). 수락해서 실행으로 넘기거나 거절해 학습하는 생명주기는 없다. |
| 11 | 목표 | 부분 | 목표 항목, 완료 토글, 피드 후보 출처가 된다(`app/mac/organizer.mjs`, `app/iOS/Sources/LibraryPanel.swift`). 목표별 작업 공간, 진행 기록, 브리핑은 없다. |
| 12 | 라이브러리·문서 | 부분 | 보관함에 메모·문서·목표·제안·확인증·PDF·이미지·장소가 있고 내보내기가 된다(`app/desktop/ui/ui.js`, `app/mac/documents.mjs`). 문서(Markdown)·덱(`---` 슬라이드)·시트(CSV)·웹 페이지(HTML 조각) 아티팩트를 만들고 버전 확인 후 수정하고 독립 HTML·CSV·Markdown으로 내보내고 만료·취소 가능한 공유 링크를 주는 흐름이 있다(`app/mac/artifacts.mjs`, 골든 테스트 `test/artifacts.test.mjs`). 웹 아티팩트는 스크립트를 제거한 정적 페이지라 Muse의 실행형 웹 앱과 다르고, PPTX·XLSX 같은 바이너리 산출물과 클라우드 공유 호스팅은 없다(공유 링크는 본인 맥 호스트가 켜져 있어야 열린다). |
| 13 | 메모리 | 부분 | 메모 저장·검색·수정·삭제, Google에서 파생한 기억 삭제가 있고(`app/mac/service.mjs`, `app/mac/store.mjs`), 핵심 기억이 Markdown 파일로 분리됐다: `MEMORY.md`(Facts/Preferences/Commitments)·`USER.md`·`SOUL.md`·`IDENTITY.md`·`AGENTS.md` 템플릿을 한 번만 만들고 사용자 수정을 덮지 않으며, 날짜별 노트와 사람·그룹 페이지+인덱스, 중복 방지·교체(supersedes)·삭제, 자격증명 형태 거부, 파일:줄 키워드 검색, 핵심 파일+인덱스 상위만 데이터로 울타리 쳐 상주시키는 맥락 조립이 있다(`app/mac/memory-files.mjs`, 골든 테스트 `test/memory-files.test.mjs`). 서비스에 `memoryDir`를 주면 `memory_remember`/`memory_search`/`memory_forget`(삭제는 승인 필수) 도구가 배선되고 시작 시 데이터 폴더 아래 `memory-home`을 쓴다. 배경 합성(일일 노트→핵심 승격), 의미 검색, 대화 압축 복원은 아직 없다. |
| 14 | 아바타 꾸미기 | 부분 | 이름·색·형태(씨앗·토끼·여우)와 비서의 방이 있다(`app/iOS/Sources/PersonalPanel.swift`, `app/mac/room.mjs`). 사진 기반 생성, 선글라스 같은 편집, 공유 카드는 없다. |
| 15 | 아침 브리핑·스케줄 | 부분 | 정시 알림, 페이지 감시, 예약 실행, 피드 시각, 장소 날씨가 있고, 날씨·오늘 작업·진행 중 목표를 한 메시지로 묶는 브리핑 작성기가 있다(`app/mac/briefing.mjs`, 골든 테스트 `test/briefing.test.mjs`). 정해진 시각에 자동 전달하는 배선과 반복 규칙 편집 화면은 없다. |
| 16 | 습관 끊기 넛지 | 부분 | 습관→트리거→대체 행동→트리거 시각을 차례로 묻고, 트리거 30분 전에 선택지 버튼이 붙은 넛지를 프로액티브 게이트로 보내는 전용 흐름이 있다(`app/mac/habit-nudge.mjs`, 골든 테스트 `test/habit-nudge.test.mjs`). 사용자가 정한 시각이라 조용한 시간에도 보내고 하루 한 번으로 제한된다. 아직 예약 작업·채팅 UI에 자동 배선되지는 않았다. |
| 17 | 백그라운드 작업 핸드오프 | 부분 | 작업 큐, 감시, 상태 문구와 알림, 재시작 복구가 있다(`app/mac/watches.mjs`, `app/mac/background.mjs`, `app/mac/organizer.mjs`). 서버→Mac 트리거 계약(아웃바운드 상시 연결 등록, 비동기 실행 요청 202 접수, `run_id` 멱등, 오프라인 큐의 대기 중/놓쳤음 구분, 승인 일시정지·재개·만료, 지수 백오프 재연결, 하트비트와 폴링 구분, 스트리밍 이벤트 9종 고정, 승인 카드 위험 등급·만료 시각 강제)이 전송 방식과 분리된 계약 모듈로 구현됐다(`app/mac/host-link.mjs`, 골든 테스트 `test/host-link.test.mjs`). 다만 분리된 서버가 아직 없어 실제 웹소켓 배선과 병렬 서브에이전트 조사·결과 핸드오프는 없다. Mac이 꺼지면 스케줄까지 멈추는 현재 구조는 그대로다. |
| 18 | 커넥터 | 부분 | Gmail·Drive·Calendar(`app/mac/google-tools.mjs`), Square 주문·예약·결제(`app/mac/square-tools.mjs`), 비서 간 연락(`app/mac/peers.mjs`)이 있다. 스킬·커넥터 점진 공개가 있다: `custom-skills/<id>/SKILL.md`·`custom-connectors/<id>/CONNECTOR.md`의 이름·한 줄 설명만 상주 맥락에 올리고, 본문은 `skill_search`로 찾은 뒤 `skill_read`로 맞을 때만 불러오며, 목록·검색 결과에 본문이 새지 않는 경계를 골든 테스트로 고정했다(`app/mac/skills.mjs`, `test/skills.test.mjs`, 첫 스킬·커넥터 틀 포함). 다만 GitHub·Instagram·Spotify 같은 넓은 카탈로그와 원클릭 연결 화면은 없고, Google은 직접 OAuth 앱 등록이 필요하다. 스킬 본문은 작업 지침일 뿐 승인·안전 규칙을 바꾸지 못한다. |
| 19 | 결제·승인 | 부분 | 건별 승인, 등록 매장 예산 위임, 웹 체크아웃 견적 재확인이 있다(`app/mac/organizer.mjs`, `app/mac/web-checkout.mjs`). 일반 지갑 결제와 임의 상점 체크아웃은 없다. |
| 20 | 음성 | 부분 | 아이폰 한국어 음성 인식과 답변 낭독, 연속 대화가 있다(`app/iOS/Sources/PersonalPanel.swift`). 맥·웹에는 없고, 말하는 도중 끼어드는 실시간 음성이 아니며 실기기 검증 전이다(`docs/personal-assistant.md`). |
| 21 | 사이드 채팅·그룹 | 부분 | 대화 공간 분리와 비서 간 시간 조율·방 방문이 있다(`app/mac/organizer.mjs`, `app/mac/peers.mjs`, `app/mac/room.mjs`). 주제별 사이드 채팅의 독립 메모리와 사람 그룹 채팅은 없다. |
| 22 | 알림 | 부분 | APNs 발송 코드와 토큰 등록이 있다(`app/mac/notifications.mjs`, `app/iOS/Sources/ContentView.swift`). 서명과 APNs 키가 필요하고 실기기 배달은 검증 전이다. |
| 23 | 색감 | 부분 | 따뜻한 중립 캔버스와 카라멜 액션으로 색 언어를 맞췄고 웹·맥은 다크 모드 토큰이 있다(`app/desktop/ui/ui.css`, `packages/chat-client/ui/chat.css`). 아이폰은 팔레트를 맥 토큰과 맞췄으나(`app/iOS/Sources/Design.swift`) 아직 라이트 모드 고정이다(`preferredColorScheme(.light)`). Muse 정확한 색상값은 알 수 없다. |
| 24 | 애니메이션·움직임 줄이기 | 같음 | 메시지·승인 카드 등장, 타이핑 점, 탭 전환이 있고 움직임 줄이기를 존중한다(`packages/chat-client/ui/presentation.js`, `packages/chat-client/ui/chat.css`, `app/iOS/Sources/ContentView.swift`). 지속 시간과 곡선 수치는 루프리 값이다. |
| 25 | 플랫폼 | 부분 | iOS SwiftUI, 맥 Electron, 웹 임베드가 있다. Android가 없고, 맥 호스트와 개인 VPN·연결 키 설정이 필요하다(`README.md`). |
| 26 | 모델·답변 동일성 | 없음 | 모델이 다르다(ChatGPT 구독 또는 호환 API, `app/mac/chatgpt-model.mjs`, `app/mac/api-model.mjs`). 같은 질문에 글자 단위로 같은 답은 보장할 수 없다. |
| 27 | 첨부·미디어 | 부분 | PDF·PNG·JPEG를 보관함에 가져오고 브라우저 캡처를 본다(`app/iOS/Sources/Notebook.swift`, `app/desktop/ui/ui.js`). 채팅 입력창 첨부와 이미지·영상 생성은 없다. |
| 28 | 검색·조사 | 부분 | 브라우저로 사용자 링크와 등록 주소를 읽고 장소 날씨를 조회한다(`app/mac/browser-sandbox.mjs`, `app/mac/places.mjs`). 일반 웹 검색 도구(`web_search`)가 검색어만 DuckDuckGo에 보내 번호 붙은 결과·도메인·스니펫과 고정 형식 출처 목록을 돌려주고, 시스템 지시가 근거 문장 뒤 [번호] 인용과 출처 목록 첨부를 요구한다(`app/mac/web-search.mjs`, 골든 테스트 `test/web-search.test.mjs`, 실검색으로 결과 파싱 확인). 뉴스·스포츠·날씨 같은 전용 버티컬, 페이지 본문 읽기, 인용의 UI 렌더링(링크 카드)은 아직 없다. |

| 29 | 쇼핑·주문 | 부분 | Square 등록 상품 주문과 웹 체크아웃 견적 재확인이 있다(`app/mac/square-tools.mjs`, `app/mac/web-checkout.mjs`). 일반 쇼핑 검색·비교·장바구니 위젯은 없다. |
| 30 | 여행·예약 | 부분 | 브라우저 예약 폼 제출과 접수번호 보관이 있다(`app/mac/browser-sandbox.mjs`). 항공·호텔 검색, 일정표 아티팩트, 운항 상태 추적은 없다. |
| 31 | 음악·미디어 재생 | 없음 | 음악 검색·플레이리스트·재생 제어가 없다. |
| 32 | 건강·기기 데이터 | 없음 | 건강 지표, 수면, 운동 기록 연동이 없다. |
| 33 | 전화·문자 | 없음 | 전화 대행은 범위에서 제외됐고(`docs/personal-assistant.md`) 문자 발송도 없다. |
| 34 | 홈 제어·카메라 | 없음 | 스마트홈 기기 제어와 카메라 이벤트 확인이 없다. |
| 35 | 설정·권한 관리 | 부분 | 도구별 차단·건별 승인·자동 실행, 예산 위임 철회, 사이트 세션 삭제가 있다(`app/mac/service.mjs`, `app/mac/organizer.mjs`). 커넥터별 연결 해제 화면과 데이터 내보내기는 없다. |
| 36 | 피드백·도움말 | 없음 | 앱 안에서 피드백을 보내거나 기능 요청을 접수하는 흐름이 없다. |

## 검증 수준에 대한 주의

문서 스스로 밝히듯 여러 항목은 모의 전송, 테스트 사이트, 시뮬레이터로
검증됐다. 실계정 메일 발송, 실가맹점 결제, 실기기 알림과 음성, 상용
사이트 예약 확정은 아직 검증 전이다(`docs/personal-assistant.md`).
따라서 위 판정은 "코드가 있다"는 뜻이지 "실서비스에서 같은 결과가
확인됐다"는 뜻이 아니다.

## 우선순위 높은 보완 항목 5개

1. **프로액티브 실계정 검증과 판정 고도화** — 폴링·전달·피드백 환류는
   배선됐으니, 실 Gmail·Calendar 계정으로 확인하고 답장 필요·준비 필요
   판정을 키워드 휴리스틱에서 모델 판단으로 올리기.
2. **아이폰 다크 모드와 블록 Markdown** — 라이트 고정
   (`preferredColorScheme(.light)`)을 해제하고, 표·코드 블록 렌더링을
   웹·맥 수준으로 맞추기.
3. **온보딩과 검색 고도화** — 첫 실행에서 이름 정하기·커넥터 연결·팁 투어를
   받는 흐름, 웹 검색 결과 페이지 본문 읽기와 인용 링크 카드 UI.
4. **실기기·실계정 검증** — APNs 배달, 음성, Google 실계정, 상용 사이트
   로그인 인계를 실제로 확인하고 결과를 문서에 기록.
5. **아티팩트 고도화** — 실행형 웹 아티팩트(샌드박스 iframe), PPTX·XLSX
   바이너리 내보내기, 아이폰 아티팩트 렌더링(현재는 내용 미리보기).
