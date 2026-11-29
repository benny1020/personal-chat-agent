import SwiftUI

enum Ink {
    static let paper = Color.white
    static let surface = Color(white: 0.955)
    static let text = Color(white: 0.055)
    static let muted = Color(white: 0.36)
    static let line = Color(white: 0.88)
    static let outgoing = Color(red: 0.49, green: 0.90, blue: 0.52)
}

struct Companion: View {
    var body: some View {
        Image("Companion").resizable().interpolation(.high).scaledToFit().accessibilityHidden(true)
    }
}

struct SoftCard<Content: View>: View {
    var tint: Color = Ink.surface
    @ViewBuilder let content: () -> Content
    var body: some View {
        content().padding(15).frame(maxWidth: .infinity, alignment: .leading)
            .background(tint, in: RoundedRectangle(cornerRadius: 21))
    }
}

struct PillAction: ButtonStyle {
    var prominent = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.subheadline.weight(.semibold))
            .padding(.horizontal, 17).frame(minHeight: 44)
            .foregroundStyle(prominent ? Color.white : Ink.text)
            .background(prominent ? Ink.text : Color.white, in: Capsule())
            .opacity(configuration.isPressed ? 0.70 : 1)
    }
}

struct ReplyIndicator: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scene

    var body: some View {
        Group {
            if reduceMotion || scene != .active {
                dots(progress: 0)
            } else {
                KeyframeAnimator(initialValue: 0.0, repeating: true) { progress in
                    dots(progress: progress)
                } keyframes: { _ in
                    LinearKeyframe(1.0, duration: 1.08)
                    MoveKeyframe(0.0)
                }
            }
        }
        .padding(.horizontal, 14).frame(height: 36)
        .background(Ink.surface, in: Capsule())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("답장 작성 중").accessibilityIdentifier("typingIndicator")
    }

    private func dots(progress: Double) -> some View {
        HStack(spacing: 5) {
            ForEach(0..<3) { index in
                let phase = min(1, max(0, (progress - Double(index) * 0.14 / 1.08) / 0.4))
                let lift = (1 - cos(phase * 2 * .pi)) / 2
                Circle().fill(Ink.muted).frame(width: 8, height: 8)
                    .opacity(0.56 + 0.44 * lift).offset(y: -5 * lift)
            }
        }
    }
}
