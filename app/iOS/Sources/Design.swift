import SwiftUI
import AgentChatUI

enum Ink {
    static var chatTheme: AgentChatTheme {
        var theme = AgentChatTheme()
        theme.surface = surface
        theme.muted = muted
        theme.outgoing = outgoing
        theme.action = action
        return theme
    }

    private static func rgb(_ value: UInt32) -> UIColor {
        UIColor(red: CGFloat((value >> 16) & 0xff) / 255,
                green: CGFloat((value >> 8) & 0xff) / 255,
                blue: CGFloat(value & 0xff) / 255, alpha: 1)
    }

    static func mimiAccent(_ color: String?) -> UIColor {
        switch color {
        case "berry": return rgb(0xE5C4C6)
        case "sky": return rgb(0xC9DBDF)
        default: return rgb(0xDDC6B2)
        }
    }

    static let paper = Color(uiColor: rgb(0xFFFCF8))
    static let surface = Color(uiColor: rgb(0xF5EEE6))
    static let text = Color(uiColor: rgb(0x443431))
    static let muted = Color(uiColor: rgb(0x6E5D52))
    static let line = Color(uiColor: rgb(0xE6D9CC))
    static let outgoing = Color(uiColor: rgb(0xEBD2B9))
    static let action = Color(uiColor: rgb(0x795537))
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
            .background(prominent ? Ink.action : Ink.paper, in: Capsule())
            .opacity(configuration.isPressed ? 0.70 : 1)
    }
}
