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

extension View {
    func floatingChrome<S: InsettableShape>(_ shape: S) -> some View {
        background(Color.white, in: shape)
            .overlay { shape.strokeBorder(Ink.line.opacity(0.82), lineWidth: 0.65) }
            .shadow(color: .black.opacity(0.045), radius: 7, x: 0, y: 2)
    }
}
