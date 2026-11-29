import Foundation

public enum AgentChatProgress {
    case delivery(AgentChatDelivery)
    case text(String)
    case activity(String)
    case reset
}

// Only presentation subscribers coalesce text. Protocol subscribers still receive every frame.
@MainActor private final class DisplayProgress {
    let emit: (AgentChatProgress) -> Void
    private let clock = ContinuousClock()
    private var next = ContinuousClock.now
    private var pending = ""
    private var timer: Task<Void, Never>?

    init(emit: @escaping (AgentChatProgress) -> Void) { self.emit = emit }

    func accept(_ event: AgentChatProgress) {
        guard case .text(let delta) = event else {
            if case .reset = event { pending = "" }
            flush()
            next = clock.now
            emit(event)
            return
        }
        pending += delta
        if clock.now >= next {
            flush()
        } else if timer == nil {
            let deadline = next
            timer = Task { @MainActor [weak self] in
                do { try await Task.sleep(until: deadline, clock: .continuous) } catch { return }
                self?.flush()
            }
        }
    }

    func flush() {
        timer?.cancel()
        timer = nil
        guard !pending.isEmpty else { return }
        let text = pending
        pending = ""
        next = clock.now.advanced(by: .milliseconds(20))
        emit(.text(text))
    }
}

private struct Frame<State: Decodable>: Decodable {
    var type: String
    var status, messageId, label, delta, stateETag: String?
    var state: State?
}

public struct AgentChatError: LocalizedError {
    public let errorDescription: String?
    public init(_ message: String) { errorDescription = message }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

/// A transport per signed-in host. Both the full app and the embeddable view use this wire format.
@MainActor public final class AgentChatTransport<State: Decodable> {
    public static func makeSession() -> URLSession {
        URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
    }

    public static func accepts(_ url: URL) -> Bool {
        guard let host = url.host, !host.isEmpty, url.user == nil, url.password == nil,
              url.query == nil, url.fragment == nil else { return false }
        return url.scheme == "https" || (url.scheme == "http" && ["localhost", "127.0.0.1", "[::1]"].contains(host))
    }

    private let network: URLSession
    private var cache: (url: URL, token: String, tag: String, value: State)?
    private var generation = 0
    public var tag: String? { cache?.tag }

    public init() { network = Self.makeSession() }
    deinit { network.invalidateAndCancel() }

    public func invalidate() {
        generation += 1
        cache = nil
    }

    /// Keeps the first fragment immediate and groups bursts for the next UI update.
    public func requestForDisplay(base: URL, token: String, path: String, fields: [String: String]? = nil,
                                  onProgress: @escaping (AgentChatProgress) -> Void) async throws -> State {
        let display = DisplayProgress(emit: onProgress)
        defer { display.flush() }
        return try await request(base: base, token: token, path: path, fields: fields, onProgress: display.accept)
    }

    public func request(base: URL, token: String, path: String, fields: [String: String]? = nil,
                        onProgress: (AgentChatProgress) -> Void = { _ in }) async throws -> State {
        guard Self.accepts(base) else { throw AgentChatError("HTTPS 또는 로컬 서버 주소가 필요해요.") }
        var request = URLRequest(url: base.appendingPathComponent(path))
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 135
        let previous = cache
        if let fields {
            cache = nil
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(fields)
        } else if path == "state", let previous, previous.url == base, previous.token == token {
            request.setValue(previous.tag, forHTTPHeaderField: "If-None-Match")
        }
        generation += 1
        let version = generation
        let decoder = JSONDecoder()
        func finish(_ value: State, tag: String?) -> State {
            if version == generation { cache = tag.map { (base, token, $0, value) } }
            return value
        }
        let data: Data
        let response: URLResponse
        if path == "messages" || path == "decisions" {
            request.setValue("application/x-ndjson", forHTTPHeaderField: "Accept")
            request.setValue("1", forHTTPHeaderField: "X-Chat-Receipts")
            let (bytes, reply) = try await network.bytes(for: request)
            response = reply
            if (reply as? HTTPURLResponse)?.statusCode == 200, reply.mimeType == "application/x-ndjson" {
                for try await line in bytes.lines where !line.isEmpty {
                    let frame = try decoder.decode(Frame<State>.self, from: Data(line.utf8))
                    switch frame.type {
                    case "receipt" where path == "messages" && frame.messageId != nil:
                        if frame.status == "read" { onProgress(.delivery(.read)) }
                        if frame.status == "received" { onProgress(.delivery(.received)) }
                    case "text": if let delta = frame.delta { onProgress(.text(delta)) }
                    case "activity": if let label = frame.label { onProgress(.activity(label)) }
                    case "reset": onProgress(.reset)
                    case "state":
                        guard let value = frame.state else { throw AgentChatError("서버 응답을 확인해 주세요.") }
                        return finish(value, tag: frame.stateETag)
                    default: continue
                    }
                }
                throw AgentChatError("응답이 끊겼어요. 새로고침으로 결과를 확인해 주세요.")
            }
            var body = Data()
            for try await byte in bytes { body.append(byte) }
            data = body
        } else {
            (data, response) = try await network.data(for: request)
        }
        let http = response as? HTTPURLResponse
        if http?.statusCode == 304, let previous, request.value(forHTTPHeaderField: "If-None-Match") == previous.tag {
            return previous.value
        }
        guard http?.statusCode == 200 else {
            let error = try? decoder.decode([String: String].self, from: data)
            throw AgentChatError(error?["error"] ?? "서버와 연결 상태를 확인해 주세요.")
        }
        let value = try decoder.decode(State.self, from: data)
        return finish(value, tag: http?.value(forHTTPHeaderField: path == "state" ? "ETag" : "X-State-ETag"))
    }
}
