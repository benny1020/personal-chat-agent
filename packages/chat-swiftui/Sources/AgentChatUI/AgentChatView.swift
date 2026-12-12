import SwiftUI

/// A complete chat screen connected to a compatible personal-agent host.
public struct AgentChatView: View {
    private let baseURL: URL
    private let token: String
    private let refreshInterval: Duration?
    public init(baseURL: URL, token: String, refreshInterval: Duration? = .seconds(5)) {
        self.baseURL = baseURL
        self.token = token
        self.refreshInterval = refreshInterval
    }

    public var body: some View {
        ConnectedChat(baseURL: baseURL, token: token, refreshInterval: refreshInterval)
            .id(Connection(url: baseURL, token: token))
    }

    private struct Connection: Hashable { let url: URL; let token: String }
}

private struct ChatSnapshot: Decodable {
    struct Approval: Decodable, Identifiable { let id, tool, arguments: String; var display, title: String? }
    struct Space: Decodable { var active: String? }
    let messages: [AgentChatMessage]
    let approvals: [Approval]
    let busy: Bool
    var chatAvailable, replying: Bool?
    var organizer: Space?
}

private struct Command {
    let id = UUID()
    let path: String
    var fields: [String: String]
}

@MainActor private struct ConnectedChat: View {
    let baseURL: URL
    let token: String
    let refreshInterval: Duration?
    @Environment(\.scenePhase) private var scene
    @State private var transport = AgentChatTransport<ChatSnapshot>()
    @State private var snapshot: ChatSnapshot?
    @State private var command: Command?
    @State private var revision = 0
    @State private var turnVersion = 0
    @State private var reading = false
    @State private var draft = ""
    @State private var partial = ""
    @State private var delivery: AgentChatDelivery?
    @State private var activity: String?
    @State private var errorMessage: String?
    @State private var needsRefresh = false
    @State private var uncertain: Command?
    private var outgoing: String? { command?.fields["text"] }

    var body: some View {
        VStack(spacing: 8) {
            AgentChatTimeline(followRequest: turnVersion) { _ in
                LazyVStack(spacing: 10) {
                    if let snapshot {
                        AgentChatTranscript(messages: snapshot.messages, outgoing: outgoing, delivery: delivery,
                                            partial: partial, activity: activity,
                                            replying: delivery == .read || command?.path == "decisions" || snapshot.replying == true,
                                            onOption: { text in
                                                var fields = ["text": text]
                                                fields["space"] = snapshot.organizer?.active
                                                start("messages", fields)
                                            }) {
                            ForEach(snapshot.approvals.filter { $0.id != command?.fields["approvalId"] }) { item in
                                approval(item).disabled(command != nil || needsRefresh || snapshot.busy)
                            }
                        }
                    }
                }
            }
            .id(snapshot?.organizer?.active)
            if let errorMessage {
                HStack {
                    Text(errorMessage).font(.footnote)
                    Button("다시 연결") { revision += 1 }
                }
            }
            AgentChatComposer(draft: $draft, canSend: canSend) {
                let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
                guard canSend, !text.isEmpty else { return }
                var fields = ["text": text]
                fields["space"] = snapshot?.organizer?.active
                draft = ""
                start("messages", fields)
            } leading: { EmptyView() }
        }
        .task(id: scene) {
            guard scene == .active else { return }
            await refresh()
            guard let interval = refreshInterval, interval > .zero else { return }
            do {
                while !Task.isCancelled {
                    try await Task.sleep(for: interval)
                    await refresh()
                }
            } catch { return }
        }
        .task(id: revision) { if revision > 0 { await refresh() } }
        .task(id: command?.id) { if let command { await run(command) } }
    }

    private var canSend: Bool {
        guard let snapshot else { return false }
        return command == nil && !needsRefresh && !snapshot.busy && snapshot.chatAvailable != false && snapshot.approvals.isEmpty
    }

    private func approval(_ item: ChatSnapshot.Approval) -> some View {
        AgentChatApprovalCard(
            title: item.title ?? item.tool, detail: item.display ?? item.arguments,
            approve: { start("decisions", ["approvalId": item.id, "decision": "approve"]) },
            reject: { start("decisions", ["approvalId": item.id, "decision": "reject"]) }
        )
    }

    private func start(_ path: String, _ fields: [String: String]) {
        guard command == nil, !needsRefresh else { return }
        turnVersion += 1
        if let uncertain, uncertain.path == path && uncertain.fields == fields {
            command = uncertain
        } else {
            command = Command(path: path, fields: fields)
        }
        errorMessage = nil
    }

    private func refresh() async {
        guard command == nil, !reading else { return }
        let version = turnVersion
        reading = true
        defer { reading = false }
        do {
            let oldTag = transport.tag
            let value = try await transport.request(base: baseURL, token: token, path: "state")
            guard !Task.isCancelled, command == nil, version == turnVersion else { return }
            if snapshot == nil || oldTag == nil || oldTag != transport.tag { snapshot = value }
            needsRefresh = false
            errorMessage = nil
        } catch {
            if !Task.isCancelled, version == turnVersion { errorMessage = error.localizedDescription }
        }
    }

    private func run(_ value: Command) async {
        var fields = value.fields
        fields["id"] = value.id.uuidString
        defer { command = nil; partial = ""; delivery = nil; activity = nil }
        do {
            let next = try await transport.requestForDisplay(base: baseURL, token: token, path: value.path, fields: fields) { progress in
                switch progress {
                case .delivery(let status): delivery = status
                case .text(let delta): activity = nil; partial.append(delta)
                case .activity(let label): activity = label
                case .reset: activity = nil; partial = ""
                }
            }
            if !Task.isCancelled { snapshot = next; uncertain = nil }
        } catch {
            if !Task.isCancelled {
                needsRefresh = true
                uncertain = value
                if draft.isEmpty, let submitted = value.fields["text"] { draft = submitted }
                errorMessage = error.localizedDescription
            }
        }
    }
}
