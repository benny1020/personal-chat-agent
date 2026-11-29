import Foundation
import SwiftUI
import Security

struct Entry: Codable, Identifiable { let id: String; let role: String; let text: String; var readAt: String? = nil }
struct Note: Codable, Identifiable { let id: String; let text: String; var source: String? }
struct Permission: Codable, Identifiable {
    let id: String
    let tool: String
    let arguments: String
    var display: String? = nil
    var title: String {
        ["browser_handoff":"작업 화면을 넘겨드릴게요", "browser_act":"작업 브라우저에서 이 동작을 실행할까요?", "browser_open":"작업 사이트를 열까요?", "browser_read":"작업 화면을 확인할까요?", "browser_receipt":"사이트의 확인 문구를 남길까요?", "save_note":"이 내용을 보관함에 저장할까요?", "list_notes":"보관함에서 기억을 검색할까요?", "analyze_text":"이 글을 격리 환경에서 분석할까요?"][tool] ?? tool
    }
    var detail: String {
        if let display { return display }
        guard let values = try? JSONSerialization.jsonObject(with:Data(arguments.utf8)) as? [String:Any] else { return arguments }
        if tool == "list_notes" { return values["query"] as? String ?? "최근 기억 최대 20개" }
        if ["save_note", "analyze_text"].contains(tool) { return values["text"] as? String ?? arguments }
        return arguments
    }
}
struct ManagedTool: Codable, Identifiable { let id, title, scope, mode: String; var mustConfirm:Bool? }
struct ActivityItem: Codable, Identifiable {
    let id, at, tool, outcome: String
    var label: String {
        ["requested":"승인 요청","approved":"승인","rejected":"거절","started":"실행 시작","done":"완료","failed":"실패",
         "blocked":"차단","edited":"기억 수정","forgotten":"기억 삭제","cleared":"대화 지움","interrupted":"실행 중단",
         "policy_off":"차단 설정","policy_auto":"자동 실행 설정","policy_ask":"건별 승인 설정"][outcome] ?? outcome
    }
}
struct PageControl: Codable, Identifiable {
    let ref, role, label: String
    let choices: [String]?
    var id: String { ref }
}
struct WorkBrowser: Codable {
    let uncertain: Bool?
    let active: Bool
    let title, origin, stamp, image, excerpt: String?
    let controls: [PageControl]?
}
struct SandboxInfo: Codable { let engine, network, filesystem, memory, timeout: String }
private struct TurnFrame: Decodable {
    let type: String
    let label: String?
    let delta: String?
    let state: NotebookState?
    let stateETag: String?
    let status: String?
    let messageId: String?
}
struct RoomGuest: Codable {let contact:String;let avatar:AssistantProfile}
struct RoomReply: Codable {let avatar:AssistantProfile}
struct AccountsSummary: Codable {let model:String; let google:Bool; let shop:String?}
struct NotebookState: Codable {
    var allowance:Allowance?
    var guests:[RoomGuest]?
    var savedSites:[String]?
    var connections:AccountsSummary?
    var organizer: Organizer?
    var contacts:[PeerContact]?
    var tools: [ManagedTool]?
    var activity: [ActivityItem]?
    var sandbox: SandboxInfo?
    var browser: WorkBrowser?
    var chatAvailable: Bool?
    var phoneAlertsEnabled:Bool?
    var pushAvailable: Bool?
    var messages: [Entry] = []
    var approvals: [Permission] = []
    var notes: [Note] = []
    var busy = false
    var replying: Bool?
}

private enum Credential {
    static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "personal-chat-agent.mac",
        kSecAttrAccount as String: "owner"
    ]
    static func read() -> String? {
        var q = query
        q[kSecReturnData as String] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    static func save(_ token: String) throws {
        let value = Data(token.utf8)
        let result = SecItemUpdate(query as CFDictionary, [kSecValueData: value] as CFDictionary)
        if result == errSecSuccess { return }
        var item = query
        item[kSecValueData as String] = value
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard result == errSecItemNotFound, SecItemAdd(item as CFDictionary, nil) == errSecSuccess else {
            throw LinkError("기기에 연결 키를 보관하지 못했어요.")
        }
    }
    static func remove() { SecItemDelete(query as CFDictionary) }
}

struct LinkError: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor final class Notebook: ObservableObject {
    @Published private(set) var state = NotebookState()
    @Published private(set) var endpoint: URL?
    @Published private(set) var activity: String?
    @Published private(set) var partial = ""
    @Published private(set) var delivery: String?
    @Published private(set) var decidingId: String?
    @Published private(set) var working = false
    @Published var error: String?
    private let defaults: UserDefaults
    private let network = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
    private var token = ""
    private var cachedRead: (url: URL, key: String, tag: String, state: NotebookState)?
    private var readGeneration=0
    private var refreshing=false
    private var needsRefresh = false
    var demo: Bool { endpoint == nil }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let address = defaults.string(forKey: "mac"), let url = Self.address(address),
           let secret = Credential.read() { endpoint = url; token = secret }
        else { loadDemo() }
    }
    static func address(_ value: String) -> URL? {
        guard let url = URL(string: value.trimmingCharacters(in: .whitespacesAndNewlines)),
              let host = url.host, !host.isEmpty, url.user == nil, url.password == nil,
              url.query == nil, url.fragment == nil,
              url.scheme == "https" || (url.scheme == "http" && ["127.0.0.1","localhost","[::1]"].contains(host))
        else { return nil }
        return url
    }
    func visitRoom(_ contact:String) async throws -> AssistantProfile {
        guard let endpoint,state.contacts?.contains(where:{$0.id==contact}) == true else {throw LinkError("연락처를 확인해 주세요.")}
        var request=URLRequest(url:endpoint.appendingPathComponent("room").appendingPathComponent(contact))
        request.timeoutInterval=12;request.httpMethod="POST";request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
        let (data,response)=try await network.data(for:request)
        guard (response as? HTTPURLResponse)?.statusCode==200 else {throw LinkError("상대 비서의 방 공개 상태를 확인해 주세요.")}
        return try JSONDecoder().decode(RoomReply.self,from:data).avatar
    }
    func fetchFile(_ id: String) async throws -> Data {
        guard let endpoint, UUID(uuidString:id) != nil else { throw LinkError("맥 연결을 확인해 주세요.") }
        var req=URLRequest(url:endpoint.appendingPathComponent("files").appendingPathComponent(id))
        req.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
        let (data,response)=try await network.data(for:req)
        guard (response as? HTTPURLResponse)?.statusCode==200 else { throw LinkError("PDF 파일을 열 수 없어요.") }
        return data
    }
    func importFile(_ url:URL,space:String) async throws {
        guard let endpoint else { throw LinkError("맥을 연결해 주세요.") }
        let accessed=url.startAccessingSecurityScopedResource()
        defer { if accessed {url.stopAccessingSecurityScopedResource()} }
        guard let size=try url.resourceValues(forKeys:[.fileSizeKey]).fileSize, size<=8388608 else { throw LinkError("8MB 이하 파일를 선택해 주세요.") }
        var req=URLRequest(url:endpoint.appendingPathComponent("files"))
        req.httpMethod="POST"
        req.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
        guard let mime=["pdf":"application/pdf","jpg":"image/jpeg","jpeg":"image/jpeg","png":"image/png"][url.pathExtension.lowercased()] else {throw LinkError("PDF·PNG·JPEG를 선택해 주세요.")}; req.setValue(mime,forHTTPHeaderField:"Content-Type")
        req.setValue(space,forHTTPHeaderField:"X-Jjokji-Space")
        req.setValue(url.lastPathComponent.addingPercentEncoding(withAllowedCharacters:.alphanumerics),forHTTPHeaderField:"X-Jjokji-Title")
        let (_,response)=try await network.upload(for:req,fromFile:url)
        guard (response as? HTTPURLResponse)?.statusCode==201 else {throw LinkError("파일 저장 결과를 확인해 주세요.")}
        await refresh()
    }
    func control(_ approval: String, _ lease: String, _ action: String, _ fields: [String:String]) async throws -> OwnerFrame {
        guard let endpoint else { throw LinkError("맥 연결을 확인해 주세요.") }
        var request = URLRequest(url: endpoint.appendingPathComponent("control"), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        request.httpMethod = "POST"
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(fields.merging(["approval":approval,"lease":lease,"action":action]) { _, new in new })
        let (data, response) = try await network.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw LinkError("직접 조작을 열 수 없어요. 현재 작업과 기기 연결을 확인해 주세요.") }
        return try JSONDecoder().decode(OwnerFrame.self, from:data)
    }
    private func read(_ base: URL, _ secret: String, _ path: String, _ body: [String: String]? = nil) async throws -> NotebookState {
        var request = URLRequest(url: base.appendingPathComponent(path))
        request.setValue("Bearer " + secret, forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 135
        let generation=readGeneration
        let previous = cachedRead
        if path == "state", let previous, previous.url == base, previous.key == secret {
            request.setValue(previous.tag, forHTTPHeaderField: "If-None-Match")
        }
        if let body {
            cachedRead = nil
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }
        if path == "messages" || path == "decisions" {
            request.setValue("application/x-ndjson", forHTTPHeaderField:"Accept")
            if path == "messages" { request.setValue("1", forHTTPHeaderField: "X-Chat-Receipts") }
            let (bytes,response) = try await network.bytes(for:request)
            if (response as? HTTPURLResponse)?.statusCode == 200, response.mimeType == "application/x-ndjson" {
                let decoder = JSONDecoder()
                for try await line in bytes.lines where !line.isEmpty {
                    let frame = try decoder.decode(TurnFrame.self,from:Data(line.utf8))
                    switch frame.type {
                    case "receipt":
                        if path == "messages", frame.messageId != nil {
                            if frame.status == "received" { delivery = "전송됨" }
                            if frame.status == "read" { delivery = "읽음" }
                        }
                    case "text":
                        if let delta = frame.delta { activity = nil; partial.append(delta) }
                    case "activity": activity = frame.label
                    case "reset": activity = nil; partial = ""
                    case "state":
                        guard let final = frame.state else { throw LinkError("서버 응답을 확인해 주세요.") }
                        if generation == readGeneration, let tag = frame.stateETag { cachedRead = (base, secret, tag, final) }
                        return final
                    default: continue
                    }
                }
                throw LinkError("응답이 끊겼어요. 새로고침으로 결과를 확인해 주세요.")
            }
            var data = Data()
            for try await byte in bytes { data.append(byte) }
            let value = try decodeState(data, response)
            if generation == readGeneration, let tag = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "X-State-ETag") { cachedRead = (base, secret, tag, value) }
            return value
        }
        let (data, response) = try await network.data(for: request)
        let http = response as? HTTPURLResponse
        if http?.statusCode == 304, let previous, request.value(forHTTPHeaderField: "If-None-Match") == previous.tag {
            return previous.state
        }
        let value = try decodeState(data, response)
        if generation != readGeneration {return value}
        if let tag = http?.value(forHTTPHeaderField: path == "state" ? "ETag" : "X-State-ETag") {
            cachedRead = (base, secret, tag, value)
        } else { cachedRead = nil }
        return value
    }
    private func decodeState(_ data:Data, _ response:URLResponse) throws -> NotebookState {
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            let reason = try? JSONDecoder().decode([String: String].self, from: data)
            throw LinkError(reason?["error"] ?? "맥 샌드박스 응답을 확인해 주세요.")
        }
        return try JSONDecoder().decode(NotebookState.self, from: data)
    }
    func connect(_ address: String, _ key: String) async -> Bool {
        guard !working else { return false }
        guard let url = Self.address(address), key.count >= 32 else {
            error = "맥의 HTTPS 주소와 연결 키를 확인해 주세요."; return false
        }
        readGeneration += 1
        working = true
        defer { working = false }
        do {
            let remote = try await read(url, key, "state")
            try Credential.save(key)
            endpoint = url; token = key; state = remote; needsRefresh = false
            defaults.set(url.absoluteString, forKey: "mac")
            return true
        } catch { self.error = error.localizedDescription; return false }
    }
    func disconnect() {
        guard !working else { return }
        cachedRead = nil
        readGeneration += 1
        Credential.remove(); defaults.removeObject(forKey: "mac")
        endpoint = nil; token = ""; needsRefresh = false; loadDemo()
    }
    func refresh(silent: Bool = false) async {
        guard !working, !refreshing, let endpoint else { return }
        let generation = readGeneration
        let oldTag = cachedRead?.tag
        refreshing = true
        defer { refreshing = false }
        do {
            let updated = try await read(endpoint, token, "state")
            guard generation == readGeneration, self.endpoint == endpoint, !working else { return }
            if oldTag == nil || oldTag != cachedRead?.tag || !silent { state = updated }
            needsRefresh = false
        } catch {
            if !silent && !Task.isCancelled && generation == readGeneration { needsRefresh = true; self.error = error.localizedDescription }
        }
    }
    func send(_ raw: String) async -> Bool {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !working, !state.busy, state.approvals.isEmpty, !text.isEmpty else { return false }
        guard text.count <= 8000 else { error = "메시지를 조금 줄여 주세요."; return false }
        if demo { demoSend(text); persistDemo(); return true }
        var fields=["text":text]; fields["space"]=state.organizer?.active
        return await change("messages", fields)
    }
    func decide(_ item: Permission, approve: Bool) async {
        guard !working, state.approvals.contains(where: { $0.id == item.id }) else { return }
        if demo {
            state.approvals.removeAll { $0.id == item.id }
            if approve { state.notes.insert(Note(id: UUID().uuidString, text: item.detail), at: 0) }
            append("assistant", approve ? "기억해 뒀어요. 보관함에서 다시 볼 수 있어요." : "네, 이 메모는 저장하지 않았어요.")
            persistDemo()
        } else { _ = await change("decisions", ["approvalId": item.id, "decision": approve ? "approve" : "reject"]) }
    }
    func manage(_ fields: [String:String]) async -> Bool {
        guard !working else { return false }
        if !demo { return await change("manage", fields) }
        guard state.approvals.isEmpty else { error = "대기 중인 승인을 먼저 처리해 주세요."; return false }
        if fields["action"] == "clearChat" { state.messages = [] }
        else if let index = state.notes.firstIndex(where: { $0.id == fields["noteId"] && $0.text == fields["expected"] }) {
            if fields["action"] == "forget" { state.notes.remove(at:index) }
            else if fields["action"] == "edit", let text = fields["text"]?.trimmingCharacters(in:.whitespacesAndNewlines), !text.isEmpty, text.count <= 4000 {
                state.notes[index] = Note(id:state.notes[index].id,text:text)
            } else { error = "기억은 1~4000자로 입력해 주세요."; return false }
        } else { error = "보관함을 다시 확인해 주세요."; return false }
        persistDemo()
        return true
    }
    private func change(_ path: String, _ fields: [String: String]) async -> Bool {
        guard let endpoint else { return false }
        if needsRefresh { await refresh(); return false }
        readGeneration += 1
        working = true
        defer { working = false }
        decidingId = fields["approvalId"]
        defer { partial = ""; activity = nil; decidingId = nil; delivery = nil }
        var body = fields
        body["id"] = UUID().uuidString
        do { state = try await read(endpoint, token, path, body); return true }
        catch {
            needsRefresh = true
            self.error = (error as? LinkError)?.errorDescription ?? "처리 결과를 확인하지 못했어요. 대화를 새로고침해 주세요."
            return false
        }
    }
    private func append(_ role: String, _ text: String) {
        state.messages.append(Entry(id: UUID().uuidString, role: role, text: text, readAt: role == "user" ? Date().ISO8601Format() : nil))
    }
    private func demoSend(_ text: String) {
        append("user", text)
        if text.contains("보여") || text.contains("조회") || text.contains("목록") {
            append("assistant", state.notes.isEmpty ? "아직 보관함이 비어 있어요. 기억할 내용을 알려 주세요." : state.notes.map { "• " + $0.text }.joined(separator: "\n"))
        } else if ["메모", "기억", "저장", "적어"].contains(where: text.contains) {
            var note = text
            for suffix in ["기억해 줘", "기억해줘", "메모해 줘", "메모해줘", "저장해 줘", "저장해줘", "적어 줘"] where note.hasSuffix(suffix) {
                note = String(note.dropLast(suffix.count)).trimmingCharacters(in: .whitespacesAndNewlines)
                break
            }
            guard !note.isEmpty else { append("assistant", "어떤 내용을 기억해 둘까요? 내용 뒤에 ‘기억해 줘’라고 적어 주세요."); return }
            let data = try? JSONEncoder().encode(["text": note])
            state.approvals = [Permission(id: UUID().uuidString, tool: "save_note", arguments: String(decoding: data ?? Data(), as: UTF8.self))]
        } else {
            append("assistant", "지금은 체험 모드예요. ‘기차는 창가 좌석을 좋아해. 기억해 줘’처럼 메모를 맡겨 보세요. 자유롭게 대화하려면 내 비서에서 맥을 연결해 주세요.")
        }
    }
    private func loadDemo() {
        state = defaults.data(forKey: "demo").flatMap { try? JSONDecoder().decode(NotebookState.self, from: $0) } ?? NotebookState()
    }
    private func persistDemo() { defaults.set(try? JSONEncoder().encode(state), forKey: "demo") }
}
