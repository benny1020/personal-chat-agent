import XCTest

final class NotebookUITests: XCTestCase {
    @MainActor func testSaveFromChatAndReadArchive() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments += ["-ui-test", "-AppleLanguages", "(ko)", "-AppleLocale", "ko_KR"]
        app.launch()
        let suggestion = app.buttons["suggestion.remember"]
        XCTAssertTrue(suggestion.waitForExistence(timeout: 15))
        app.buttons["활동 기록"].tap()
        XCTAssertTrue(app.staticTexts["활동 기록"].waitForExistence(timeout: 5))
        app.buttons["닫기"].tap()
        attach(app, "home")
        suggestion.tap()
        app.buttons["send"].tap()
        let confirm = app.buttons["승인하기"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 8))
        attach(app, "approval")
        confirm.tap()
        app.buttons["tab.보관함"].tap()
        XCTAssertTrue(app.staticTexts["기차는 창가 좌석을 좋아해."].waitForExistence(timeout: 6))
        app.buttons["tab.둘러보기"].tap()
        XCTAssertTrue(app.buttons.containing(.staticText, identifier: "내 취향을 기억해 둘 수 있어요.").firstMatch.exists || app.staticTexts["내 취향을 기억해 둘 수 있어요."].exists)
        app.buttons["tab.내 비서"].tap()
        app.buttons["맥 연결하기"].tap()
        XCTAssertTrue(app.secureTextFields.firstMatch.waitForExistence(timeout: 5))
    }

    @MainActor private func attach(_ app: XCUIApplication, _ name: String) {
        let image = XCTAttachment(screenshot: app.screenshot())
        image.name = name
        image.lifetime = .keepAlways
        add(image)
    }
}
