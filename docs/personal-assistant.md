# 맥 미니에서 쓰는 개인 비서

2026년 11월 29일 기준. 아이폰이나 Electron에서 일을 맡기면 맥의 호스트가 계정 도구와 전용 Chrome을 실행한다. 모델 추론은 선택한 ChatGPT 계정이나 직접 설정한 모델 API에서 수행한다. 전화 대행은 이번 범위에서 제외했다. 비교 기준이 된 피클과 Meta Muse의 시연 10편, 장면별 시각, 공식 설명은 [영상 조사](video-review.md)에 있다.

## 무엇을 어디까지 확인했나

| 하고 싶은 일 | 루프리에서 이어지는 동작 | 확인한 범위와 필요한 조건 |
| --- | --- | --- |
| 아이폰에서 예약하고 로그인하기 | 시간·인원을 고르고 승인한다. 로그인이 필요하면 채팅 안에서 맥의 같은 탭에 직접 입력한다. 완료하면 비서가 사이트 결과를 읽고 접수번호를 보관한다. | 실제 Chrome과 아이폰 시뮬레이터에서 테스트 사이트의 예약과 제어권 반환을 확인했다. 국립현대미술관 서울관 공식 전시예약 페이지의 제목과 예약 탐색 항목도 실사이트에서 읽었다. 좌석 확보·제출은 하지 않았다. 개별 상용 사이트의 앱 전환, 패스키, 본인인증은 기기와 업체마다 다르다. |
| 상품을 골라 주문하기 | 연결한 Square 판매자의 등록 상품을 찾아 수량을 정하고 주문을 만든다. 주문 ID로 견적·결제·배송 상태를 조회한다. 미결제 주문 취소와 결제 후 부분 환불 신청을 구분한다. 결제·환불 ID로 처리 상태를 다시 확인할 수 있다. | Square 요청 형식과 응답 처리를 로컬 모의 전송으로 시험했다. 실제 판매자 토큰이 필요하다. 일반 구매자 계정만으로 다른 판매자의 주문 시스템을 사용할 수는 없다. |
| 비용을 맡기기 | 일회 결제는 상품·판매처·합계를 확인한다. 소유자가 특정 Square 매장에 건별 한도·총 예산·만료일을 설정하면 그 범위 안에서 자동 결제가 가능하다. 설정에서 즉시 중지할 수 있다. | 가격 변경, 변조된 견적, 한도 초과, 동일 주문의 반복, 위임 철회를 시험했다. 승인 금액은 최소 통화 단위다. 원화는 원, 미화는 센트로 입력한다. |
| 웹 매장의 저장된 결제수단 사용하기 | 등록한 최종 결제 페이지에서 주문번호·품목·합계를 읽고 승인을 받는다. 조건을 다시 읽어 같은 주문을 한 번만 제출한다. 인증 단계는 직접 조작으로 넘긴다. | 원화 테스트 매장을 실제 Chrome에서 검증했다. 상용 매장에는 해당 화면 주소와 요소 설정이 필요하다. 일반 브라우저 조작은 업체별 거래 한도와 가격 대사를 제공하지 않는다. |
| 예약처 API 사용하기 | Square 서비스와 빈 시간을 찾고 예약·조회·취소한다. 취소 직전 고객·매장·시각·버전을 다시 확인한다. | 연동 계약 테스트를 통과했다. 실제 Square 테스트 가맹점이나 운영 가맹점에서 발급된 예약번호는 아직 없다. 네이버 예약·쿠팡 전용 연동도 별도다. |
| 메일로 받은 PDF를 처리하기 | Gmail에서 메일과 첨부를 찾고 PDF를 보관한다. 필드 이름을 읽어 작성본을 만들고, 원본과 나란히 미리 보거나 내려받는다. 수신자·제목·본문·첨부를 확인한 뒤 보낸다. | 한국어 PDF 필드 쓰기와 원본 보존을 실파일로 검증했다. 메일 가져오기·발송은 모의 Gmail 전송으로 검증했다. 텍스트·체크박스·드롭다운이 있는 PDF 양식을 지원한다. 스캔본 OCR·전자서명은 별도다. |
| 메일·드라이브·일정 연결하기 | Gmail 읽기·보내기·같은 대화에 회신, Drive 검색·첨부, 일정 조회·추가·수정·취소와 참석자 초대를 지원한다. Drive 파일명·버전이 바뀌면 첨부를 중지한다. | 맥에서 Google OAuth에 동의해야 한다. 발송 결과는 Gmail 메시지 ID, 일정은 이벤트 ID로 보관한다. 수신자의 열람 여부는 확인하지 않는다. |
| 일이 생겼을 때 비서가 먼저 행동하기 | 정시 알림, 페이지 문구 감시, 미리 승인한 계정 작업 한 건을 맥 작업 큐에 맡긴다. 실행 예정·완료·만료·불확실 상태와 취소 버튼을 보관함에서 본다. APNs를 설정하면 아이폰으로 알린다. | SQLite 재시작 테스트로 이미 전송 중이던 쓰기가 반복되지 않음을 확인했다. 실기기 알림은 서명과 APNs 키가 필요하다. 맥이 잠들거나 꺼진 동안에는 실행이 늦어진다. |
| 다른 사람과 시간 맞추기 | 양쪽이 비서를 연결하고 연락처별로 가능한 시간을 정한다. 상대에게 제목과 후보 시각을 전달해 맞는 시간을 고른다. 같은 대화 ID로 후속 메시지도 보낼 수 있다. | 별도 인증 키를 쓰는 두 로컬 비서로 조율을 검증했다. 상대가 공개한 시간만 사용하고 한 번 확정한 시간을 다른 연락처에서 중복 선택할 수 없게 한다. 피클 친구망·메신저 개인 DM과 호환되지 않는다. |
| 주말 계획과 추천 | 대화 공간별로 목표·문서·제안·장소·PDF와 PNG·JPEG 이미지를 보관한다. 제안 시각을 맥 현지 시각으로 정해 하루 한 번 진행 중 목표에 맞는 제안을 받는다. 좌표를 정하면 날씨를 조회하고 아이폰 지도에서 장소를 연다. | 서울 도심의 공개 좌표로 Open-Meteo 7일 예보 응답을 확인했다. 하루 제안은 맥이 켜져 있고 실제 모델이 연결되어야 생성된다. 위치 권한이나 실시간 연락처 위치 공유는 필요하지 않다. |
| 비서와 말하고 꾸미기 | 아이폰에서 ‘대화 도구 → 음성으로 대화’를 열어 한국어로 입력하고 최근 답변을 듣는다. 연속 대화를 켜면 말을 마칠 때 보내고, 답변 낭독 뒤 다시 듣는다. 도구 승인이 필요하면 기존 승인 카드로 돌아온다. 기본 대화에는 버튼을 추가하지 않았다. ‘비서의 방’에서 이름·색을 정하고 씨앗·토끼·여우를 컬렉션에 담아 고를 수 있다. 아이폰에서는 3D 캐릭터를 돌려 보고, 허용한 친구와 같은 방에 모습을 표시한다. | iOS는 기기 내 한국어 음성 인식과 마이크 동의가 필요하다. 녹음과 낭독은 실기기 검증 전이다. 데스크톱은 같은 프로필의 이미지와 색을 표시한다. 공개 월드와 실시간 위치 공유는 제공하지 않는다. 음성은 발화와 낭독을 번갈아 처리하며, 상대가 말하는 도중 끼어드는 실시간 음성 모델과는 차이가 있다. |

## ChatGPT 구독으로 시작하기

OpenAI는 로컬 호스팅용 로그인 절차를 공개하며, 비공개 클라이언트의 구독 사용은 일부에 제공한다고 안내한다. 루프리에는 로그인과 모델 호출을 구현했다. 루프리와 본인 계정 조합의 사용 가능 여부는 동의 후 첫 모델 응답이 완료되어야 확인된다. [OpenAI 적용 대상](https://developers.openai.com/siwc/quickstart) · [로컬 호스팅 안내](https://developers.openai.com/siwc/token-sharing-open-source)

맥에 Node.js 24 이상과 Chrome을 준비한다. 명령은 저장소 루트에서 실행한다.

~~~sh
npm ci
npm run chatgpt:connect
npm run sandbox
~~~

로그인 창에서 **루프리**가 내 ChatGPT 플랜을 사용하도록 동의한다. 현재 Codex나 ChatGPT 앱에 로그인되어 있어도 루프리의 권한은 별도로 승인한다. 이 앱 전용 호스트 ID, PKCE, state, nonce를 사용한다. 발급된 클라이언트·서명된 ID 토큰·계정·사용 권한을 검증한 뒤, 맥의 사용자 전용 파일에 회전하는 갱신 토큰을 보관한다. 아이폰은 맥 연결 키만 받는다. [OpenAI 등록 및 로그인](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) · [토큰과 구독 세션](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)

구독 모델은 매 요청에 필요한 문맥과 로컬 도구 정의를 보내고 최종 스트림 완료를 기다린다. 계정별 모델 목록은 `npm run chatgpt:models`로 확인하고 `OPENAI_MODEL`로 선택한다. 기본 모델은 `gpt-6.2-sol`이다. 연결을 끊을 때는 `npm run chatgpt:disconnect`를 실행한다. 등록된 계정의 요청이 거절되면 유료 API로 자동 전환하지 않는다. API 키 경로를 원하는 경우 `JJOKJI_MODEL_AUTH=api`, `OPENAI_API_KEY`, `OPENAI_MODEL`을 설정한다. 일부 Pro·Business 구독은 별도로 API 조직에 크레딧을 연결할 수 있다. [OpenAI 구독 모델과 스트리밍](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) · [지원 범위](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) · [API 크레딧](https://developers.openai.com/api/docs/guides/chatgpt-api-credits)

맥 앱은 `npm --prefix app/desktop ci` 후 `npm --prefix app/desktop start`로 연다. 아이폰에는 Xcode에서 자신의 개발 팀과 고유 번들 ID로 설치한다. 개인 VPN의 HTTPS 주소를 맥의 루프백 포트로 연결하고, 아이폰의 ‘내 비서 → 맥 연결하기’에 주소와 맥 연결 키를 입력한다. 실기기 설치에는 사용자의 서명이 필요하다. [Apple의 기기 실행 안내](https://developer.apple.com/documentation/xcode/running-your-app-in-simulator-or-on-a-device)

### 호환 API를 직접 연결하기

맥의 환경 변수 또는 `~/Library/Application Support/Jjokji/host.env`에서 `JJOKJI_MODEL_AUTH=api`, `OPENAI_API_KEY`, `OPENAI_MODEL`과 제공자의 `OPENAI_API_ENDPOINT`를 설정한다. 호스트를 다시 시작하면 새 연결이 적용된다. `npm run chat:api`도 같은 파일을 읽는다. 파일을 처음 직접 만들 때에는 맥 사용자만 읽고 쓸 수 있게 권한을 600으로 둔다.

| 제공받은 주소 | 설정 |
| --- | --- |
| 전체 Chat Completions 또는 Responses 주소 | `OPENAI_API_ENDPOINT=https://gateway.example.com/v1/chat/completions` 또는 `…/responses`. 경로로 형식을 판별한다. |
| 기본 주소 | `OPENAI_BASE_URL=http://127.0.0.1:8000/v1`와 `OPENAI_API_FORMAT=chat-completions`. 형식을 생략하면 기본은 `responses`다. |
| 별도 게이트웨이 경로 | `OPENAI_API_ENDPOINT=https://gateway.example.com/team/inference`와 공급자의 요청 형식을 `OPENAI_API_FORMAT`에 지정한다. |

`JJOKJI_MODEL_AUTH=chatgpt`는 구독 연결을, `api`는 API 키 연결을 선택한다. 모드를 생략하면 직접 지정한 API 주소·형식·인증 헤더를 우선한다. 이 설정이 없으면 저장된 구독 연결을 먼저 사용한다. 기본 인증은 Bearer이고, 키 원문을 다른 헤더에 실어야 하면 `OPENAI_API_KEY_HEADER`에 그 헤더 이름을 둔다. 공급자 인증 실패 시 그 오류로 종료한다. 아이폰과 맥 앱은 소유자의 맥 호스트 주소와 연결 키를 계속 사용한다.

### 맥이 로그인되어 있는 동안 계속 실행하기

`npm run sandbox:background`는 루프리 전용 사용자 LaunchAgent를 등록한다. 먼저 터미널에서 직접 시작한 루프리 서버를 끝내서 같은 포트를 비운다. 등록 후 맥 로그인과 서비스 비정상 종료 시 launchd가 다시 시작한다. Google·매장·알림 설정은 `~/Library/Application Support/Jjokji/host.env`에 둔다. 이 파일은 처음 만들 때 소유자만 읽고 쓸 수 있다. 설정을 바꾼 뒤에는 진행 중인 작업을 마치고 `npm run sandbox:stop`, `npm run sandbox:background` 순서로 다시 시작한다.

아이폰 연결 키는 맥의 사용자 전용 파일에 유지한다. `npm run pairing:show`는 소유자의 터미널에 키를 표시한다. launchd 로그에는 키를 출력하지 않는다. 저장소 경로에서 접근 오류가 나면 파일 권한과 macOS 폴더 접근 설정을 확인한다. 이번 검증은 plist 문법·호스트 재시작 시 키 보존까지이며, 사용자의 맥에 상시 서비스를 등록하지 않았다.

## 브라우저, 권한, 기억

- **제어권.** `POST /control`은 대기 중인 인계 ID와 소유자 키를 확인한다. 동시에 한 기기만 45초 단위로 제어권을 갱신한다. 오래된 화면을 터치하면 입력하지 않는다. 직접 입력한 요청과 개인용 JPEG를 채팅 기록·실행 로그에 쓰지 않는다. 아이폰이 비활성화되면 화면을 가린다. 반환 뒤 사이트가 공개하는 결과 페이지에는 이름이나 주문 내역이 다시 나올 수 있다.
- **로그인 유지.** 직접 조작 시 등록한 HTTPS 사이트의 로그인을 기억하도록 선택할 수 있다. 현재 호스트의 Secure 쿠키만 맥 Keychain의 키로 암호화해 보관한다. 다음 등록 사이트 방문 때 복원하고 설정에서 사이트별로 지운다. 앱이 비밀번호 원문을 저장하는 기능과 기기 간 비밀번호 동기화는 제공하지 않는다. 서버가 세션을 만료시키면 다시 로그인해야 한다.
- **권한.** 전역 세 단계와 도구별 차단·건별 승인·자동 실행을 함께 적용한다. 이미 차단한 도구는 전역 설정으로 살아나지 않는다. 외부 발송·취소·통상 결제는 승인 화면에 상대와 내용을 표시한다. 예산 위임은 소유자 설정에서만 만들며, 모델은 잔액을 늘릴 수 없다.
- **기억.** 소유자가 저장한 취향은 여러 공간에서 쓰고 대화·문서·PDF·목표·작업은 공간별로 관리한다. Google 도구에서 파생한 기록·문서 및 그 문맥을 통해 생성된 답변을 추적한다. ‘계정에서 가져온 기억’에서 관련 자료와 예약 작업을 지울 수 있다. 이미 전달한 편지나 외부 일정 삭제는 해당 서비스의 별도 작업이다.
- **프로세스 종료.** 맥을 재시작하면 대기 중이던 대화 승인은 만료된다. 실행 기록과 보관함에서 결과를 확인하고 필요한 작업을 다시 요청할 수 있다. 예약 큐는 디스크에서 복구한다. 진행 중이던 외부 쓰기는 ‘불확실’로 남기고 재전송하지 않는다. 결제 원장은 같은 주문의 재제출을 막는다. 화면 요청이 없는 작업 브라우저는 유휴 시간 후 닫힌다.

## 계정과 매장 설정

| 연결 | 맥의 설정 | 사용자가 확인할 부분 |
| --- | --- | --- |
| Google | Google Cloud에 Gmail·Drive·Calendar API를 켠 데스크톱 OAuth 앱을 등록한다. `JJOKJI_GOOGLE_CLIENT_ID`, `JJOKJI_GOOGLE_CLIENT_SECRET` 설정 후 `npm run google:connect`를 실행한다. | 브라우저에서 계정을 선택한다. 갱신 토큰은 맥 Keychain에 보관한다. `npm run google:disconnect`로 철회한다. 설정 화면의 ‘맥에서 설정됨’은 해당 계정의 실시간 권한 검사 결과와 구분된다. |
| Square | `JJOKJI_SQUARE_TOKEN`, `_LOCATION`, `_CUSTOMER`, `_MERCHANT`, `_CURRENCY`, `_LIMIT`을 설정한다. 각 약식 이름의 접두사는 `JJOKJI_SQUARE`다. 결제에는 `_SOURCE`에 해당 고객의 발급된 결제수단 토큰이 필요하다. | 기본은 Square Sandbox다. 운영 주소는 `JJOKJI_SQUARE_ENV=production`을 명시해야 쓴다. 카드번호·비밀번호를 앱 설정에 넣지 않는다. 배송 추적은 판매자가 주문 이행 정보에 제공한 범위다. |
| Square 상품과 예약 | `JJOKJI_SQUARE_PRODUCTS`에 `[{"name":"지도","variation":"상품_변형_ID"}]`, `JJOKJI_SQUARE_SERVICES`에 `[{"name":"상담","variation":"서비스_변형_ID","staff":"담당자_ID"}]` 형태로 등록한다. | 실제 매장 카탈로그와 직원 ID가 필요하다. SDK 계약 테스트는 실가맹점 예약·취소 결과나 카드사의 환불 완료를 증명하지 않는다. |
| 비서 간 연락 | 양쪽 맥의 `JJOKJI_PEERS`에 `[{"id":"friend","name":"친구","url":"https://상대주소/peer/me","key":"이 연락처 전용 무작위 키"}]` 형태로 설정한다. 상대 쪽 ID와 수신 경로의 마지막 부분을 맞춘다. | 두 사람이 합의한 32자 이상의 별도 키를 사용한다. 공개 시간은 앱에서 편집·철회한다. 상대 연락처 등록을 제거하고 다시 시작하면 그 키로는 수신할 수 없다. |
| 아이폰 알림 | `JJOKJI_APNS_TEAM`, `JJOKJI_APNS_KEY_ID`, `JJOKJI_APNS_KEY_FILE`, `JJOKJI_APNS_TOPIC`을 설정한다. 배포 서명이면 `JJOKJI_APNS_ENV=production`을 사용한다. | Xcode 대상에 Push Notifications capability를 켜고, 번들 ID와 APNs topic을 맞춘 뒤 앱에서 알림을 허용한다. 토큰 등록과 실기기 배달 확인은 별개다. |

Google 계정 연결에는 설치형 앱용 루프백 OAuth를 사용한다. 메일은 MIME 메시지를 만든 뒤 Google이 반환한 메시지 ID를 받는다. Square 요청은 거래별 멱등 키를 사용하며 환불 신청 상태를 결과에 보관한다. [Google OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) · [Gmail 전송](https://developers.google.com/workspace/gmail/api/guides/sending) · [Square 주문](https://developer.squareup.com/reference/square/orders-api/create-order) · [Square 예약](https://developer.squareup.com/reference/square/bookings-api/create-booking) · [Square 결제](https://developer.squareup.com/reference/square/payments-api/create-payment) · [Square 환불](https://developer.squareup.com/reference/square/refunds-api/refund-payment) · [Apple APNs 등록](https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns)

### 네이버 예약과 메일 열기

[네이버 브라우저 설정 파일](../examples/naver-browser-sites.json)에는 MY플레이스와 네이버 메일의 시작 주소, 로그인 이동과 화면 표시에 필요한 호스트가 들어 있다. 맥에서 아래 명령으로 시작하면 “네이버 MY플레이스 열어 줘”처럼 링크 없이 요청할 수 있다. 기존 `JJOKJI_BROWSER_SITES`에 매장을 등록했다면 두 JSON 배열의 항목을 합쳐 사용한다.

~~~sh
JJOKJI_BROWSER_SITES="$(cat examples/naver-browser-sites.json)" npm run sandbox
~~~

개인 쿠키가 없는 실제 Chrome에서 MY플레이스의 ‘예약’ 탭을 눌러 네이버 로그인으로 이동했다. 네이버 메일도 같은 인증 화면으로 이동했다. 두 경우 모두 모델에는 직접 조작 요청만 전달됐다. 네이버 안내에 따르면 예약한 아이디로 들어가야 예약 상세와 취소 조건이 보인다. 계정 안의 예약·메일 조회, 실제 예약 확정과 발송은 검증 전이다. [네이버 공식 예약 내역 안내](https://help.naver.com/service/11713/bookmark/5733?lang=ko&osType=COMMONOS)

쿠팡은 마이쿠팡에서 주문목록과 배송조회를 제공한다. 이번에 계정 없이 주문목록 주소를 요청했을 때는 HTTP 403이 돌아왔다. 쿠팡 주문 조회·결제는 검증된 서비스 목록에서 제외했다. [쿠팡 공식 주문·결제 안내](https://news.coupang.com/archives/64322/)

### 직접 등록하는 웹 결제 페이지

`JJOKJI_BROWSER_SITES` 값의 예시다. 도메인·경로·선택자를 매장 최종 화면에 맞춰야 한다. 각 선택자는 보이는 요소 한 개에만 대응해야 한다.

~~~json
[{
  "url": "https://shop.example/",
  "checkout": {
    "path": "/checkout/review",
    "merchant": "내 매장",
    "currency": "KRW",
    "locale": "ko-KR",
    "limit": 30000,
    "items": "#order-items",
    "total": "#total",
    "reference": "#order-number",
    "submit": "button#pay"
  }
}]
~~~

Chrome이 읽은 통화 표기와 최종 합계가 등록 규칙과 일치해야 견적을 낸다. 승인 후 품목·합계·주문번호·버튼이 달라지면 중단한다. 등록한 최종 페이지에서는 범용 클릭을 차단한다. 제출 후 응답이 끊기면 같은 주문을 다시 누르지 않고 매장 내역에서 확인한다. iframe 전용 체크아웃, 은행 앱 전환, 임의 판매처 결제 화면의 보편 호환성은 확인되지 않았다.

국내 실사이트 읽기 검증에는 국립현대미술관이 공개한 예약 경로를 사용했다. 미술관은 로그인, 전시·회차 선택, 필요한 경우 결제를 실제 예약 절차로 안내한다. [공식 전시예약 페이지](https://www.mmca.go.kr/seoul/reserv/exhibition.do) · [미술관 예약 안내](https://www.mmca.go.kr/pr/FAQ.do)

## 재사용 구조

| 구성 요소 | 책임 |
| --- | --- |
| `@personal-assistant/chat-agent` | 모델, 도구 정의, 스트리밍, 승인 대기·재개. 앱 UI와 독립되어 있다. |
| `@personal-assistant/chat-agent/host` | 인증된 HTTP 서버, SQLite, 작업 큐와 공급자 도구 실행. 도구마다 입력 스키마·권한·승인 표시 내용을 등록한다. |
| `@personal-assistant/chat-client` | 브라우저·Node·Electron의 공통 클라이언트. 대화, 승인, 공간, PDF, 브라우저 제어권을 같은 호스트에 요청한다. |
| iOS와 Electron | 대화가 기본 화면이다. 진행은 채팅 안에, 내부 설정은 ‘내 비서’에, 파일·목표·작업 결과는 보관함에 둔다. |

PDF에는 pdf-lib와 fontkit을 사용한다. 한글 필드에는 맥의 유니코드 글꼴을 쓰며 다른 환경에서는 `JJOKJI_PDF_FONT`로 글꼴 파일을 지정한다. 날씨는 사용자가 선택한 좌표를 Open-Meteo에 보내 7일 예보를 조회한다. [pdf-lib](https://pdf-lib.js.org/) · [Open-Meteo](https://open-meteo.com/en/docs) · [오픈소스 비교와 라이브러리 구조](portable-chat.md)

## 검증 재현

~~~sh
JJOKJI_TEST_BROWSER=1 JJOKJI_TEST_DOCKER=1 npm test
npm --prefix app/desktop ci
npm --prefix app/desktop run package:mac
~~~

실제 Chrome과 격리된 Docker 실행, SQLite 재시작, PDF 작성, 동시 제어권, 예산·중복 결제 방지를 검사한다. Google·Square·ChatGPT 스트림 테스트는 외부에 개인정보를 보내거나 비용을 발생시키지 않는 모의 전송을 쓴다. iOS 워크플로는 시뮬레이터에서 맥 호스트와 연결한다. 실계정·실기기의 인증과 거래는 소유자가 연결하고 대상 업체의 결과를 확인해야 검증할 수 있다. [iPhone 검증 워크플로](https://github.com/benny1020/personal-chat-agent/actions/workflows/ios.yml)
