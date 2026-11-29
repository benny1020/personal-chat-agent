import SwiftUI

/// A compact decision inside a conversation. The optional preview stays with the action it describes.
public struct AgentChatApprovalCard<Preview: View>: View {
    @Environment(\.agentChatTheme) private var theme
    @Environment(\.colorScheme) private var scheme
    private let title: String
    private let detail: String
    private let approveLabel: LocalizedStringKey
    private let approve: () -> Void
    private let reject: () -> Void
    private let openBrowser: (() -> Void)?
    private let preview: Preview

    public init(title: String, detail: String, approveLabel: LocalizedStringKey = "승인하기",
                approve: @escaping () -> Void, reject: @escaping () -> Void,
                openBrowser: (() -> Void)? = nil, @ViewBuilder preview: () -> Preview = { EmptyView() }) {
        self.title = title
        self.detail = detail
        self.approveLabel = approveLabel
        self.approve = approve
        self.reject = reject
        self.openBrowser = openBrowser
        self.preview = preview()
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(theme.body.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
            if !detail.isEmpty {
                Text(detail).font(.subheadline).foregroundStyle(theme.muted)
                    .textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
            }
            preview
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 4) { actions }.fixedSize(horizontal: true, vertical: false)
                VStack(alignment: .leading, spacing: 0) { actions }
            }
        }
        .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, 6)
        .background(theme.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var actions: some View {
        if let openBrowser { action("브라우저 열기", primary: true, perform: openBrowser) }
        action(approveLabel, primary: openBrowser == nil, perform: approve)
        action("거절", primary: false, perform: reject)
    }

    private func action(_ label: LocalizedStringKey, primary: Bool, perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            Text(label).font(.subheadline.weight(primary ? .semibold : .regular))
                .foregroundStyle(primary ? (theme.actionForeground ?? (scheme == .dark ? Color.black : .white)) : theme.muted)
                .padding(.horizontal, primary ? 14 : 10).padding(.vertical, 7)
                .background(primary ? theme.action : .clear, in: Capsule())
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }.buttonStyle(.plain)
    }
}
