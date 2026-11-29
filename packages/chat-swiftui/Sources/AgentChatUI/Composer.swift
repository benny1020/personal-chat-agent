import SwiftUI

public struct AgentChatComposer<Leading: View>: View {
    @Environment(\.agentChatTheme) private var theme
    @Environment(\.colorScheme) private var colorScheme
    @Binding private var draft: String
    @FocusState private var localFocus: Bool
    private let focus: FocusState<Bool>.Binding?
    private let canSend: Bool
    private let onSend: () -> Void
    private let leading: Leading

    public init(draft: Binding<String>, canSend: Bool = true, focus: FocusState<Bool>.Binding? = nil,
                onSend: @escaping () -> Void, @ViewBuilder leading: () -> Leading = { EmptyView() }) {
        _draft = draft
        self.canSend = canSend
        self.focus = focus
        self.onSend = onSend
        self.leading = leading()
    }

    public var body: some View {
        let enabled = canSend && !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        HStack(alignment: .bottom, spacing: 0) {
            leading
            TextField("메시지 보내기", text: $draft, axis: .vertical)
                .modifier(ChatBodyStyle()).textFieldStyle(.plain).lineLimit(1...5).focused(focus ?? $localFocus)
                .frame(minHeight: 44).accessibilityIdentifier("draft")
            Button(action: onSend) {
                Image(systemName: "arrow.up").font(.headline.weight(.bold)).foregroundStyle(theme.actionForeground ?? (colorScheme == .dark ? Color.black : .white))
                    .frame(width: 34, height: 34).background(theme.action.opacity(enabled ? 1 : 0.62), in: Circle())
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }.buttonStyle(.plain).disabled(!enabled).accessibilityLabel("메시지 보내기").accessibilityIdentifier("send")
        }.padding(3).background(theme.surface, in: RoundedRectangle(cornerRadius: 24))
    }
}
