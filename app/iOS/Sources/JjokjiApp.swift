import SwiftUI

@main struct JjokjiApp: App {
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
        WindowGroup { ContentView(book: notebook) }
    }
}
