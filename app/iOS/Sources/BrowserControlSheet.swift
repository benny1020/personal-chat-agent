import SwiftUI

struct OwnerFrame: Decodable {
  var origin: String?
  var stamp: String?
  var image: String?
  var unchanged: Bool?
}

struct BrowserControlSheet: View {
  @ObservedObject var book: Notebook
  let permission: Permission
  @Environment(\.dismiss) private var dismiss
  @Environment(\.scenePhase) private var scene
  @State private var lease = UUID().uuidString
  @State private var origin: String?
  @State private var stamp: String?
  @State private var pollDelay = 750
  @State private var photo: UIImage?
  @State private var input = ""
  @State private var issue: String?
  @State private var sending = false
  @State private var acquired = false
  @State private var closing = false
  @State private var rememberLogin = false
  @State private var showTools = false
  @State private var zoomScale: CGFloat = 1
  @GestureState private var pinchScale: CGFloat = 1

  var body: some View {
    NavigationStack {
      VStack(alignment: .leading, spacing: 12) {
        if let origin {
          Label(URL(string: origin)?.host ?? origin, systemImage: origin.hasPrefix("https://") ? "lock" : "globe")
            .font(.footnote).foregroundStyle(.secondary).lineLimit(1)
            .accessibilityLabel(origin)
        }
        if let photo, let visibleStamp = stamp, scene == .active {
          GeometryReader { bounds in
            let width = bounds.size.width * min(3, max(1, zoomScale * pinchScale))
            let height = width * photo.size.height / photo.size.width
            ScrollView([.horizontal, .vertical]) {
              Image(uiImage: photo).resizable()
                .frame(width: width, height: height)
                .accessibilityLabel("브라우저 화면")
                .simultaneousGesture(
                  MagnifyGesture()
                    .updating($pinchScale) { value, scale, _ in scale = value.magnification }
                    .onEnded { zoomScale = min(3, max(1, zoomScale * $0.magnification)) }
                )
                .simultaneousGesture(
                  DragGesture(minimumDistance: 18).onEnded { drag in
                    let offset = drag.translation
                    guard zoomScale == 1, pinchScale == 1, abs(offset.height) > abs(offset.width) else { return }
                    let dy = min(700, max(-700, -offset.height * photo.size.height / height))
                    Task { await send("scroll", ["dy": String(Int(dy)), "stamp": visibleStamp]) }
                  }
                )
                .onTapGesture(coordinateSpace: .local) { point in
                  Task {
                    await send("tap", [
                      "stamp": visibleStamp,
                      "x": String(Double(point.x / width)),
                      "y": String(Double(point.y / height)),
                    ])
                  }
                }
            }
            .defaultScrollAnchor(.center)
          }
          HStack(spacing: 8) {
            SecureField("선택한 칸에 입력", text: $input)
              .textInputAutocapitalization(.never).autocorrectionDisabled()
              .submitLabel(.send).onSubmit { submitInput() }
              .padding(.horizontal, 12).frame(minHeight: 44)
              .background(Ink.surface, in: RoundedRectangle(cornerRadius: 14))
            Button("입력") { submitInput() }.disabled(input.isEmpty)
              .frame(minWidth: 44, minHeight: 44)
            Button {
              showTools = true
            } label: {
              Label("브라우저 도구", systemImage: "ellipsis.circle").labelStyle(.iconOnly)
                .frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .confirmationDialog("브라우저 도구", isPresented: $showTools) {
              Button("다음 칸") { Task { await send("key", ["key": "Tab"]) } }
              Button("이전 글자 지우기") { Task { await send("key", ["key": "Backspace"]) } }
              Button("Enter") { Task { await send("key", ["key": "Enter"]) } }
              Button(zoomScale > 1 ? "축소" : "확대") { zoomScale = zoomScale > 1 ? 1 : 2 }
              Button("위로") { Task { await send("scroll", ["dy": "-450"]) } }
              Button("아래로") { Task { await send("scroll", ["dy": "450"]) } }
              if origin?.hasPrefix("https://") == true {
                Button(rememberLogin ? "로그인 기억 해제" : "이 사이트 로그인 기억") { rememberLogin.toggle() }
              }
              Button("취소", role: .cancel) {}
            }
          }
        } else if issue == nil {
          ProgressView(closing ? "대화로 돌아가는 중" : "작업 브라우저 여는 중")
        }
        if let issue {
          Text(issue).font(.footnote)
          Button("새로고침") { Task { await send(acquired ? "frame" : "acquire") } }
        }
        if photo == nil { Spacer(minLength: 0) }
      }.padding().disabled(closing)
        .navigationTitle("직접 조작").navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            Button("닫기") { Task { await finish(resume: false) } }.disabled(closing)
          }
          ToolbarItem(placement: .confirmationAction) {
            Button("다 했어요") { Task { await finish(resume: true) } }.disabled(closing || !acquired)
          }
        }
    }.interactiveDismissDisabled()
      .task(id: scene) {
        guard scene == .active else {
          photo = nil
          stamp = nil
          input = ""
          return
        }
        await send("acquire")
        while !Task.isCancelled && !closing {
          do { try await Task.sleep(for: .milliseconds(pollDelay)) } catch { return }
          if !sending && acquired && issue == nil { await send("frame") }
        }
      }
  }
  private func submitInput() {
    guard !input.isEmpty else { return }
    let value = input
    input = ""
    Task { await send("type", ["text": value]) }
  }
  @MainActor private func send(_ action: String, _ fields: [String: String] = [:]) async {
    if action == "frame", sending { return }
    let seenStamp = fields["stamp"] ?? stamp
    while sending && !closing {
      do { try await Task.sleep(for: .milliseconds(30)) } catch { return }
    }
    guard !closing && !Task.isCancelled else { return }
    sending = true
    defer { sending = false }
    do {
      var payload = fields
      if action == "frame", photo != nil { payload["knownStamp"] = stamp }
      if action != "acquire" && action != "frame" { payload["stamp"] = seenStamp }
      let next = try await book.control(permission.id, lease, action, payload)
      guard !Task.isCancelled && scene == .active else { return }
      guard let nextOrigin = next.origin, let nextStamp = next.stamp else {
        throw LinkError("작업 화면을 다시 열어 주세요.")
      }
      if next.unchanged == true, nextStamp == stamp, photo != nil {
        pollDelay = min(pollDelay * 2, 4000)
      } else {
        guard let image = next.image, let data = Data(base64Encoded: image),
          let decoded = UIImage(data: data) else { throw LinkError("새 화면을 불러오지 못했어요.") }
        if nextOrigin != origin { rememberLogin = false }
        origin = nextOrigin
        stamp = nextStamp
        photo = decoded
        pollDelay = 750
      }
      acquired = true
      issue = nil
    } catch {
      if Task.isCancelled { return }
      issue = error.localizedDescription
      if action == "frame" || action == "acquire" {
        acquired = false
        photo = nil
      }
    }
  }
  @MainActor private func finish(resume: Bool) async {
    guard !closing else { return }
    closing = true
    while sending { try? await Task.sleep(for: .milliseconds(30)) }
    if acquired {
      do { _ = try await book.control(permission.id, lease, "release", [:]) } catch {
        if resume {
          closing = false
          issue = error.localizedDescription
          return
        }
      }
    }
    photo = nil
    input = ""
    if resume {
      while book.working { try? await Task.sleep(for: .milliseconds(40)) }
      if rememberLogin, let origin,
        !(await book.manage(["action": "sessionSave", "origin": origin]))
      {
        acquired = false
        closing = false
        rememberLogin = false
        issue = "사이트 로그인을 저장하지 못했어요. 새로고침한 뒤 계속할 수 있어요."
        return
      }
      await book.decide(permission, approve: true)
    }
    dismiss()
  }
}
