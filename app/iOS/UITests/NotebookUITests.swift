import XCTest

final class NotebookUITests: XCTestCase {
    @MainActor func testSaveFromChatAndReadArchive() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments += ["-ui-test", "-AppleLanguages", "(ko)", "-AppleLocale", "ko_KR"]
        app.launch()
        let suggestion = app.buttons["suggestion.remember"]
        XCTAssertTrue(suggestion.waitForExistence(timeout: 15))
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
        let field = app.textFields["기억 내용"]
        XCTAssertTrue(field.waitForExistence(timeout: 5) || app.textViews.firstMatch.exists)
        app.buttons["이 기억 삭제"].tap()
        app.buttons["기억 삭제"].tap()
        XCTAssertTrue(app.staticTexts["아직 저장한 메모가 없어요."].waitForExistence(timeout: 5))
        app.buttons["tab.둘러보기"].tap()
        XCTAssertTrue(app.buttons["recipe.remember"].waitForExistence(timeout: 5))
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
