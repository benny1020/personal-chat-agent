import XCTest
import UIKit
import CoreText

final class NotebookUITests: XCTestCase {
    @MainActor func testChatUsesScalableSystemTypography() throws {
        let app = XCUIApplication()
        func receiptHeight(_ size: UIContentSizeCategory) throws -> CGFloat {
            app.launchArguments = ["-ui-test", "-AppleLanguages", "(ko)", "-UIPreferredContentSizeCategoryName", size.rawValue]
            app.launch()
            app.buttons["suggestion.remember"].tap()
            app.buttons["send"].tap()
            let receipt = app.staticTexts["messageDelivery"]
            XCTAssertTrue(receipt.waitForExistence(timeout: 8))
            let height = receipt.frame.height
            app.terminate()
            return height
        }
        let usual = try receiptHeight(.large)
        let enlarged = try receiptHeight(.accessibilityExtraLarge)
        XCTAssertGreaterThan(enlarged, usual)
        let font = UIFont.preferredFont(forTextStyle: .callout)
        let korean = CTFontCreateForString(font as CTFont, "한" as CFString, CFRangeMake(0, 1))
        print("Chat system fonts", font.fontName, CTFontCopyPostScriptName(korean))
    }

    @MainActor func testSaveFromChatAndReadArchive() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments += ["-ui-test", "-AppleLanguages", "(ko)", "-AppleLocale", "ko_KR"]
        app.launch()
        let suggestion = app.buttons["suggestion.remember"]
        XCTAssertTrue(suggestion.waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["루프리 프로필"].exists)
        attach(app, "home")
        app.buttons["활동 기록"].tap()
        XCTAssertTrue(app.staticTexts["활동 기록"].waitForExistence(timeout: 5))
        let close = app.buttons["닫기"]
        close.tap()
        XCTAssertTrue(close.waitForNonExistence(timeout: 5))
        suggestion.tap()
        app.buttons["send"].tap()
        let confirm = app.buttons["승인하기"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 8))
        attach(app, "approval")
        confirm.tap()
        app.buttons["tab.보관함"].tap()
        XCTAssertTrue(app.staticTexts["기차는 창가 좌석을 좋아해."].waitForExistence(timeout: 6))
        app.buttons["기억 편집"].tap()
        let field = app.textFields["memoryText"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        app.buttons["이 기억 삭제"].tap()
        app.buttons["기억 삭제"].tap()
        XCTAssertTrue(app.staticTexts["아직 저장한 메모가 없어요."].waitForExistence(timeout: 5))
        app.buttons["tab.둘러보기"].tap()
        XCTAssertTrue(app.buttons["recipe.remember"].waitForExistence(timeout: 5))
        app.buttons["tab.내 비서"].tap()
        app.buttons["맥 연결하기"].tap()
        XCTAssertTrue(app.secureTextFields.firstMatch.waitForExistence(timeout: 5))
    }

    @MainActor func testConnectedMemoryAndTools() async throws {
        continueAfterFailure = false
        let url = URL(string:"http://127.0.0.1:49317/state")!
        var probe = URLRequest(url: url)
        probe.timeoutInterval = 3
        probe.setValue("Bearer ios-simulator-fixture-key-0000000000", forHTTPHeaderField: "Authorization")
        var ready = false
        for _ in 0..<3 {
            if let (_, response) = try? await URLSession.shared.data(for: probe),
               (response as? HTTPURLResponse)?.statusCode == 200 { ready = true; break }
            try await Task.sleep(for: .milliseconds(250))
        }
        guard ready else {
            throw XCTSkip("로컬 관리 서버 테스트는 test/ios-fixture.mjs와 함께 실행해요.")
        }
        let app = XCUIApplication()
        app.launchArguments += ["-ui-test", "-AppleLanguages", "(ko)", "-AppleLocale", "ko_KR"]
        app.launch()
        app.buttons["tab.내 비서"].tap()
        app.buttons["맥 연결하기"].tap()
        let address = app.textFields.firstMatch
        address.tap(); address.typeText("http://127.0.0.1:49317")
        let key = app.secureTextFields.firstMatch
        key.tap(); key.typeText("ios-simulator-fixture-key-0000000000")
        app.buttons["연결 확인"].tap()
        XCTAssertTrue(app.buttons["연결 설정"].waitForExistence(timeout:10))
        app.buttons["도구 권한"].tap()
        let search = app.segmentedControls["policy.list_notes"]
        if !search.isHittable { app.swipeUp() }
        search.buttons["차단"].tap()
        XCTAssertTrue(search.buttons["차단"].isSelected || search.buttons["차단"].wait(for: \.isSelected, toEqual:true, timeout:5))
        var request = URLRequest(url:url)
        request.setValue("Bearer ios-simulator-fixture-key-0000000000",forHTTPHeaderField:"Authorization")
        let (data,_) = try await URLSession.shared.data(for:request)
        let payload = try XCTUnwrap(JSONSerialization.jsonObject(with:data) as? [String:Any])
        let tools = try XCTUnwrap(payload["tools"] as? [[String:Any]])
        XCTAssertEqual(tools.first(where:{($0["id"] as? String) == "list_notes"})?["mode"] as? String,"off")
        if !app.buttons["도구 권한"].isHittable { app.swipeDown() }
        app.buttons["도구 권한"].tap()
        app.buttons["tab.보관함"].tap()
        XCTAssertTrue(app.staticTexts["연결 확인용 기억"].waitForExistence(timeout:5))
        app.buttons["tab.대화"].tap()
        app.buttons["대화 도구"].tap()
        app.buttons["내 취향 기억하기"].tap()
        print("JJOKJI_REPLY_START \(Date().timeIntervalSince1970)")
        app.buttons["send"].tap()
        let delivery = app.staticTexts["messageDelivery"]
        let indicator = app.descendants(matching: .any).matching(identifier: "typingIndicator").firstMatch
        XCTAssertTrue(indicator.waitForExistence(timeout: 5))
        XCTAssertEqual(delivery.label, "읽음")
        attach(app,"reply-dots")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format:"label == %@", "먼저 도착했어요.")).firstMatch.waitForExistence(timeout:5))
        XCTAssertFalse(indicator.exists)
        XCTAssertTrue(app.staticTexts["먼저 도착했어요. 답변이 완성됐어요."].waitForExistence(timeout:8))
        XCTAssertEqual(delivery.label, "읽음")
        attach(app,"reply-complete")
        print("JJOKJI_REPLY_END \(Date().timeIntervalSince1970)")
        app.buttons["tab.내 비서"].tap()
        let clearChat = app.buttons["대화 기록 지우기"]
        if !clearChat.isHittable { app.swipeUp() }
        clearChat.tap()
        app.buttons["대화 지우기"].tap()
        app.buttons["tab.대화"].tap()
        XCTAssertTrue(app.buttons["suggestion.booking"].waitForExistence(timeout: 8))
        let draft = app.descendants(matching:.any).matching(identifier:"draft").firstMatch
        print("JJOKJI_DEMO_BEGIN \(Date().timeIntervalSince1970)")
        app.buttons["suggestion.booking"].tap()
        let prompt = "저녁 6시 반에 한 명 예약해 줘."
        XCTAssertEqual(draft.value as? String, prompt)
        app.buttons["send"].tap()
        for label in ["예약자", "빈 시간", "예약 검토", "예약 확정"] {
            let detail = app.staticTexts.matching(NSPredicate(format:"label BEGINSWITH %@", "‘" + label + "’")).firstMatch
            XCTAssertTrue(detail.waitForExistence(timeout:20), label)
            XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "127.0.0.1")).firstMatch.exists)
            if label == "예약 확정" {
                attach(app, "browser-approval")
                let (current, _) = try await URLSession.shared.data(for: request)
                let snapshot = try XCTUnwrap(JSONSerialization.jsonObject(with: current) as? [String: Any])
                let browser = try XCTUnwrap(snapshot["browser"] as? [String: Any])
                let encoded = try XCTUnwrap(browser["image"] as? String, "작업 사이트의 화면이 맥에서 캡처되어야 합니다.")
                let jpeg = try XCTUnwrap(Data(base64Encoded: encoded))
                XCTAssertNotNil(UIImage(data: jpeg))
                let preview = app.buttons["browserScreenshot"]
                XCTAssertTrue(preview.waitForExistence(timeout: 8))
                preview.tap()
                let close = app.buttons["closeBrowserPhoto"]
                XCTAssertTrue(close.waitForExistence(timeout: 5))
                let canvas = app.scrollViews["browserPhotoCanvas"]
                XCTAssertTrue(canvas.waitForExistence(timeout: 5))
                let details = canvas.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.10))
                XCTAssertEqual(canvas.value as? String, "100%")
                details.doubleTap()
                XCTAssertTrue(app.scrollViews.matching(NSPredicate(format: "identifier == %@ AND value == %@", "browserPhotoCanvas", "250%")).firstMatch.waitForExistence(timeout: 4))
                details.doubleTap()
                XCTAssertTrue(app.scrollViews.matching(NSPredicate(format: "identifier == %@ AND value == %@", "browserPhotoCanvas", "100%")).firstMatch.waitForExistence(timeout: 4))
                close.tap()
                XCTAssertTrue(close.waitForNonExistence(timeout: 5))
            }
            let approve = app.buttons["승인하기"]
            let composer = app.descendants(matching: .any).matching(identifier: "draft").firstMatch
            if !approve.isHittable || approve.frame.midY >= composer.frame.minY {
                app.scrollViews.firstMatch.swipeUp()
            }
            XCTAssertTrue(approve.isHittable)
            approve.tap()
        }
        XCTAssertTrue(app.staticTexts["18:30 예약을 접수했어요. 예약번호 DEMO-1830"].waitForExistence(timeout:12))
        attach(app, "booking-receipt")
        print("JJOKJI_DEMO_END \(Date().timeIntervalSince1970)")
        app.buttons["tab.내 비서"].tap()
        app.buttons["연결 설정"].tap()
        app.buttons["연결 해제"].tap()
    }

    @MainActor func testOwnerCanOpenAndReturnTheBrowser() async throws {
        let base=URL(string:"http://127.0.0.1:49317")!
        let key="ios-simulator-fixture-key-0000000000"
        var request=URLRequest(url:base.appendingPathComponent("messages"))
        request.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.httpMethod="POST"
        request.httpBody=try JSONEncoder().encode(["id":UUID().uuidString,"text":"직접 조작 연습"])
        let (_,result)=try await URLSession.shared.data(for:request)
        XCTAssertEqual((result as? HTTPURLResponse)?.statusCode,200)
        let app=XCUIApplication()
        app.launchArguments += ["-ui-test","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        app.launch()
        app.buttons["tab.내 비서"].tap()
        app.buttons["맥 연결하기"].tap()
        let urlField=app.textFields.firstMatch
        urlField.tap(); urlField.typeText(base.absoluteString)
        let secret=app.secureTextFields.firstMatch
        secret.tap(); secret.typeText(key)
        app.buttons["연결 확인"].tap()
        XCTAssertTrue(app.buttons["연결 설정"].waitForExistence(timeout:10))
        app.buttons["tab.대화"].tap()
        let open=app.buttons["브라우저 열기"]
        XCTAssertTrue(open.waitForExistence(timeout:10))
        print("JJOKJI_HANDOFF_START \(Date().timeIntervalSince1970)")
        open.tap()
        let tools = app.buttons["브라우저 도구"]
        XCTAssertTrue(tools.waitForExistence(timeout:10))
        let canvas = app.images["브라우저 화면"]
        XCTAssertTrue(canvas.waitForExistence(timeout:10))
        canvas.pinch(withScale: 1.7, velocity: 1.8)
        tools.tap()
        XCTAssertTrue(app.buttons["축소"].waitForExistence(timeout:5))
        let next=app.buttons["다음 칸"]
        XCTAssertTrue(next.waitForExistence(timeout:10));next.tap()
        tools.tap()
        app.buttons["축소"].tap()
        attach(app,"owner-browser")
        app.buttons["다 했어요"].tap()
        XCTAssertTrue(app.staticTexts["같은 작업 창을 이어받았어요."].waitForExistence(timeout:12))
        attach(app,"owner-resumed")
        print("JJOKJI_HANDOFF_END \(Date().timeIntervalSince1970)")
    }

    @MainActor func testProfileCollectionInConnectedApp() {
        let app=XCUIApplication()
        app.launchArguments += ["-ui-test","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        app.launch()
        app.buttons["tab.내 비서"].tap()
        app.buttons["맥 연결하기"].tap()
        let address=app.textFields.firstMatch;address.tap();address.typeText("http://127.0.0.1:49317")
        let key=app.secureTextFields.firstMatch;key.tap();key.typeText("ios-simulator-fixture-key-0000000000")
        app.buttons["연결 확인"].tap()
        XCTAssertTrue(app.buttons["연결 설정"].waitForExistence(timeout:10))
        let room=app.buttons["비서의 방"];XCTAssertTrue(room.waitForExistence(timeout:5));room.tap()
        let fox=app.buttons["여우"];XCTAssertTrue(fox.waitForExistence(timeout:5));fox.tap()
        let add=app.buttons["내 컬렉션에 담기"];if add.exists {add.tap()}
        let save=app.buttons["프로필 저장"]
        if !save.isHittable {app.scrollViews.firstMatch.swipeUp()}
        XCTAssertTrue(save.isEnabled);save.tap()
        XCTAssertTrue(add.waitForNonExistence(timeout:5))
    }

    @MainActor func testEmbeddedChatReconcilesBeforeRetry() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-ui-test", "-AppleLanguages", "(ko)"]
        app.launchEnvironment["JJOKJI_UI_TEST_CHAT_URL"] = "http://127.0.0.1:49318"
        app.launch()
        let history = app.staticTexts["오류 전의 대화"]
        XCTAssertTrue(history.waitForExistence(timeout: 12))
        let draft = app.descendants(matching: .any).matching(identifier: "draft").firstMatch
        draft.tap()
        draft.typeText("retry")
        app.buttons["send"].tap()
        let reconnect = app.buttons["다시 연결"]
        XCTAssertTrue(reconnect.waitForExistence(timeout: 8))
        XCTAssertTrue(history.exists)
        XCTAssertEqual(draft.value as? String, "retry")
        XCTAssertFalse(app.buttons["send"].isEnabled)
        reconnect.tap()
        XCTAssertTrue(reconnect.waitForNonExistence(timeout: 8))
        app.buttons["send"].tap()
        XCTAssertTrue(app.staticTexts["같은 요청을 확인했어요."].waitForExistence(timeout: 10))
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label == %@", "retry")).count, 1)
    }

    @MainActor func testStreamingScrollAndMultilineKeyboard() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-ui-test", "-AppleLanguages", "(ko)", "-AppleLocale", "ko_KR"]
        app.launch()
        app.buttons["tab.내 비서"].tap()
        app.buttons["맥 연결하기"].tap()
        let address = app.textFields.firstMatch
        address.tap()
        address.typeText("http://127.0.0.1:49317")
        let secret = app.secureTextFields.firstMatch
        secret.tap()
        secret.typeText("ios-simulator-fixture-key-0000000000")
        app.buttons["연결 확인"].tap()
        XCTAssertTrue(app.buttons["연결 설정"].waitForExistence(timeout: 10))
        app.buttons["tab.대화"].tap()

        let draft = app.descendants(matching: .any).matching(identifier: "draft").firstMatch
        draft.tap()
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        let singleLine = draft.frame.height
        draft.typeText("timeline-check\nsecond line\nthird line\nfourth line")
        XCTAssertGreaterThan(draft.frame.height, singleLine)
        XCTAssertLessThanOrEqual(app.buttons["send"].frame.maxY, keyboard.frame.minY + 2)
        XCTAssertTrue((draft.value as? String)?.contains("fourth line") == true)
        app.buttons["send"].tap()
        XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5))

        let streaming = app.staticTexts["streamingReply"]
        XCTAssertTrue(streaming.waitForExistence(timeout: 12))
        let scroll = app.scrollViews.firstMatch
        let jump = app.buttons["최신 메시지로 이동"]
        XCTAssertFalse(jump.exists)
        let from = scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.25))
        let to = scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.72))
        from.press(forDuration: 0.1, thenDragTo: to)
        XCTAssertTrue(jump.waitForExistence(timeout: 5))
        let finished = app.staticTexts.matching(NSPredicate(format: "label ENDSWITH %@", "마지막 줄 확인")).firstMatch
        XCTAssertTrue(finished.waitForExistence(timeout: 20))
        XCTAssertTrue(jump.isHittable)
        jump.tap()
        XCTAssertTrue(jump.waitForNonExistence(timeout: 4))
        XCTAssertLessThanOrEqual(finished.frame.maxY, draft.frame.minY + 4)
    }

    @MainActor func testVoiceSheetOpensOnRequest() {
        let app=XCUIApplication()
        app.launchArguments += ["-ui-test","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        app.launch()
        app.buttons["대화 도구"].tap()
        app.buttons["음성으로 대화"].tap()
        XCTAssertTrue(app.buttons["말하기"].waitForExistence(timeout:8))
        XCTAssertFalse(app.buttons["대화에 넣기"].isEnabled)
        app.buttons["닫기"].tap()
        XCTAssertTrue(app.buttons["대화 도구"].waitForExistence(timeout:5))
    }

    @MainActor private func attach(_ app: XCUIApplication, _ name: String) {
        let image = XCTAttachment(screenshot: app.screenshot())
        image.name = name
        image.lifetime = .keepAlways
        add(image)
    }
}
