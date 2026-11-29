import SwiftUI

public struct AgentChatTheme {
    public var body: Font = .callout
    public var caption: Font = .caption
    public var muted: Color = .secondary
    public var surface: Color = .secondary.opacity(0.10)
    public var action: Color = .primary
    public var actionForeground: Color?
    public var outgoing: Color = .accentColor.opacity(0.20)
    public var lineSpacing: CGFloat = 2

    public init() {}
}

private struct ChatThemeKey: EnvironmentKey {
    static let defaultValue = AgentChatTheme()
}

public extension EnvironmentValues {
    var agentChatTheme: AgentChatTheme {
        get { self[ChatThemeKey.self] }
        set { self[ChatThemeKey.self] = newValue }
    }
}

struct ChatBodyStyle: ViewModifier {
    @Environment(\.agentChatTheme) var theme
    @ScaledMetric(relativeTo: .callout) var scale = 1.0
    func body(content: Content) -> some View {
        content.font(theme.body).lineSpacing(theme.lineSpacing * scale)
    }
}
