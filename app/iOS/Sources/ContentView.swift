import SwiftUI

enum Shelf: String, CaseIterable, Identifiable {
    case chat = "대화", discover = "둘러보기", archive = "보관함", me = "내 비서"
    var id: Self { self }
    var icon: String {
        switch self { case .chat: "bubble.left"; case .discover: "safari"; case .archive: "tray"; case .me: "person.crop.circle" }
    }
}
private enum Panel: String, Identifiable { case history, connection; var id: Self { self } }

struct ContentView: View {
    @ObservedObject var book: Notebook
    @Environment(\.scenePhase) private var scene
    @State private var shelf: Shelf = .chat
    @State private var panel: Panel?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Namespace private var tabSelection
    @State private var draft = ""
    @State private var outgoing: String?
    private var motion: Animation? { reduceMotion ? nil : .easeOut(duration: 0.20) }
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
        .preferredColorScheme(.light)
        .sheet(item: $panel) { item in
            if item == .history { history }
            else { ConnectionSheet(book: book) }
        }
        .alert("연결 확인", isPresented: Binding(get: { book.error != nil && panel != .connection }, set: { if !$0 { book.error = nil } })) {
            Button("확인") { book.error = nil }
        } message: { Text(book.error ?? "") }
        .task { await book.refresh() }
        .onChange(of: scene) { _, phase in
            if phase == .active { Task { await book.refresh() } }
        }
    }

    private var header: some View {
        HStack {
            Button { typing = false; panel = .history } label: {
                Image(systemName: "clock.arrow.circlepath").frame(width: 44, height: 44)
            }.accessibilityLabel("활동 기록")
            Spacer()
            Button { typing = false; shelf = .me } label: {
                HStack(spacing: 7) {
                    Image(systemName: "paperplane.fill").foregroundStyle(Ink.pine).font(.caption)
                    Text("쪽지").font(.headline.weight(.bold))
                }.padding(.horizontal, 10).frame(minHeight: 44)
            }.accessibilityLabel("쪽지 프로필")
            Spacer()
            Button { typing = false; panel = .connection } label: {
                Image(systemName: book.demo ? "cable.connector" : "desktopcomputer")
                    .frame(width: 44, height: 44)
            }.accessibilityLabel("맥 연결 설정")
        }.buttonStyle(.plain).padding(.horizontal, 14)
    }

    private var tabs: some View {
        HStack(spacing: 0) {
            ForEach(Shelf.allCases) { item in
                Button {
                    typing = false
                    shelf = item
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: item.icon + (shelf == item ? ".fill" : ""))
                            .font(.system(size: 19, weight: .medium))
                        Text(item.rawValue).font(.caption2.weight(shelf == item ? .bold : .medium))
                    }.foregroundStyle(shelf == item ? Ink.pine : Ink.muted)
                        .frame(maxWidth: .infinity, minHeight: 51)
                        .background {
                            if shelf == item {
                                RoundedRectangle(cornerRadius: 17).fill(Ink.sage)
                                    .matchedGeometryEffect(id: "selectedTab", in: tabSelection)
                            }
                        }
                }.buttonStyle(.plain).accessibilityIdentifier("tab." + item.id.rawValue).accessibilityAddTraits(shelf == item ? .isSelected : [])
            }
        }.padding(.horizontal, 15).padding(.vertical, 5)
        .background(Ink.surface).overlay(alignment: .top) { Rectangle().fill(Ink.line).frame(height: 0.6) }
    }

    private var chat: some View {
        VStack(spacing: 0) {
            ScrollViewReader { reader in
                ScrollView {
                    if book.state.messages.isEmpty && book.state.approvals.isEmpty && outgoing == nil { welcome }
                    else {
                        LazyVStack(alignment: .leading, spacing: 14) {
                            ForEach(book.state.messages) { message in bubble(message) }
                            if let outgoing {
                                bubble(Entry(id: "sending", role: "user", text: outgoing))
                            }
                            ForEach(book.state.approvals) { item in
                                approval(item).transition(.opacity)
                            }
                            if book.working || book.state.busy { ProgressView("쪽지가 확인 중이에요").font(.footnote) }
                            Color.clear.frame(height: 1).id("end")
                        }.padding(.horizontal, 20).padding(.vertical, 15)
                    }
                }
                .scrollDismissesKeyboard(.interactively)
                .animation(motion, value: lastItem)
                .refreshable { await book.refresh() }
                .onChange(of: lastItem) { _, _ in
                    withAnimation(motion) { reader.scrollTo("end", anchor: .bottom) }
                }
                .onAppear { if !book.state.messages.isEmpty { reader.scrollTo("end", anchor: .bottom) } }
            }
            composer
        }
    }

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack { Spacer(); Text(book.demo ? "기기에서 체험 중" : "맥 연결됨")
                    .font(.caption.weight(.medium)).foregroundStyle(Ink.pine)
                    .padding(.horizontal, 12).padding(.vertical, 7).background(Ink.sage, in: Capsule()) }
            ZStack {
                Ellipse().fill(Ink.pale).frame(width: 201, height: 148).rotationEffect(.degrees(-13))
                PaperBird(trail: true).frame(maxWidth: 285).frame(height: 165)
            }.frame(maxWidth: .infinity).padding(.vertical, 11)
            Text("무엇을 맡겨 볼까요?").font(.system(.largeTitle, design: .rounded, weight: .bold))
                .fixedSize(horizontal: false, vertical: true)
            Text("기억해 둘 일부터 가볍게 건네주세요.").foregroundStyle(Ink.muted)
                .font(.body).padding(.top, 7).padding(.bottom, 24)
            suggestion("bookmark", "내 취향 기억하기", remember)
            Divider().padding(.leading, 40)
            suggestion("tray", "저장한 메모 꺼내기", recall)
        }.padding(.horizontal, 26).padding(.top, 12).padding(.bottom, 16)
    }

    private func suggestion(_ icon: String, _ label: String, _ text: String) -> some View {
        Button { fill(text) } label: {
            HStack(spacing: 13) {
                Image(systemName: icon).frame(width: 26).foregroundStyle(Ink.pine)
                Text(label).font(.subheadline.weight(.semibold))
                Spacer(); Image(systemName: "arrow.up.left").font(.footnote).foregroundStyle(Ink.muted)
            }.frame(minHeight: 48).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityIdentifier(text == remember ? "suggestion.remember" : "suggestion.recall")
    }
    private func fill(_ text: String) {
        shelf = .chat
        guard book.state.approvals.isEmpty else { typing = false; return }
        draft = text
        typing = true
    }
    private var composer: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField("쪽지에게 말하기", text: $draft, axis: .vertical)
                .textFieldStyle(.plain).lineLimit(1...5).focused($typing).padding(.leading, 17)
                .frame(minHeight: 44)
            Button {
                let submitted = draft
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
                    .frame(width: 40, height: 40)
                    .background(sendable ? Ink.pine : Ink.muted, in: Circle()).frame(width: 44, height: 44)
            }.buttonStyle(.plain).disabled(!sendable).accessibilityLabel("메시지 보내기").accessibilityIdentifier("send")
        }.padding(5).background(Ink.surface, in: RoundedRectangle(cornerRadius: 28))
            .overlay { RoundedRectangle(cornerRadius: 28).strokeBorder(Ink.line) }
            .padding(.horizontal, 15).padding(.top, 5).padding(.bottom, 9)
    }
    private var sendable: Bool {
        outgoing == nil && !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !book.working && !book.state.busy && book.state.approvals.isEmpty
    }
    @ViewBuilder private func bubble(_ entry: Entry) -> some View {
        if entry.role == "status" {
            Text(entry.text).font(.footnote).foregroundStyle(Ink.muted).frame(maxWidth: .infinity)
        } else if entry.role == "user" {
            HStack { Spacer(minLength: 27); Text(entry.text).padding(13).background(Ink.sage, in: RoundedRectangle(cornerRadius: 17)) }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Label("쪽지", systemImage: "paperplane.fill").font(.caption.weight(.bold)).foregroundStyle(Ink.pine)
                Text(entry.text).textSelection(.enabled)
            }.padding(.trailing, 17)
        }
    }
    private func approval(_ item: Permission) -> some View {
        SoftCard(tint: Ink.pale) {
            VStack(alignment: .leading, spacing: 12) {
                Label("승인 요청", systemImage: "hand.raised.fill").font(.caption.weight(.bold)).foregroundStyle(Ink.pine)
                Text(item.tool == "save_note" ? "이대로 기억해 둘까요?" : item.tool).font(.title3.weight(.bold))
                Text(item.detail).font(.body).textSelection(.enabled)
                ViewThatFits {
                    HStack { decisions(item) }
                    VStack(alignment: .leading) { decisions(item) }
                }.disabled(book.working)
            }
        }
    }
    @ViewBuilder private func decisions(_ item: Permission) -> some View {
        Button("승인하기") { Task { await book.decide(item, approve: true) } }.buttonStyle(PillAction(prominent: true))
        Button("거절") { Task { await book.decide(item, approve: false) } }.buttonStyle(PillAction())
    }

    private func pageTitle(_ title: String, _ subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.largeTitle.weight(.bold))
            Text(subtitle).font(.subheadline).foregroundStyle(Ink.muted)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.bottom, 6)
    }
    private var explore: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                pageTitle("둘러보기", "골라서 내 말로 바꿔 보세요.")
                recipe("bookmark.fill", "내 취향 기억하기", "다음에도 기억해 뒀으면 하는 것", remember, Ink.pale)
                recipe("tray.full", "보관함 돌아보기", "쪽지에게 맡겼던 메모 한눈에 보기", recall, Ink.sage)
            }.padding(23)
        }
    }
    private func recipe(_ icon: String, _ title: String, _ detail: String, _ prompt: String, _ tint: Color) -> some View {
        Button { fill(prompt) } label: {
            SoftCard(tint: tint) {
                VStack(alignment: .leading, spacing: 8) {
                    HStack { Image(systemName: icon); Spacer(); Image(systemName: "arrow.up.left") }.foregroundStyle(Ink.pine)
                    Text(title).font(.title3.weight(.bold)).padding(.top, 8)
                    Text(detail).font(.subheadline).foregroundStyle(Ink.muted)
                }
            }
        }.buttonStyle(.plain)
    }
    private var archive: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                pageTitle("보관함", "승인해서 저장한 메모 \(book.state.notes.count)개")
                if book.state.notes.isEmpty {
                    SoftCard {
                        VStack(alignment: .leading, spacing: 12) {
                            Image(systemName: "tray").font(.title2).foregroundStyle(Ink.pine)
                            Text("아직 저장한 메모가 없어요.").font(.headline)
                            Button("첫 메모 작성") { fill(remember) }.buttonStyle(PillAction())
                        }
                    }
                }
                ForEach(book.state.notes) { note in
                    SoftCard { Label { Text(note.text).textSelection(.enabled) } icon: { Image(systemName: "bookmark").foregroundStyle(Ink.pine) } }
                }
            }.padding(23)
        }.refreshable { await book.refresh() }
    }
    private var settings: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                pageTitle("내 비서", "쪽지가 일하는 곳을 관리해요.")
                SoftCard(tint: Ink.sage) {
                    HStack {
                        PaperBird().frame(width: 76, height: 56)
                        VStack(alignment: .leading, spacing: 4) {
                            Text("쪽지").font(.title2.bold())
                            Text(book.demo ? "이 아이폰에서 체험 중" : "내 맥에서 실행 중").font(.footnote).foregroundStyle(Ink.muted)
                        }
                    }
                }
                SoftCard {
                    VStack(alignment: .leading, spacing: 12) {
                        Label("맥 연결", systemImage: "desktopcomputer").font(.headline)
                        Text(book.endpoint?.absoluteString ?? "맥을 연결하면 GPT와 대화하고 맥의 보관함에 메모를 저장할 수 있어요.")
                            .font(.subheadline).foregroundStyle(Ink.muted)
                        Button(book.demo ? "맥 연결하기" : "연결 설정") { panel = .connection }.buttonStyle(PillAction(prominent: true))
                    }
                }
            }.padding(23)
        }
    }
    private var history: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack { Text("활동 기록").font(.title.bold()); Spacer(); Button("닫기") { panel = nil }.buttonStyle(PillAction()) }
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
                                    .font(.caption.weight(.bold)).foregroundStyle(Ink.pine)
                                Text(item.text)
                            }
                        }
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
        }.padding(22).background(Ink.paper).foregroundStyle(Ink.text)
            .presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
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
                Text("맥 서버의 HTTPS 주소와 연결 키를 입력해 주세요. GPT API 키는 맥에서만 설정해요.").foregroundStyle(Ink.muted)
                VStack(alignment: .leading, spacing: 7) {
                    Text("맥 주소").font(.subheadline.bold())
                    TextField("https://", text: $address).textContentType(.URL).autocorrectionDisabled()
                        .textFieldStyle(.plain).padding(13).background(Ink.surface, in: RoundedRectangle(cornerRadius: 12))
                    Text("연결 키").font(.subheadline.bold()).padding(.top, 6)
                    SecureField("맥에서 받은 연결 키", text: $key).textFieldStyle(.plain).padding(13)
                        .background(Ink.surface, in: RoundedRectangle(cornerRadius: 12))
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
