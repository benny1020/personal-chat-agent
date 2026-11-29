import AVFoundation
import MapKit
import SceneKit
import Speech
import SwiftUI

struct AssistantProfile: Codable {
  var name: String
  var color: String
  var shape: String?
}
struct SavedPlace: Decodable {
  let latitude, longitude: Double
  let reason: String
  var coordinate: CLLocationCoordinate2D { .init(latitude: latitude, longitude: longitude) }
}
struct PlacePreview: View {
  let title: String
  let place: SavedPlace
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      Map(
        initialPosition: .region(
          .init(center: place.coordinate, latitudinalMeters: 1500, longitudinalMeters: 1500))
      ) {
        Marker(title, coordinate: place.coordinate)
      }.clipShape(RoundedRectangle(cornerRadius: 14))
      Text(place.reason)
      Button("지도에서 열기") {
        let item = MKMapItem(placemark: .init(coordinate: place.coordinate))
        item.name = title
        item.openInMaps()
      }
    }
  }
}

struct CompanionRoom: UIViewRepresentable {
  let color: String
  var shape = "seed"
  var visitors: [AssistantProfile] = []
  private func tint(_ color: String) -> UIColor {
    color == "berry" ? .systemPink : color == "sky" ? .systemTeal : .systemGreen
  }
  func makeUIView(context: Context) -> SCNView {
    let view = SCNView()
    let scene = SCNScene()
    let body = SCNNode(geometry: SCNSphere(radius: 0.85))
    body.name = "body"
    body.scale = SCNVector3(1, 0.92, 0.85)
    scene.rootNode.addChildNode(body)
    for x: Float in [-0.32, 0.32] {
      let eye = SCNNode(geometry: SCNSphere(radius: 0.075))
      eye.geometry?.firstMaterial?.diffuse.contents = UIColor.label
      eye.position = SCNVector3(x, 0.06, 0.67)
      scene.rootNode.addChildNode(eye)
    }
    let floor = SCNNode(geometry: SCNCylinder(radius: 1.6, height: 0.09))
    floor.position.y = -0.82
    floor.geometry?.firstMaterial?.diffuse.contents = UIColor.systemGray5
    scene.rootNode.addChildNode(floor)
    let camera = SCNNode()
    camera.camera = SCNCamera()
    camera.position = SCNVector3(0, 0.5, 4.2)
    camera.look(at: SCNVector3Zero)
    scene.rootNode.addChildNode(camera)
    view.scene = scene
    view.pointOfView = camera
    view.autoenablesDefaultLighting = true
    view.allowsCameraControl = true
    view.backgroundColor = .clear
    view.accessibilityLabel = "손으로 돌려 보는 비서의 방"
    return view
  }
  func updateUIView(_ view: SCNView, context: Context) {
    guard let root = view.scene?.rootNode,
      let body = root.childNode(withName: "body", recursively: false)
    else { return }
    body.geometry?.firstMaterial?.diffuse.contents = tint(color)
    let signature = ([shape, color] + visitors.map { $0.name + ($0.shape ?? "seed") + $0.color })
      .joined(separator: "|")
    if root.childNode(withName: "extras", recursively: false)?.accessibilityLabel == signature {
      return
    }
    root.childNode(withName: "extras", recursively: false)?.removeFromParentNode()
    let extras = SCNNode()
    extras.name = "extras"
    extras.accessibilityLabel = signature
    root.addChildNode(extras)
    func ears(_ form: String, _ paint: UIColor, _ parent: SCNNode) {
      guard form == "hare" || form == "fox" else { return }
      for x: Float in [-0.39, 0.39] {
        let geometry: SCNGeometry =
          form == "hare"
          ? SCNCapsule(capRadius: 0.14, height: 0.7)
          : SCNCone(topRadius: 0, bottomRadius: 0.24, height: 0.45)
        let ear = SCNNode(geometry: geometry)
        ear.geometry?.firstMaterial?.diffuse.contents = paint
        ear.position = SCNVector3(x, form == "hare" ? 0.96 : 0.82, 0)
        parent.addChildNode(ear)
      }
    }
    ears(shape, tint(color), extras)
    for (index, guest) in visitors.prefix(3).enumerated() {
      let friend = SCNNode(geometry: SCNSphere(radius: 0.85))
      friend.geometry?.firstMaterial?.diffuse.contents = tint(guest.color)
      friend.position = SCNVector3(index == 0 ? 1.13 : -1.13, -0.46, Float(index) * (-0.24))
      friend.scale = SCNVector3(0.42, 0.42, 0.42)
      ears(guest.shape ?? "seed", tint(guest.color), friend)
      for x: Float in [-0.29, 0.29] {
        let eye = SCNNode(geometry: SCNSphere(radius: 0.08))
        eye.geometry?.firstMaterial?.diffuse.contents = UIColor.black
        eye.position = SCNVector3(x, 0.05, 0.77)
        friend.addChildNode(eye)
      }
      extras.addChildNode(friend)
    }
  }
}
struct ProfilePanel: View {
  @ObservedObject var book: Notebook
  let profile: AssistantProfile
  @State private var name = ""
  @State private var color = "leaf"
  @State private var form = "seed"
  @State private var expanded = false
  var body: some View {
    DisclosureGroup("비서의 방", isExpanded: $expanded) {
      if expanded {
        VStack(alignment: .leading, spacing: 12) {
          CompanionRoom(
            color: color, shape: form, visitors: (book.state.guests ?? []).map { $0.avatar }
          ).frame(height: 160)
          Picker("캐릭터", selection: $form) {
            Text("씨앗").tag("seed")
            Text("토끼").tag("hare")
            Text("여우").tag("fox")
          }.pickerStyle(.segmented)
          if !(book.state.organizer?.collection ?? ["seed"]).contains(form) {
            Button("내 컬렉션에 담기") {
              Task { _ = await book.manage(["action": "collect", "shape": form]) }
            }
          }
          TextField("비서 이름", text: $name)
          Picker("캐릭터 색", selection: $color) {
            Text("풀잎").tag("leaf")
            Text("산딸기").tag("berry")
            Text("하늘").tag("sky")
          }.pickerStyle(.segmented)
          Button("프로필 저장") {
            Task {
              _ = await book.manage([
                "action": "profile", "name": name, "color": color, "shape": form,
              ])
            }
          }
          .disabled(
            name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
              || !(book.state.organizer?.collection ?? ["seed"]).contains(form))
        }.padding(.vertical, 8)
      }
    }.onChange(of: profile.name, initial: true) { _, value in name = value }
      .onChange(of: profile.shape, initial: true) { _, v in form = v ?? "seed" }
      .onChange(of: profile.color, initial: true) { _, value in color = value }
  }
}

// Only the visible voice sheet records. Hands-free sending is explicitly enabled by its owner.
@MainActor private final class VoiceInput: ObservableObject {
  @Published var text = ""
  @Published var issue: String?
  @Published var recording = false
  private let engine = AVAudioEngine()
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var tapped = false
  private var generation = UUID()
  private let speaker = AVSpeechSynthesizer()
  var speaking: Bool { speaker.isSpeaking }
  func start() async {
    stop()
    let attempt = generation
    let permission = await withCheckedContinuation { continuation in
      SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
    }
    let allowed = await AVAudioApplication.requestRecordPermission()
    guard attempt == generation else { return }
    guard permission == .authorized, allowed,
      let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "ko-KR")),
      recognizer.isAvailable, recognizer.supportsOnDeviceRecognition
    else {
      issue = "설정에서 마이크와 음성 인식을 허용하고 한국어 기기 내 음성 인식 지원을 확인해 주세요."
      return
    }
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.record, mode: .measurement)
      try session.setActive(true)
      let req = SFSpeechAudioBufferRecognitionRequest()
      req.requiresOnDeviceRecognition = true
      req.shouldReportPartialResults = true
      request = req
      let node = engine.inputNode
      let format = node.outputFormat(forBus: 0)
      guard format.sampleRate > 0, format.channelCount > 0 else {
        throw NSError(domain: "Microphone", code: 1)
      }
      node.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in req.append(buffer)
      }
      tapped = true
      engine.prepare()
      try engine.start()
      text = ""
      issue = nil
      recording = true
      task = recognizer.recognitionTask(with: req) { result, error in
        Task { @MainActor in
          guard self.generation == attempt else { return }
          if let result { self.text = result.bestTranscription.formattedString }
          if result?.isFinal == true || error != nil { self.stop() }
        }
      }
    } catch {
      stop()
      issue = "마이크를 시작할 수 없어요."
    }
  }
  func stop() {
    generation = UUID()
    speaker.stopSpeaking(at: .immediate)
    engine.stop()
    if tapped {
      engine.inputNode.removeTap(onBus: 0)
      tapped = false
    }
    request?.endAudio()
    task?.cancel()
    request = nil
    task = nil
    recording = false
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
  func speak(_ text: String) {
    stop()
    let audio = AVAudioSession.sharedInstance()
    try? audio.setCategory(.playback, mode: .spokenAudio)
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = AVSpeechSynthesisVoice(language: "ko-KR")
    speaker.speak(utterance)
  }
}
struct VoicePanel: View {
  @ObservedObject var book: Notebook
  @Binding var draft: String
  @StateObject private var voice = VoiceInput()
  @State private var handsFree = false
  @State private var status = ""
  @Environment(\.dismiss) private var dismiss
  @Environment(\.scenePhase) private var phase
  var body: some View {
    NavigationStack {
      VStack(alignment: .leading, spacing: 20) {
        Text(voice.text.isEmpty ? "말한 내용이 여기에 표시돼요." : voice.text)
        Toggle("말을 마치면 보내고 답변 듣기", isOn: $handsFree)
        if handsFree {
          Text(status).font(.footnote)
        } else {
          Button(voice.recording ? "녹음 끝내기" : "말하기") {
            if voice.recording { voice.stop() } else { Task { await voice.start() } }
          }
          if let answer = book.state.messages.last(where: { $0.role == "assistant" }) {
            Button("최근 답변 듣기") { voice.speak(answer.text) }
          }
        }
        if let issue = voice.issue { Text(issue).font(.footnote) }
        Spacer()
        Button("대화에 넣기") {
          draft = voice.text
          dismiss()
        }.disabled(voice.text.isEmpty || handsFree)
      }.padding().navigationTitle("음성 대화").navigationBarTitleDisplayMode(.inline)
        .toolbar { Button("닫기") { dismiss() } }
    }.task(id: handsFree) {
      guard handsFree else { return }
      await converse()
    }.onDisappear {
      handsFree = false
      voice.stop()
    }.onChange(of: phase) { _, v in
      if v == .background {
        handsFree = false
        voice.stop()
      }
    }
  }
  @MainActor private func converse() async {
    defer {
      voice.stop()
      handsFree = false
    }
    while handsFree && !Task.isCancelled {
      if !book.state.approvals.isEmpty {
        dismiss()
        return
      }
      status = "듣고 있어요"
      await voice.start()
      guard voice.recording else { return }
      var previous = voice.text
      var changed = Date()
      while voice.recording && handsFree && !Task.isCancelled {
        do { try await Task.sleep(for: .milliseconds(180)) } catch { return }
        if previous != voice.text {
          previous = voice.text
          changed = Date()
        }
        if Date().timeIntervalSince(changed) > (previous.isEmpty ? 12 : 1.7) { break }
      }
      let message = voice.text.trimmingCharacters(in: .whitespacesAndNewlines)
      voice.stop()
      guard handsFree && !Task.isCancelled && !message.isEmpty else { return }
      status = "답변을 기다리고 있어요"
      guard await book.send(message), handsFree, !Task.isCancelled else { return }
      if !book.state.approvals.isEmpty {
        dismiss()
        return
      }
      guard let answer = book.state.messages.last(where: { $0.role == "assistant" }) else { return }
      status = "답변을 읽고 있어요"
      voice.speak(answer.text)
      do {
        try await Task.sleep(for: .milliseconds(250))
        while voice.speaking && handsFree { try await Task.sleep(for: .milliseconds(150)) }
      } catch { return }
    }
  }
}
