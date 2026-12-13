import PDFKit
import SwiftUI
import UniformTypeIdentifiers
import UserNotifications

struct SpaceInfo: Codable, Identifiable { let id, title: String }
struct LibraryItem: Codable, Identifiable { let id, kind, title, body, status, updated: String }
struct ArtifactBody: Codable { let kind: String; let version: Int; let content: String }
struct ScheduledItem: Codable, Identifiable {
  let id, title, status: String
  let at: Double
  let result: String?
}
struct PeerContact: Codable, Identifiable {
  var room: Bool?
  let id, name: String
  let shared: [String]
}
struct Organizer: Codable {
  let active, preset: String
  var collection: [String]?
  var feedTime: String?
  var profile: AssistantProfile?
  var feed: String?
  let spaces: [SpaceInfo]
  let items: [LibraryItem]
  let jobs: [ScheduledItem]
}
private struct MarkdownFile: FileDocument {
  static let readableContentTypes: [UTType] = [.plainText]
  let text: String
  init(_ text: String) { self.text = text }
  init(configuration: ReadConfiguration) throws {
    text = String(decoding: configuration.file.regularFileContents ?? Data(), as: UTF8.self)
  }
  func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
    FileWrapper(regularFileWithContents: Data(text.utf8))
  }
}
private struct BinaryFile: FileDocument {
  static let readableContentTypes: [UTType] = [.pdf, .png, .jpeg]
  let data: Data
  init(_ data: Data) { self.data = data }
  init(configuration: ReadConfiguration) throws {
    data = configuration.file.regularFileContents ?? Data()
  }
  func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
    FileWrapper(regularFileWithContents: data)
  }
}
private struct PDFPreview: UIViewRepresentable {
  let data: Data
  func makeUIView(context: Context) -> PDFView {
    let view = PDFView()
    view.autoScales = true
    view.document = PDFDocument(data: data)
    return view
  }
  func updateUIView(_ view: PDFView, context: Context) {}
}
struct LibraryPanel: View {
  @ObservedObject var book: Notebook
  let data: Organizer
  @State private var importing = false
  @State private var selection: LibraryItem?
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Button("파일 가져오기") { importing = true }
      ForEach(data.items) { item in
        Button {
          selection = item
        } label: {
          Label(
            item.title,
            systemImage: item.kind == "receipt"
              ? "checkmark.seal" : item.kind == "goal" ? "flag"
              : item.kind == "artifact" ? "rectangle.on.rectangle" : "doc.text"
          )
          .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
      }
      ForEach(data.jobs) { job in
        VStack(alignment: .leading, spacing: 4) {
          Text(job.title).font(.headline)
          Text(
            Date(timeIntervalSince1970: job.at / 1000).formatted(
              date: .abbreviated, time: .shortened))
          Text(job.result ?? (job.status == "cancelled" ? "취소됨" : "대기 중")).font(.footnote)
          if job.status == "waiting" || job.status == "running" {
            Button("예약 작업 취소") {
              Task { _ = await book.manage(["action": "jobCancel", "job": job.id]) }
            }
          }
        }.padding(.vertical, 5)
      }
    }.fileImporter(isPresented: $importing, allowedContentTypes: [.pdf, .png, .jpeg]) { result in
      if case .success(let url) = result {
        Task {
          do { try await book.importFile(url, space: data.active) } catch {
            book.error = error.localizedDescription
          }
        }
      }
    }.sheet(item: $selection) { LibraryEditor(book: book, item: $0) }
  }
}
private struct LibraryEditor: View {
  @ObservedObject var book: Notebook
  let item: LibraryItem
  @State private var draft: String
  @State private var done: Bool
  @State private var pdf: Data?
  @State private var pdfExport = false
  @State private var export = false
  @Environment(\.dismiss) private var dismiss
  init(book: Notebook, item: LibraryItem) {
    self.book = book
    self.item = item
    let artifact = try? JSONDecoder().decode(ArtifactBody.self, from: Data(item.body.utf8))
    _draft = State(initialValue: item.kind == "artifact" ? (artifact?.content ?? item.body) : item.body)
    _done = State(initialValue: item.status == "done")
  }
  private var binary: Bool { ["image", "pdf"].contains(item.kind) }
  private var fileType: UTType {
    item.body == "image/png" ? .png : item.body == "image/jpeg" ? .jpeg : .pdf
  }
  var body: some View {
    NavigationStack {
      VStack {
        if item.kind == "image" {
          if let pdf, let image = UIImage(data: pdf) {
            Image(uiImage: image).resizable().scaledToFit()
          } else {
            ProgressView()
          }
        } else if item.kind == "pdf" {
          if let pdf { PDFPreview(data: pdf) } else { ProgressView() }
        } else if item.kind == "place",
          let place = try? JSONDecoder().decode(SavedPlace.self, from: Data(item.body.utf8))
        {
          PlacePreview(title: item.title, place: place)
        } else if item.kind == "receipt" || item.kind == "artifact" {
          ScrollView { Text(draft).textSelection(.enabled) }
        } else {
          TextEditor(text: $draft)
        }
        if item.kind == "goal" { Toggle("완료", isOn: $done) }
        HStack {
          Button("파일 저장") { if binary { pdfExport = true } else { export = true } }
            .disabled(binary && pdf == nil)
          Spacer()
          if !["receipt", "pdf", "place", "image", "artifact"].contains(item.kind) {
            Button("변경 저장") {
              Task {
                if await book.manage([
                  "action": "itemUpdate", "item": item.id, "expected": item.updated, "body": draft,
                  "status": done ? "done" : "open",
                ]) {
                  dismiss()
                }
              }
            }
          }
        }
      }.padding().navigationTitle(item.title).navigationBarTitleDisplayMode(.inline)
        .toolbar { Button("닫기") { dismiss() } }
    }.task {
      if binary {
        do { pdf = try await book.fetchFile(item.id) } catch {
          book.error = error.localizedDescription
          dismiss()
        }
      }
    }.fileExporter(
      isPresented: $pdfExport, document: BinaryFile(pdf ?? Data()), contentType: fileType,
      defaultFilename: "루프리-" + String(item.id.prefix(8)) + "."
        + (fileType.preferredFilenameExtension ?? "pdf")
    ) { if case .failure(let error) = $0 { book.error = error.localizedDescription } }
    .fileExporter(
      isPresented: $export, document: MarkdownFile(draft), contentType: .plainText,
      defaultFilename: "루프리-" + String(item.id.prefix(8)) + ".txt"
    ) { result in
      if case .failure(let error) = result { book.error = error.localizedDescription }
    }
  }
}
struct SpacesMenu: View {
  @ObservedObject var book: Notebook
  let data: Organizer
  @State private var adding = false
  @State private var title = ""
  var body: some View {
    Menu {
      ForEach(data.spaces) { space in
        Button(space.title) {
          Task { _ = await book.manage(["action": "spaceOpen", "space": space.id]) }
        }
      }
      Button("새 대화 공간") {
        title = ""
        adding = true
      }
    } label: {
      Label(
        data.spaces.first(where: { $0.id == data.active })?.title ?? "대화 공간",
        systemImage: "rectangle.stack")
    }
    .alert("새 대화 공간", isPresented: $adding) {
      TextField("공간 이름", text: $title)
      Button("취소", role: .cancel) {}
      Button("만들기") { Task { _ = await book.manage(["action": "spaceCreate", "title": title]) } }
    }
  }
}

struct FeedPanel: View {
  @ObservedObject var book: Notebook
  let data: Organizer
  @State private var preference = ""
  @State private var clock = "08:00"
  var body: some View {
    DisclosureGroup("나에게 맞는 제안") {
      VStack(alignment: .leading, spacing: 8) {
        Text("진행 중인 목표를 바탕으로 하루에 한 번 제안해요.").font(.footnote)
        TextField("예: 주말에 할 수 있는 준비 한 가지", text: $preference, axis: .vertical)
        TextField("맥의 현지 시각 · 08:00", text: $clock).keyboardType(.numbersAndPunctuation)
        HStack {
          Button("저장") {
            Task {
              _ = await book.manage([
                "action": "feedConfig", "preference": preference, "time": clock,
              ])
            }
          }
          Spacer()
          if !(data.feed ?? "").isEmpty {
            Button("제안 끄기") {
              Task {
                _ = await book.manage(["action": "feedConfig", "preference": ""])
                preference = ""
              }
            }
          }
        }
        ForEach(data.items.filter { $0.kind == "idea" }.prefix(3)) { item in
          Text(item.body).font(.subheadline)
        }
      }.padding(.vertical, 8)
    }.onChange(of: data.feed, initial: true) { _, value in
      preference = value ?? ""
      clock = data.feedTime ?? "08:00"
    }
  }
}
struct ContactRow: View {
  @ObservedObject var book: Notebook
  let contact: PeerContact
  @State private var visiting = false
  @State private var host: AssistantProfile?
  @State private var time = Date().addingTimeInterval(86400)
  var body: some View {
    DisclosureGroup(contact.name) {
      VStack(alignment: .leading, spacing: 6) {
        Toggle(
          "내 방 방문 허용",
          isOn: Binding(
            get: { contact.room ?? false },
            set: { enabled in
              Task {
                _ = await book.manage([
                  "action": "roomAccess", "contact": contact.id, "mode": enabled ? "on" : "off",
                ])
              }
            }))
        Button("상대의 방 방문") { visiting = true }
        ForEach(contact.shared, id: \.self) { Text($0).font(.footnote) }
        DatePicker("공유할 시각", selection: $time, in: Date()...)
        Button("이 시간 공유") { save(contact.shared + [ISO8601DateFormatter().string(from: time)]) }
        Button("시간 공유 해제") { save([]) }
      }
    }.sheet(isPresented: $visiting) {
      NavigationStack {
        Group {
          if let host {
            CompanionRoom(
              color: host.color, shape: host.shape ?? "seed",
              visitors: [book.state.organizer?.profile].compactMap { $0 })
          } else {
            ProgressView()
          }
        }
        .navigationTitle(contact.name + "의 방").toolbar { Button("나가기") { visiting = false } }
      }.task {
        host = nil
        while !Task.isCancelled {
          do {
            host = try await book.visitRoom(contact.id)
            try await Task.sleep(for: .seconds(15))
          } catch {
            if !Task.isCancelled {
              book.error = error.localizedDescription
              visiting = false
            }
            return
          }
        }
      }
    }
  }
  private func save(_ times: [String]) {
    Task {
      _ = await book.manage([
        "action": "shareTimes", "contact": contact.id, "times": times.joined(separator: ","),
      ])
    }
  }
}

struct SpendRule: Codable {
  let currency: String
  let perOrder, remaining: Int
  let expires: Double
}
struct Allowance: Codable {
  let merchant, currency: String
  let max: Int
  let rule: SpendRule?
}
struct SpendingPanel: View {
  @ObservedObject var book: Notebook
  let allowance: Allowance
  @State private var single = ""
  @State private var budget = ""
  @State private var expiry = Date().addingTimeInterval(86400)
  @State private var confirming = false
  var body: some View {
    DisclosureGroup("자동 결제 예산") {
      VStack(alignment: .leading, spacing: 10) {
        Text(allowance.merchant).font(.headline)
        Text("\(allowance.currency) 최소 통화 단위로 입력하세요. 매장의 건별 한도는 \(allowance.max)입니다.").font(
          .footnote)
        if let rule = allowance.rule {
          Text("남은 예산 \(rule.remaining) · 건별 \(rule.perOrder)")
          Text(Date(timeIntervalSince1970: rule.expires / 1000).formatted() + "까지").font(.footnote)
          Button("자동 결제 중지") { Task { _ = await book.manage(["action": "spendRevoke"]) } }
        }
        TextField("건별 한도", text: $single).keyboardType(.numberPad)
        TextField("총 예산", text: $budget).keyboardType(.numberPad)
        DatePicker("만료", selection: $expiry, in: Date()...Date().addingTimeInterval(31 * 86400))
        Button("예산 위임") { confirming = true }.disabled(Int(single) == nil || Int(budget) == nil)
      }.padding(.vertical, 8)
    }.confirmationDialog(
      "\(allowance.merchant)에서 건당 \(single), 총 \(budget)까지 자동 결제를 맡길까요?", isPresented: $confirming,
      titleVisibility: .visible
    ) {
      Button("위임하기") {
        Task {
          _ = await book.manage([
            "action": "spendLimit", "merchant": allowance.merchant, "currency": allowance.currency,
            "perOrder": single, "budget": budget,
            "expires": ISO8601DateFormatter().string(from: expiry),
          ])
        }
      }
    }
  }
}
