import SwiftUI
import UserNotifications

enum Shelf: String, CaseIterable, Identifiable {
    case chat = "대화", discover = "둘러보기", archive = "보관함", me = "내 비서"
    var id: Self { self }
    var icon: String {
        switch self { case .chat: "bubble.left"; case .discover: "safari"; case .archive: "archivebox"; case .me: "person" }
    }
}
private enum Panel: String, Identifiable { case history, connection; var id: Self { self } }

private struct EndVisible: PreferenceKey {
    static var defaultValue: Bool { false }
    static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
}
struct ContentView: View {
    @ObservedObject var book: Notebook
    @Environment(\.scenePhase) private var scene
    @State private var shelf: Shelf = .chat
    @State private var panel: Panel?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var handoff: Permission?
    @State private var editNote: Note?
    @State private var showTools = false
    @State private var showBrowser = false
    @State private var showSandbox = false
    @State private var showActivity = false
    @State private var showingVoice = false
    @State private var forgetGoogle = false
    @State private var clearChat = false
    @State private var sampleText = ""
    @State private var quickActions = false
    @State private var draft = ""
    @State private var followingReply = true
    @State private var outgoing: String?
    private var motion: Animation? { reduceMotion ? nil : .easeOut(duration: 0.20) }
    private var showsTyping: Bool {
        book.partial.isEmpty && book.activity == nil &&
            (book.delivery == "읽음" || book.decidingId != nil || book.state.replying == true)
    }
    private var lastItem: String {
        book.state.approvals.last?.id ?? outgoing ?? book.state.messages.last?.id ?? ""
    }
    @FocusState private var typing: Bool
    private let remember = "기차는 창가 좌석을 좋아해. 기억해 줘"
    private let recall = "저장한 메모를 보여 줘"

    var body: some View {
        VStack(spacing: 0) {
            header
            Group {
                switch shelf {
            case .chat: chat
            case .discover: explore
            case .archive: archive
            case .me: settings
            }
            }.id(shelf).transition(.opacity)
            if !typing { tabs.transition(.opacity) }
        }
        .animation(motion, value: shelf)
        .background(Ink.paper.ignoresSafeArea()).foregroundStyle(Ink.text)
        .tint(Ink.text)
        .preferredColorScheme(.light)
        .accessibilityHidden(panel == .history)
        .overlay(alignment: .leading) {
            GeometryReader { bounds in
                let width = min(304, bounds.size.width * 0.82)
                ZStack(alignment: .leading) {
                    Color.black.opacity(panel == .history ? 0.16 : 0)
                        .ignoresSafeArea().onTapGesture { panel = nil }.accessibilityHidden(true)
                    if panel == .history {
                        history.frame(width: width).frame(maxHeight: .infinity)
                            .background(Color.white).shadow(color: .black.opacity(0.10), radius: 14)
                            .transition(.move(edge: .leading))
                    }
                }.animation(motion, value: panel == .history)
            }
            .allowsHitTesting(panel == .history)
            .accessibilityHidden(panel != .history)
        }
        .sheet(isPresented: Binding(get: { panel == .connection }, set: { if !$0 { panel = nil } })) {
            ConnectionSheet(book: book)
        }
        .sheet(isPresented:$showingVoice){ VoicePanel(book:book,draft:$draft) }
        .sheet(item: $handoff) { BrowserControlSheet(book: book, permission: $0) }
        .sheet(item: $editNote) { note in MemoryEditor(book:book, note:note) }
        .confirmationDialog("대화 기록을 지울까요?", isPresented:$clearChat, titleVisibility:.visible) {
            Button("대화 지우기", role:.destructive) { Task { _ = await book.manage(["action":"clearChat"]) } }
        } message: { Text("대화와 다음 답변에 쓰는 문맥을 지웁니다. 보관함의 기억은 따로 관리합니다.") }
        .alert("작업 확인", isPresented: Binding(get: { book.error != nil && panel != .connection }, set: { if !$0 { book.error = nil } })) {
            Button("확인") { book.error = nil }
        } message: { Text(book.error ?? "") }
        .onReceive(NotificationCenter.default.publisher(for:.init("JjokjiPushToken"))) { note in
            if let token=note.object as? String { Task { _ = await book.manage(["action":"phoneAlerts","device":token]) } }
        }
        .onReceive(NotificationCenter.default.publisher(for:.init("JjokjiPushIssue"))) { note in book.error=note.object as? String }
        .task(id:scene) {
            guard scene == .active else { return }
            await book.refresh()
            while !Task.isCancelled {
                do {try await Task.sleep(for:.seconds(5))}catch{return}
                if handoff == nil {await book.refresh(silent:true)}
            }
        }
    }

    private var header: some View {
        ZStack {
            Button { typing = false; shelf = .me } label: {
                HStack(spacing: 5) {
                    Companion().hueRotation(.degrees(book.state.organizer?.profile?.color == "berry" ? 215 : book.state.organizer?.profile?.color == "sky" ? 95 : 0)).frame(width: 31, height: 31)
                    Text(book.state.organizer?.profile?.name ?? "쪽지").font(.subheadline.weight(.semibold))
                }.frame(minHeight: 44)
            }.accessibilityLabel("쪽지 프로필")
            HStack {
                Button { typing = false; panel = .history } label: {
                    Image(systemName: "line.3.horizontal").font(.body)
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }.accessibilityLabel("활동 기록")
                Spacer()
            }.padding(.horizontal, 8)
        }.buttonStyle(.plain)
    }

    private var tabs: some View {
        HStack(spacing: 0) {
            ForEach(Shelf.allCases) { item in
                Button {
                    typing = false
                    shelf = item
                } label: {
                    Image(systemName: item.icon + (shelf == item ? ".fill" : ""))
                        .font(.system(size: 19, weight: .semibold))
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .foregroundStyle(shelf == item ? Ink.text : Ink.muted)
                        .contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel(item.rawValue)
                    .accessibilityIdentifier("tab." + item.id.rawValue)
                    .accessibilityAddTraits(shelf == item ? .isSelected : [])
            }
        }.frame(maxWidth: 256)
            .padding(.horizontal, 16).padding(.top, 3).padding(.bottom, 1)
    }

    private var chat: some View {
        VStack(spacing: 0) {
            GeometryReader { viewport in
            ScrollViewReader { reader in
                ScrollView {
                    if book.state.messages.isEmpty && book.state.approvals.isEmpty && outgoing == nil {
                        welcome.frame(minHeight: viewport.size.height, alignment: .bottomLeading)
                    }
                    else {
                        LazyVStack(alignment: .leading, spacing: 14) {
                            let lastUser = book.state.messages.last { $0.role == "user" }?.id
                            ForEach(book.state.messages) { message in
                                if message.id == lastUser, outgoing == nil, message.readAt != nil {
                                    sentBubble(message, delivery: "읽음")
                                } else { bubble(message) }
                            }
                            if let outgoing {
                                sentBubble(Entry(id: "sending", role: "user", text: outgoing), delivery: book.delivery ?? "전송 중")
                            }
                            ForEach(book.state.approvals.filter { $0.id != book.decidingId }) { item in
                                approval(item).transition(.opacity)
                            }
                            if !book.partial.isEmpty {
                                bubble(Entry(id:"partial",role:"assistant",text:book.partial)).accessibilityIdentifier("streamingReply")
                            }
                            if let activity = book.activity {
                                Text(activity).font(.footnote).foregroundStyle(Ink.muted)
                            } else if showsTyping {
                                ReplyIndicator().transition(.opacity)
                            }
                            Color.clear.frame(height: 1).id("end").background(GeometryReader { marker in
                                Color.clear.preference(key:EndVisible.self, value: marker.frame(in:.named("chatScroll")).minY <= viewport.size.height + 50)
                            })
                        }.padding(.horizontal, 18).padding(.vertical, 12)
                            .frame(minHeight: viewport.size.height, alignment: .bottomLeading)
                    }
                }
                .coordinateSpace(name:"chatScroll")
                .simultaneousGesture(DragGesture(minimumDistance:12).onChanged { if $0.translation.height > 12 { followingReply = false } })
                .onPreferenceChange(EndVisible.self) { if $0 { followingReply = true } }
                .onChange(of: showsTyping) { _, visible in
                    if followingReply && visible { reader.scrollTo("end", anchor: .bottom) }
                }
                .onChange(of: book.partial) { _, value in
                    if followingReply && !value.isEmpty { reader.scrollTo("end",anchor:.bottom) }
                }
                .scrollDismissesKeyboard(.interactively)
                .animation(motion, value: lastItem)
                .refreshable { await book.refresh() }
                .onChange(of: lastItem) { _, _ in
                    if followingReply { withAnimation(motion) { reader.scrollTo("end", anchor: .bottom) } }
                }
                .onAppear { if !book.state.messages.isEmpty { reader.scrollTo("end", anchor: .bottom) } }
            }
            }
            composer
        }
    }

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(book.demo ? "무엇을 기억해 둘까요?" : "무엇을 맡길까요?")
                .font(.title2.weight(.semibold))
            Button {
                fill(book.demo ? remember : "저녁 6시 반에 한 명 예약해 줘.")
            } label: {
                HStack(spacing: 6) {
                    Text(book.demo ? "내 취향 기억하기" : "예약 맡기기")
                    Image(systemName: "arrow.up.left").font(.caption)
                }.font(.subheadline).foregroundStyle(Ink.muted)
                    .frame(minHeight: 44).contentShape(Rectangle())
            }.buttonStyle(.plain)
                .accessibilityIdentifier(book.demo ? "suggestion.remember" : "suggestion.booking")
        }.padding(.horizontal, 21).padding(.bottom, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func fill(_ text: String) {
        shelf = .chat
        guard book.state.approvals.isEmpty else { typing = false; return }
        draft = text
        typing = false
    }
    private var composer: some View {
        HStack(alignment: .bottom, spacing: 0) {
            Button { typing = false; quickActions = true } label: {
                Image(systemName: "plus").font(.body).frame(width: 44, height: 44).contentShape(Rectangle())
            }.buttonStyle(.plain).accessibilityLabel("대화 도구")
                .confirmationDialog("대화 도구", isPresented: $quickActions) {
                    Button("음성으로 대화") { showingVoice=true }
                    Button("내 취향 기억하기") { fill(remember) }
                    Button("저장한 메모 꺼내기") { fill(recall) }
                    Button("맥 연결") { panel = .connection }
                }
            TextField("메시지 보내기", text: $draft, axis: .vertical)
                .accessibilityIdentifier("draft")
                .textFieldStyle(.plain).lineLimit(1...5).focused($typing)
                .frame(minHeight: 44)
            Button {
                let submitted = draft
                followingReply = true
                outgoing = submitted
                draft = ""
                typing = false
                Task {
                    let accepted = await book.send(submitted)
                    outgoing = nil
                    if !accepted && draft.isEmpty { draft = submitted }
                }
            } label: {
                Image(systemName: "arrow.up").font(.headline.weight(.bold)).foregroundStyle(.white)
                    .frame(width: 34, height: 34)
                    .background(Ink.text.opacity(sendable ? 1 : 0.62), in: Circle()).frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }.buttonStyle(.plain).disabled(!sendable).accessibilityLabel("메시지 보내기").accessibilityIdentifier("send")
        }.padding(3).background(Ink.surface, in: RoundedRectangle(cornerRadius: 24))
            .padding(.horizontal, 12).padding(.top, 4).padding(.bottom, 5)
    }
    private var sendable: Bool {
        outgoing == nil && !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !book.working && !book.state.busy && book.state.approvals.isEmpty
    }
    private func sentBubble(_ message: Entry, delivery: String) -> some View {
        VStack(alignment: .trailing, spacing: 3) {
            bubble(message)
            Text(delivery).font(.caption2).foregroundStyle(Ink.muted)
                .padding(.trailing, 3).accessibilityIdentifier("messageDelivery")
                .contentTransition(.opacity).animation(motion, value: delivery)
        }
    }
    @ViewBuilder private func bubble(_ entry: Entry) -> some View {
        if entry.role == "status" {
            Text(entry.text).font(.footnote).foregroundStyle(Ink.muted).frame(maxWidth: .infinity)
        } else {
            HStack {
                if entry.role == "user" { Spacer(minLength: 35) }
                Text(entry.text).textSelection(.enabled)
                    .padding(.horizontal, 13).padding(.vertical, 10)
                    .background(entry.role == "user" ? Ink.outgoing : .clear,
                                in: RoundedRectangle(cornerRadius: 21))
                if entry.role != "user" { Spacer(minLength: 35) }
            }
        }
    }
    private func approval(_ item: Permission) -> some View {
        SoftCard {
            VStack(alignment: .leading, spacing: 10) {
                if item.tool == "browser_act", item.display != nil {
                    let lines = item.detail.split(separator: "\n", maxSplits: 1)
                    Text(String(lines.first ?? "")).font(.headline)
                    if lines.count > 1 {
                        Text(String(lines[1])).font(.subheadline).foregroundStyle(Ink.muted).textSelection(.enabled)
                    }
                    if let encoded = book.state.browser?.image {
                        BrowserPhoto(encoded: encoded, compact: true).equatable()
                    }
                } else {
                    Text(book.state.tools?.first(where:{$0.id==item.tool && item.display != nil && !item.tool.hasPrefix("browser_")})?.title ?? item.title).font(.headline)
                    Text(item.detail).font(.subheadline).textSelection(.enabled)
                }
                if item.tool == "browser_handoff" { Button("브라우저 열기") { handoff = item }.buttonStyle(PillAction(prominent: true)) }
                HStack(spacing: 14) {
                    Button(item.tool == "browser_handoff" ? "입력 완료 · 계속" : "승인하기") {
                        Task { await book.decide(item, approve: true) }
                    }.buttonStyle(PillAction(prominent: true))
                    Button("거절") { Task { await book.decide(item, approve: false) } }
                        .font(.subheadline).frame(minHeight: 44)
                }.disabled(book.working)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func pageTitle(_ title: String, _ subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.title2.weight(.bold))
            Text(subtitle).font(.subheadline).foregroundStyle(Ink.muted)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.bottom, 6)
    }
    private var explore: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text("둘러보기").font(.title2.weight(.bold)).padding(.bottom, 10)
                if let data=book.state.organizer {FeedPanel(book:book,data:data)}
                recipe("🚆", "내 취향을 기억해 둘 수 있어요.", "기차를 탈 때 선호하는 자리를 알려주세요. 보관함에서 다시 꺼내볼 수 있어요.", remember)
                Divider()
                recipe("🗂️", "저장한 메모를 찾아드릴게요.", "전에 기억해 달라고 한 내용을 대화에서 함께 확인해요.", recall)
            }.padding(.horizontal, 18).padding(.top, 8)
        }
    }
    private func recipe(_ symbol: String, _ title: String, _ detail: String, _ prompt: String) -> some View {
        Button { fill(prompt) } label: {
            HStack(alignment: .top, spacing: 12) {
                Text(symbol).font(.title2).frame(width: 32).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 5) {
                    Text(title).font(.body.weight(.semibold))
                    Text(detail).font(.subheadline).foregroundStyle(Ink.muted)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }.padding(.vertical, 15).contentShape(Rectangle())
        }.buttonStyle(.plain)
            .accessibilityIdentifier(prompt == remember ? "recipe.remember" : "recipe.recall")
    }
    private var archive: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                pageTitle("보관함", "승인해서 저장한 메모 \(book.state.notes.count)개")
                if let organizer = book.state.organizer { LibraryPanel(book:book,data:organizer) }
                if book.state.notes.isEmpty && book.state.organizer?.items.isEmpty != false && book.state.organizer?.jobs.isEmpty != false {
                    SoftCard {
                        VStack(alignment: .leading, spacing: 12) {
                            Image(systemName: "tray").font(.title2).foregroundStyle(Ink.text)
                            Text("아직 저장한 메모가 없어요.").font(.headline)
                            Button("첫 메모 작성") { fill(remember) }.buttonStyle(PillAction())
                        }
                    }
                }
                ForEach(book.state.notes) { note in
                    SoftCard {
                        VStack(alignment:.leading,spacing:8) {
                            if note.source=="google" {Text("Google에서 가져온 기억").font(.caption).foregroundStyle(Ink.muted)}
                            Label { Text(note.text).textSelection(.enabled) } icon: { Image(systemName:"bookmark") }
                            Button("기억 편집") { editNote = note }.buttonStyle(PillAction())
                        }
                    }
                }
            }.padding(23)
        }.refreshable { await book.refresh() }
    }
    private var settings: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("내 비서").font(.title2.weight(.bold))
                HStack {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(book.demo ? "이 아이폰에서 체험 중" : "맥에 연결됨").font(.headline)
                        if let endpoint = book.endpoint {
                            Text(endpoint.host ?? endpoint.absoluteString).font(.footnote).foregroundStyle(Ink.muted)
                        }
                    }
                    Spacer()
                    Button(book.demo ? "맥 연결하기" : "연결 설정") { panel = .connection }
                        .buttonStyle(PillAction(prominent: book.demo))
                }.padding(.vertical, 8)
                if let browser = book.state.browser {
                    DisclosureGroup("작업 브라우저", isExpanded: $showBrowser) {
                        WorkBrowserPanel(book: book, view: browser)
                    }
                }
                if book.state.pushAvailable == true {
                    if book.state.phoneAlertsEnabled == true {
                        Button("작업 알림 끄기"){Task {if await book.manage(["action":"phoneAlerts","device":""]){UIApplication.shared.unregisterForRemoteNotifications()}}}
                    }else {Button("이 아이폰에서 작업 알림 받기") {
                        Task {
                            if (try? await UNUserNotificationCenter.current().requestAuthorization(options:[.alert,.sound])) == true {
                                UIApplication.shared.registerForRemoteNotifications()
                            } else { book.error="설정에서 쪽지 알림을 허용해 주세요." }
                        }
                    }}
                }
                if let allowance=book.state.allowance {SpendingPanel(book:book,allowance:allowance)}
                if let sites=book.state.savedSites, !sites.isEmpty {DisclosureGroup("기억한 사이트 로그인"){ForEach(sites,id:\.self){origin in Button(origin+" 연결 지우기"){Task {_ = await book.manage(["action":"sessionForget","origin":origin])}}}}}
                if let c=book.state.connections {DisclosureGroup("연결 서비스"){ VStack(alignment:.leading,spacing:6){Text(c.model);Text(c.google ? "Google · 맥에서 설정됨" : "Google · 설정 전");Text(c.shop ?? "결제 매장 · 설정 전")}.frame(maxWidth:.infinity,alignment:.leading) }}
                if let profile=book.state.organizer?.profile {ProfilePanel(book:book,profile:profile)}
                if !book.demo { DisclosureGroup("계정에서 가져온 기억") {Button("Google 자료와 관련 기억 지우기",role:.destructive){forgetGoogle=true}}.confirmationDialog("Google에서 가져온 문서·기억과 관련 대화를 지울까요?",isPresented:$forgetGoogle){Button("지우기",role:.destructive){Task {_ = await book.manage(["action":"forgetGoogle"])}}} }
                ForEach(book.state.contacts ?? []) { contact in ContactRow(book:book,contact:contact) }
                management
            }.padding(23)
        }
    }
    @ViewBuilder private var management: some View {
        Divider()
        if let tools = book.state.tools {
            DisclosureGroup("도구 권한", isExpanded: $showTools) {
                VStack(alignment: .leading, spacing: 12) {
                    if let data=book.state.organizer {
                        Picker("자율성",selection:Binding(get:{data.preset},set:{ value in Task { _ = await book.manage(["action":"preset","level":value]) } })) {
                            Text("사용자 설정").tag("custom"); Text("최소").tag("low"); Text("기본").tag("balanced"); Text("높음").tag("high")
                        }.pickerStyle(.menu)
                    }

                    ForEach(tools) { tool in
                        Divider()
                        VStack(alignment:.leading,spacing:4) {
                            Text(tool.title).font(.subheadline.bold())
                            Text(tool.scope).font(.caption).foregroundStyle(Ink.muted)
                            Picker(tool.title + " 권한", selection:Binding(get:{tool.mode},set:{ mode in
                                Task { _ = await book.manage(["action":"policy","tool":tool.id,"mode":mode]) }
                            })) {
                                Text("차단").tag("off"); Text("건별 승인").tag("ask"); if tool.id != "browser_handoff" && tool.mustConfirm != true { Text("자동 실행").tag("auto") }
                            }.pickerStyle(.segmented)
                                .accessibilityLabel(tool.title + " 권한").accessibilityIdentifier("policy." + tool.id)
                                .disabled(book.working)
                        }
                    }
                }
            }
        }
        if book.state.chatAvailable == false {
            Text("GPT 대화를 쓰려면 맥에서 API를 연결해 주세요.").font(.footnote)
        }
        if let sandbox = book.state.sandbox {
            Divider()
            DisclosureGroup("샌드박스", isExpanded: $showSandbox) {
                VStack(alignment: .leading, spacing: 8) {
                    Text([sandbox.engine,"네트워크 " + sandbox.network,sandbox.memory,sandbox.timeout].joined(separator:" · ")).font(.subheadline)
                    Text(sandbox.filesystem).font(.footnote)
                    TextField("분석할 글",text:$sampleText,axis:.vertical).textFieldStyle(.roundedBorder)
                    Button("격리 분석 실행") {
                        let input = sampleText
                        Task { if await book.manage(["action":"analyze","text":input]), sampleText == input { sampleText = "" } }
                    }.buttonStyle(PillAction()).disabled(book.working || sampleText.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                    if let result = book.state.messages.last(where:{$0.role == "status" && $0.text.hasPrefix("격리 분석 결과")}) { Text(result.text).font(.footnote) }
                }
            }
            Divider()
            DisclosureGroup("최근 실행 기록", isExpanded: $showActivity) {
                VStack(alignment:.leading,spacing:9) {
                    if book.state.activity?.isEmpty != false { Text("아직 실행한 작업이 없어요.").font(.footnote) }
                    ForEach(Array((book.state.activity ?? []).prefix(12))) { item in
                        let title = book.state.tools?.first(where:{$0.id == item.tool})?.title ?? (item.tool == "memory" ? "기억 관리" : "맥 서비스")
                        HStack { Text(title); Spacer(); Text(item.label).foregroundStyle(Ink.muted) }.font(.footnote)
                    }
                }
            }
        }
        Divider()
        Button("대화 기록 지우기") { clearChat = true }
            .font(.subheadline).foregroundStyle(Ink.muted).frame(minHeight: 44)
    }
    private var history: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack { Text("활동 기록").font(.title.bold()); Spacer(); Button("닫기") { panel = nil }.buttonStyle(PillAction()) }
            if let data=book.state.organizer { SpacesMenu(book:book,data:data) }
            ForEach(Shelf.allCases) { item in
                Button {
                    panel = nil
                    shelf = item
                } label: {
                    Label(item.rawValue, systemImage: item.icon)
                        .frame(maxWidth: .infinity, minHeight: 38, alignment: .leading)
                }.buttonStyle(.plain)
            }
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if book.state.messages.isEmpty { Text("첫 대화를 시작하면 여기에 표시돼요.").foregroundStyle(Ink.muted) }
                    if !book.state.approvals.isEmpty {
                        Button("대기 중인 승인 보기") { panel = nil; shelf = .chat }.buttonStyle(PillAction(prominent: true))
                    }
                    ForEach(book.state.messages.reversed()) { item in
                        SoftCard {
                            VStack(alignment: .leading, spacing: 5) {
                                Text(item.role == "user" ? "나" : item.role == "status" ? "작업 상태" : "쪽지")
                                    .font(.caption.weight(.bold)).foregroundStyle(Ink.text)
                                Text(item.text)
                            }
                        }
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
        }.padding(18).frame(maxHeight: .infinity, alignment: .top).background(Ink.paper).foregroundStyle(Ink.text)
    }
}

private struct MemoryEditor: View {
    @ObservedObject var book: Notebook
    let note: Note
    @Environment(\.dismiss) private var dismiss
    @State private var text: String
    @State private var forget = false
    init(book: Notebook, note: Note) {
        self.book = book; self.note = note; _text = State(initialValue:note.text)
    }
    var body: some View {
        Form {
            Section("기억 내용") { TextField("기억 내용",text:$text,axis:.vertical).lineLimit(2...8).accessibilityLabel("기억 내용").accessibilityIdentifier("memoryText") }
            Button("수정 저장") { change("edit") }.disabled(book.working || text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
            Button("이 기억 삭제",role:.destructive) { forget = true }
            Button("닫기") { dismiss() }
            if let error = book.error { Text(error).foregroundStyle(.red) }
        }.presentationDetents([.medium,.large])
        .confirmationDialog("이 기억을 삭제할까요?",isPresented:$forget,titleVisibility:.visible) {
            Button("기억 삭제",role:.destructive) { change("forget") }
        } message: { Text("기존 대화는 내 비서에서 따로 지울 수 있어요.") }
    }
    private func change(_ action: String) {
        var fields = ["action":action,"noteId":note.id,"expected":note.text]
        if action == "edit" { fields["text"] = text }
        Task { if await book.manage(fields) { dismiss() } }
    }
}

struct ConnectionSheet: View {
    @ObservedObject var book: Notebook
    @Environment(\.dismiss) private var dismiss
    @State private var address = ""
    @State private var key = ""
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack { Text("맥 연결").font(.title.bold()); Spacer(); Button("닫기") { dismiss() }.buttonStyle(PillAction()) }
                Text("맥 샌드박스의 HTTPS 주소와 연결 키를 입력해 주세요. GPT API 키는 맥에서만 설정해요.").foregroundStyle(Ink.muted)
                VStack(alignment: .leading, spacing: 7) {
                    Text("맥 주소").font(.subheadline.bold())
                    TextField("https://", text: $address).textContentType(.URL).autocorrectionDisabled()
                        .textFieldStyle(.plain).padding(13).background(Color(white: 0.95), in: RoundedRectangle(cornerRadius: 12))
                    Text("연결 키").font(.subheadline.bold()).padding(.top, 6)
                    SecureField("맥에서 받은 연결 키", text: $key).textFieldStyle(.plain).padding(13)
                        .background(Color(white: 0.95), in: RoundedRectangle(cornerRadius: 12))
                }
                if let error = book.error { Text(error).font(.footnote).foregroundStyle(.red) }
                Button(book.working ? "연결 중…" : "연결 확인") {
                    Task { if await book.connect(address, key) { book.error = nil; dismiss() } }
                }.buttonStyle(PillAction(prominent: true)).disabled(book.working || address.isEmpty || key.isEmpty)
                if !book.demo {
                    Button("연결 해제") { book.disconnect(); dismiss() }.buttonStyle(PillAction()).disabled(book.working)
                }
            }.padding(22).frame(maxWidth: .infinity, alignment: .leading)
        }.background(Ink.paper).foregroundStyle(Ink.text)
            .onAppear { address = book.endpoint?.absoluteString ?? ""; book.error = nil }
            .presentationDetents([.large]).presentationDragIndicator(.visible)
    }
}

private struct BrowserPhoto: View, Equatable {
    let encoded: String
    var compact = false
    @State private var expanded = false

    static func == (lhs: Self, rhs: Self) -> Bool { lhs.encoded == rhs.encoded && lhs.compact == rhs.compact }

    var body: some View {
        if let data = Data(base64Encoded: encoded), let photo = UIImage(data: data) {
            Button {
                expanded = true
            } label: {
                if compact {
                    GeometryReader { bounds in
                        Image(uiImage: photo).resizable()
                            .frame(width: bounds.size.width, height: bounds.size.width * photo.size.height / photo.size.width)
                    }
                    .frame(height: 86).clipped()
                    .overlay(alignment: .bottomTrailing) {
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .font(.caption).padding(6).background(.regularMaterial, in: Circle()).padding(5)
                    }
                } else {
                    Image(uiImage: photo).resizable().scaledToFit()
                }
            }
            .buttonStyle(.plain).clipShape(RoundedRectangle(cornerRadius: 10))
            .accessibilityLabel("작업 사이트 화면 확대").accessibilityIdentifier("browserScreenshot")
            .sheet(isPresented: $expanded) {
                NavigationStack {
                    SitePhotoViewer(photo: photo).id(encoded)
                    .navigationTitle("작업 사이트").navigationBarTitleDisplayMode(.inline)
                    .toolbar { Button("닫기") { expanded = false }.accessibilityIdentifier("closeBrowserPhoto") }
                }
                .presentationDragIndicator(.visible)
            }
        }
    }
}

private struct SitePhotoViewer: UIViewRepresentable {
    let photo: UIImage

    func makeUIView(context: Context) -> ZoomView { ZoomView(photo: photo) }
    func updateUIView(_ view: ZoomView, context: Context) {}

    final class ZoomView: UIScrollView, UIScrollViewDelegate {
        private let photoView: UIImageView
        private var laidOutSize: CGSize = .zero

        init(photo: UIImage) {
            photoView = UIImageView(image: photo)
            super.init(frame: .zero)
            contentInsetAdjustmentBehavior = .never
            delegate = self
            photoView.frame = CGRect(origin: .zero, size: photo.size)
            contentSize = photo.size
            addSubview(photoView)
            accessibilityIdentifier = "browserPhotoCanvas"
            photoView.isAccessibilityElement = true
            photoView.accessibilityLabel = "작업 사이트의 최근 화면"
            let tap = UITapGestureRecognizer(target: self, action: #selector(toggleZoom(_:)))
            tap.numberOfTapsRequired = 2
            addGestureRecognizer(tap)
        }
        required init?(coder: NSCoder) { fatalError("Use init(photo:)") }

        override func layoutSubviews() {
            super.layoutSubviews()
            guard bounds.size != laidOutSize, bounds.width > 0, bounds.height > 0,
                  let size = photoView.image?.size else { return }
            laidOutSize = bounds.size
            let fit = min(bounds.width / size.width, bounds.height / size.height)
            maximumZoomScale = max(1, fit * 3)
            minimumZoomScale = fit
            setZoomScale(fit, animated: false)
            setContentOffset(.zero, animated: false)
        }
        func viewForZooming(in scrollView: UIScrollView) -> UIView? { photoView }
        func scrollViewDidZoom(_ scrollView: UIScrollView) {
            accessibilityValue = "\(Int((100 * zoomScale / minimumZoomScale).rounded()))%"
        }
        @objc private func toggleZoom(_ sender: UITapGestureRecognizer) {
            if zoomScale > minimumZoomScale * 1.05 {
                setZoomScale(minimumZoomScale, animated: true)
                return
            }
            let anchor = sender.location(in: photoView)
            let factor = min(maximumZoomScale, minimumZoomScale * 2.5)
            let width = bounds.width / factor, height = bounds.height / factor
            zoom(to: CGRect(x: anchor.x - width / 2, y: anchor.y - height / 2,
                            width: width, height: height), animated: true)
        }
    }
}

private struct WorkBrowserPanel: View {
    @ObservedObject var book: Notebook
    let view: WorkBrowser
    @State private var url = ""
    @State private var ref = ""
    @State private var operation = "click"
    @State private var value = ""
    private var items: [PageControl] { view.controls ?? [] }
    private var selected: PageControl? { items.first { $0.ref == ref } ?? items.first }
    private func run(_ fields:[String:String]) { Task { _ = await book.manage(fields) } }
    private func choose(_ item:PageControl?) {
        ref = item?.ref ?? ""
        operation = ["textbox":"fill","searchbox":"fill","spinbutton":"fill","combobox":"select","checkbox":"check","radio":"check"][item?.role ?? ""] ?? "click"
        value = ""
    }
    var body: some View {
        SoftCard {
            VStack(alignment:.leading,spacing:10) {
                Label("작업 브라우저",systemImage:"globe").font(.headline)
                if view.active {
                    Text(view.title ?? "").font(.subheadline.bold())
                    Text(view.origin ?? "").font(.caption).foregroundStyle(Ink.muted)
                    if let encoded = view.image { BrowserPhoto(encoded:encoded).equatable() }
                    if let excerpt = view.excerpt, !excerpt.isEmpty {
                        DisclosureGroup("페이지 내용") { Text(excerpt).font(.footnote).textSelection(.enabled) }
                    }
                    HStack {
                        Button("화면 갱신") { run(["action":"browserRead"]) }
                        Button("창 닫기") { run(["action":"browserClose"]) }
                    }.buttonStyle(PillAction())
                    if view.uncertain == true { Text("처리 여부를 확인 중이에요. 창에서 결과를 확인해 주세요.").font(.footnote) }
                    else if book.state.approvals.isEmpty, let selected, let stamp = view.stamp {
                        Picker("페이지 항목",selection:Binding(get:{selected.ref},set:{id in choose(items.first { $0.ref == id })})) {
                            ForEach(items) { Text($0.label).tag($0.ref) }
                        }
                        Picker("동작",selection:$operation) {
                            Text("누르기").tag("click"); Text("입력").tag("fill"); Text("선택").tag("select")
                            Text("체크").tag("check"); Text("체크 해제").tag("uncheck")
                        }
                        if operation == "select", let choices = selected.choices, !choices.isEmpty {
                            Picker("선택할 값",selection:$value) { Text("값 선택").tag(""); ForEach(Array(choices.enumerated()), id:\.offset) { _, choice in Text(choice).tag(choice) } }
                        } else if ["fill","select"].contains(operation) { TextField("입력하거나 선택할 값",text:$value).textFieldStyle(.roundedBorder) }
                        Button("동작 실행") { run(["action":"browserAct","stamp":stamp,"ref":selected.ref,"operation":operation,"value":value]) }.buttonStyle(PillAction(prominent:true))
                    } else if !book.state.approvals.isEmpty { Text("대화에서 승인 요청을 확인해 주세요.").font(.footnote) }
                } else {
                    TextField("예약 사이트 주소",text:$url).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().textFieldStyle(.roundedBorder)
                    Button("브라우저 열기") { run(["action":"browserOpen","url":url.trimmingCharacters(in:.whitespacesAndNewlines)]) }.buttonStyle(PillAction(prominent:true)).disabled(url.isEmpty)
                }
            }.frame(maxWidth:.infinity,alignment:.leading)
            .disabled(book.working)
            .onChange(of:view.stamp,initial:true) { _,_ in choose(items.first) }
        }
    }
}
