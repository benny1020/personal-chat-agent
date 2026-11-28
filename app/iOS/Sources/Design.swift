import SwiftUI

enum Ink {
    static let paper = Color(red: 0.99, green: 0.985, blue: 0.965)
    static let surface = Color.white
    static let text = Color(red: 0.13, green: 0.17, blue: 0.17)
    static let muted = Color(red: 0.32, green: 0.36, blue: 0.35)
    static let line = Color(red: 0.84, green: 0.86, blue: 0.81)
    static let pine = Color(red: 0.14, green: 0.30, blue: 0.24)
    static let sage = Color(red: 0.91, green: 0.94, blue: 0.88)
    static let sun = Color(red: 1, green: 0.79, blue: 0.27)
    static let pale = Color(red: 0.99, green: 0.94, blue: 0.77)
}

// A folded paper bird. Its silhouette is shared by the welcome illustration and app icon.
struct PaperBird: View {
    var trail = false
    var body: some View {
        Canvas { context, size in
            let scale = min(size.width / 260, size.height / 160)
            context.translateBy(x: (size.width - 260 * scale) / 2, y: (size.height - 160 * scale) / 2)
            context.scaleBy(x: scale, y: scale)
            func face(_ points: [(CGFloat, CGFloat)], _ color: Color) {
                var p = Path()
                for (i, v) in points.enumerated() {
                    let point = CGPoint(x: v.0, y: v.1)
                    if i == 0 { p.move(to: point) } else { p.addLine(to: point) }
                }
                p.closeSubpath(); context.fill(p, with: .color(color))
            }
            if trail {
                var p = Path()
                p.move(to: CGPoint(x: -33, y: 119))
                p.addQuadCurve(to: CGPoint(x: 46, y: 98), control: CGPoint(x: 24, y: 148))
                p.addQuadCurve(to: CGPoint(x: 25, y: 93), control: CGPoint(x: 54, y: 75))
                p.addQuadCurve(to: CGPoint(x: 80, y: 107), control: CGPoint(x: 17, y: 126))
                context.stroke(p, with: .color(Ink.pine.opacity(0.4)), style: StrokeStyle(lineWidth: 1.35, lineCap: .round, dash: [3, 6]))
            }
            let ochre = Color(red: 0.85, green: 0.56, blue: 0.17)
            let amber = Color(red: 0.96, green: 0.69, blue: 0.20)
            let cream = Color(red: 1.0, green: 0.89, blue: 0.54)
            face([(37, 78),(120, 98),(97, 117)], ochre)
            face([(54, 70),(128, 88),(105, 106)], cream)
            face([(98, 112),(147, 87),(160, 126),(111, 137)], amber)
            face([(82, 24),(154, 76),(141, 104)], cream)
            face([(73, 13),(100, 109),(149, 91)], Ink.sun)
            face([(73, 13),(149, 91),(113, 77)], Color(red: 0.99, green: 0.72, blue: 0.24))
            face([(99, 110),(149, 91),(188, 64),(170, 120),(111, 137)], Ink.sun)
            face([(111, 137),(170, 120),(155, 130)], ochre)
            face([(149, 91),(174, 53),(192, 49),(209, 69),(180, 89),(170, 120)], amber)
            face([(174, 53),(192, 49),(209, 69),(187, 74)], cream)
            face([(205, 65),(225, 71),(207, 75)], Ink.pine)
            context.fill(Path(ellipseIn: CGRect(x: 196, y: 61, width: 3.8, height: 3.8)), with: .color(Ink.text))
        }
        .accessibilityHidden(true)
    }
}

struct SoftCard<Content: View>: View {
    var tint: Color = Ink.surface
    @ViewBuilder let content: () -> Content
    var body: some View {
        content().padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(tint, in: RoundedRectangle(cornerRadius: 21))
            .overlay { RoundedRectangle(cornerRadius: 21).strokeBorder(Ink.line, lineWidth: 0.7) }
    }
}

struct PillAction: ButtonStyle {
    var prominent = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.subheadline.weight(.semibold))
            .padding(.horizontal, 17).frame(minHeight: 44)
            .foregroundStyle(prominent ? Color.white : Ink.pine)
            .background(prominent ? Ink.pine : Ink.surface, in: Capsule())
            .overlay { Capsule().strokeBorder(Ink.line, lineWidth: prominent ? 0 : 1) }
            .opacity(configuration.isPressed ? 0.72 : 1)
    }
}
