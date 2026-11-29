import SwiftUI
import UserNotifications

final class PushDelegate: NSObject, UIApplicationDelegate {
    func application(_ application:UIApplication,didRegisterForRemoteNotificationsWithDeviceToken token:Data) {
        NotificationCenter.default.post(name:.init("JjokjiPushToken"),object:token.map { String(format:"%02x",$0) }.joined())
    }
    func application(_ application:UIApplication,didFailToRegisterForRemoteNotificationsWithError error:Error) {
        NotificationCenter.default.post(name:.init("JjokjiPushIssue"),object:"아이폰의 푸시 서명 설정을 확인해 주세요.")
    }
}

@main struct JjokjiApp: App {
    @UIApplicationDelegateAdaptor(PushDelegate.self) private var delegate
    @StateObject private var notebook: Notebook
    init() {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-ui-test") {
            _notebook = StateObject(wrappedValue: Notebook(defaults: UserDefaults(suiteName: UUID().uuidString)!))
            return
        }
        #endif
        _notebook = StateObject(wrappedValue: Notebook())
    }
    var body: some Scene {
        WindowGroup { ContentView(book: notebook).tint(Ink.action) }
    }
}
