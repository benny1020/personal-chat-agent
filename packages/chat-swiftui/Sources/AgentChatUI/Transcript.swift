import SwiftUI

public struct AgentChatMessage: Identifiable, Codable {
    public let id: String
    public let role: String
    public let text: String
    public var readAt: String?

    public init(id: String, role: String, text: String, readAt: String? = nil) {
        self.id = id
        self.role = role
        self.text = text
        self.readAt = readAt
    }
}

public enum AgentChatDelivery {
    case sending, received, read

    var label: LocalizedStringKey {
        switch self {
        case .sending: "전송 중"
        case .received: "전송됨"
        case .read: "읽음"
        }
    }
}

public struct AgentChatTranscript<Actions: View>: View {
    @Environment(\.agentChatTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private let messages: [AgentChatMessage]
    private let outgoing: String?
    private let delivery: AgentChatDelivery?
    private let partial: String
    private let activity: String?
    private let replying: Bool
    private let onOption: ((String) -> Void)?
    private let actions: Actions

    public init(messages: [AgentChatMessage], outgoing: String? = nil, delivery: AgentChatDelivery? = nil,
                partial: String = "", activity: String? = nil, replying: Bool = false,
                onOption: ((String) -> Void)? = nil,
                @ViewBuilder actions: () -> Actions = { EmptyView() }) {
        self.messages = messages
        self.outgoing = outgoing
        self.delivery = delivery
        self.partial = partial
        self.activity = activity
        self.replying = replying
        self.onOption = onOption
        self.actions = actions()
    }

    public var body: some View {
        // Keep the latest outgoing bubble and its receipt in one SwiftUI slot when
        // the final state replaces the optimistic turn.
        let latest = outgoing == nil ? messages.lastIndex { $0.role == "user" } : nil
        let split = latest ?? messages.endIndex
        ForEach(messages[..<split]) { message in history(message) }
        if let text = outgoing ?? latest.map({ messages[$0].text }) {
            let read = latest.map { messages[$0].readAt != nil } ?? false
            let status: AgentChatDelivery? = outgoing != nil ? (delivery ?? .sending) : (read ? .read : nil)
            bubble(text, mine: true, receipt: status)
        }
        if let latest {
            ForEach(messages.suffix(from: messages.index(after: latest))) { message in history(message) }
        }
        actions
        if !partial.isEmpty { bubble(partial, mine: false).accessibilityIdentifier("streamingReply") }
        if let activity {
            Text(activity).font(.footnote).foregroundStyle(theme.muted)
        } else if partial.isEmpty && replying { ReplyIndicator().transition(.opacity) }
    }

    // The model ends a reply with [[options: A | B]] to offer bounded choices,
    // like Muse's tappable reply options. Tapping sends that exact text.
    static func parseOptions(_ text: String) -> (text: String, options: [String]) {
        guard let open = text.range(of: "[[options:", options: .backwards),
              text.hasSuffix("]]") else { return (text, []) }
        let inner = text[open.upperBound..<text.index(text.endIndex, offsetBy: -2)]
        let options = inner.split(separator: "|").map {
            $0.trimmingCharacters(in: .whitespaces)
        }.filter { !$0.isEmpty }.prefix(4)
        guard !options.isEmpty else { return (text, []) }
        return (String(text[..<open.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines),
                Array(options))
    }

    @ViewBuilder private func history(_ message: AgentChatMessage) -> some View {
        if message.role == "status" {
            Text(message.text).font(.footnote).foregroundStyle(theme.muted).frame(maxWidth: .infinity)
        } else if message.role == "assistant" {
            let parsed = Self.parseOptions(message.text)
            bubble(parsed.text, mine: false, markdown: true)
            if let onOption, message.id == messages.last(where: { $0.role == "assistant" })?.id,
               !parsed.options.isEmpty {
                HStack(spacing: 8) {
                    ForEach(parsed.options, id: \.self) { option in
                        Button(option) { onOption(option) }
                            .font(.subheadline)
                            .padding(.horizontal, 14).padding(.vertical, 8)
                            .overlay(Capsule().strokeBorder(
                                theme.muted, style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
                            .buttonStyle(.plain)
                    }
                }
            }
        } else {
            bubble(message.text, mine: true)
        }
    }

    // Settled assistant replies render inline Markdown (bold, code, links),
    // as on web/Mac; user text and the streaming partial stay literal.
    // Block tables and code fences are not rendered on iOS yet.
    private func bodyText(_ text: String, markdown: Bool) -> Text {
        if markdown,
           let attributed = try? AttributedString(
               markdown: text,
               options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)) {
            return Text(attributed)
        }
        return Text(text)
    }

    private func bubble(_ text: String, mine: Bool, receipt: AgentChatDelivery? = nil,
                        markdown: Bool = false) -> some View {
        VStack(alignment: .trailing, spacing: 3) {
            HStack {
                if mine { Spacer(minLength: 35) }
                bodyText(text, markdown: markdown).modifier(ChatBodyStyle()).textSelection(.enabled)
                    .padding(.horizontal, 13).padding(.vertical, 10)
                    .background(mine ? theme.outgoing : .clear, in: RoundedRectangle(cornerRadius: 21))
                if !mine { Spacer(minLength: 35) }
            }
            if let receipt {
                Text(receipt.label).font(theme.caption).foregroundStyle(theme.muted).padding(.trailing, 3)
                    .accessibilityIdentifier("messageDelivery").contentTransition(.opacity)
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: receipt)
            }
        }
    }
}
