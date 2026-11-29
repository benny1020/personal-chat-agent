import SwiftUI
import UniformTypeIdentifiers
import UserNotifications

struct SpaceInfo: Codable, Identifiable { let id, title: String }
struct LibraryItem: Codable, Identifiable { let id, kind, title, body, status, updated: String }
struct ScheduledItem: Codable, Identifiable { let id, title, status: String; let at: Double; let result: String? }
struct Organizer: Codable {
    let active, preset: String
    let spaces: [SpaceInfo]
    let items: [LibraryItem]
    let jobs: [ScheduledItem]
}
private struct MarkdownFile: FileDocument {
    static let readableContentTypes: [UTType] = [.plainText]
    let text: String
    init(_ text: String) { self.text = text }
    init(configuration: ReadConfiguration) throws { text = String(decoding: configuration.file.regularFileContents ?? Data(), as: UTF8.self) }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: Data(text.utf8)) }
}
struct LibraryPanel: View {
    @ObservedObject var book: Notebook
    let data: Organizer
    @State private var selection: LibraryItem?
    var body: some View {
        VStack(alignment:.leading, spacing:12) {
            ForEach(data.items) { item in
                Button { selection = item } label: {
                    Label(item.title,systemImage: item.kind == "receipt" ? "checkmark.seal" : item.kind == "goal" ? "flag" : "doc.text")
                        .frame(maxWidth:.infinity,minHeight:44,alignment:.leading)
                }
            }
            ForEach(data.jobs) { job in
                VStack(alignment:.leading,spacing:4) {
                    Text(job.title).font(.headline)
                    Text(Date(timeIntervalSince1970:job.at/1000).formatted(date:.abbreviated,time:.shortened))
                    Text(job.result ?? (job.status == "cancelled" ? "취소됨" : "대기 중")).font(.footnote)
                    if job.status == "waiting" || job.status == "running" {
                        Button("예약 작업 취소") { Task { _ = await book.manage(["action":"jobCancel","job":job.id]) } }
                    }
                }.padding(.vertical,5)
            }
        }.sheet(item:$selection) { LibraryEditor(book:book,item:$0) }
    }
}
private struct LibraryEditor: View {
    @ObservedObject var book: Notebook
    let item: LibraryItem
    @State private var draft: String
    @State private var done: Bool
    @State private var export = false
    @Environment(\.dismiss) private var dismiss
    init(book:Notebook,item:LibraryItem) {
        self.book=book; self.item=item
        _draft=State(initialValue:item.body); _done=State(initialValue:item.status=="done")
    }
    var body: some View {
        NavigationStack {
            VStack {
                if item.kind == "receipt" { ScrollView { Text(draft).textSelection(.enabled) } }
                else { TextEditor(text:$draft) }
                if item.kind == "goal" { Toggle("완료",isOn:$done) }
                HStack {
                    Button("파일 저장") { export=true }
                    Spacer()
                    if item.kind != "receipt" {
                        Button("변경 저장") { Task {
                            if await book.manage(["action":"itemUpdate","item":item.id,"expected":item.updated,"body":draft,"status":done ? "done":"open"]) { dismiss() }
                        }}
                    }
                }
            }.padding().navigationTitle(item.title).navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("닫기") { dismiss() } }
        }.fileExporter(isPresented:$export,document:MarkdownFile(draft),contentType:.plainText,defaultFilename:"쪽지-"+String(item.id.prefix(8))+".txt") { result in
            if case .failure(let error)=result { book.error=error.localizedDescription }
        }
    }
}
struct SpacesMenu: View {
    @ObservedObject var book: Notebook
    let data: Organizer
    @State private var adding=false
    @State private var title=""
    var body: some View {
        Menu {
            ForEach(data.spaces) { space in
                Button(space.title) { Task { _ = await book.manage(["action":"spaceOpen","space":space.id]) } }
            }
            Button("새 대화 공간") { title=""; adding=true }
        } label: { Label(data.spaces.first(where:{$0.id==data.active})?.title ?? "대화 공간",systemImage:"rectangle.stack") }
        .alert("새 대화 공간",isPresented:$adding) {
            TextField("공간 이름",text:$title)
            Button("취소",role:.cancel) {}
            Button("만들기") { Task { _ = await book.manage(["action":"spaceCreate","title":title]) } }
        }
    }
}
