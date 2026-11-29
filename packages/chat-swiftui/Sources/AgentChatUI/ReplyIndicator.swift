import SwiftUI

struct ReplyIndicator: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.agentChatTheme) private var theme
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
        .background(theme.surface, in: Capsule())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("답장 작성 중").accessibilityIdentifier("typingIndicator")
    }

    private func dots(progress: Double) -> some View {
        HStack(spacing: 5) {
            ForEach(0..<3) { index in
                let phase = min(1, max(0, (progress - Double(index) * 0.14 / 1.08) / 0.4))
                let lift = (1 - cos(phase * 2 * .pi)) / 2
                Circle().fill(theme.muted).frame(width: 8, height: 8)
                    .opacity(0.56 + 0.44 * lift).offset(y: -5 * lift)
            }
        }
    }
}
