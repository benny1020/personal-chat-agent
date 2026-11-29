import SwiftUI

struct OwnerFrame: Decodable {
  var origin: String?
  var stamp: String?
  var image: String?
}

struct BrowserControlSheet: View {
  @ObservedObject var book: Notebook
  let permission: Permission
  @Environment(\.dismiss) private var dismiss
  @Environment(\.scenePhase) private var scene
  @State private var lease = UUID().uuidString
  @State private var frame = OwnerFrame()
  @State private var photo: UIImage?
  @State private var input = ""
  @State private var issue: String?
  @State private var sending = false
  @State private var acquired = false
  @State private var closing = false
  @State private var rememberLogin = false
  @State private var zoom = false

  var body: some View {
    NavigationStack {
      VStack(alignment: .leading, spacing: 12) {
        if let origin = frame.origin {
          Text(origin).font(.footnote).foregroundStyle(.secondary)
          if origin.hasPrefix("https://") {
            Toggle("이 사이트 로그인 기억", isOn: $rememberLogin).font(.footnote)
          }
        }
        if let photo, scene == .active {
          GeometryReader { bounds in
            let width = bounds.size.width * (zoom ? 2 : 1)
            ScrollView([.horizontal, .vertical]) {
              Image(uiImage: photo).resizable()
                .frame(width: width, height: width * photo.size.height / photo.size.width)
                .accessibilityLabel("브라우저 화면")
                .onTapGesture(coordinateSpace: .local) { point in
                  Task {
                    await send(
                      "tap",
                      [
                        "x": String(Double(point.x / width)),
                        "y": String(
                          Double(point.y / (width * photo.size.height / photo.size.width))),
                      ])
                  }
                }
            }
          }
          HStack {
            Button(zoom ? "축소" : "확대") { zoom.toggle() }
            Spacer()
            Button("위로") { Task { await send("scroll", ["dy": "-450"]) } }
            Button("아래로") { Task { await send("scroll", ["dy": "450"]) } }
          }
          HStack {
            SecureField("선택한 칸에 입력", text: $input)
              .textInputAutocapitalization(.never).autocorrectionDisabled().textFieldStyle(
                .roundedBorder)
            Button("입력") {
              let value = input
              input = ""
              Task { await send("type", ["text": value]) }
            }.disabled(input.isEmpty)
          }
          HStack {
            Button("이전 글자 지우기") { Task { await send("key", ["key": "Backspace"]) } }
            Spacer()
            Button("다음 칸") { Task { await send("key", ["key": "Tab"]) } }
            Button("Enter") { Task { await send("key", ["key": "Enter"]) } }
          }.font(.subheadline)
        } else if issue == nil {
          ProgressView("작업 브라우저 여는 중")
        }
        if let issue {
          Text(issue).font(.footnote)
          Button("새로고침") { Task { await send(acquired ? "frame" : "acquire") } }
        }
        Spacer(minLength: 0)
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
          input = ""
          return
        }
        await send("acquire")
        while !Task.isCancelled && !closing {
          do { try await Task.sleep(for: .seconds(2)) } catch { return }
          if !sending && acquired && issue == nil { await send("frame") }
        }
      }
  }
  @MainActor private func send(_ action: String, _ fields: [String: String] = [:]) async {
    if action == "frame", sending { return }
    while sending && !closing { try? await Task.sleep(for: .milliseconds(30)) }
    guard !closing else { return }
    sending = true
    defer { sending = false }
    do {
      var payload = fields
      payload["stamp"] = frame.stamp
      let next = try await book.control(permission.id, lease, action, payload)
      guard !Task.isCancelled && scene == .active else { return }
      frame = next
      acquired = true
      issue = nil
      photo = next.image.flatMap { Data(base64Encoded: $0) }.flatMap { UIImage(data: $0) }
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
      if rememberLogin, let origin = frame.origin,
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
