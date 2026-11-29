import SwiftUI

private struct ScrollMetrics: Equatable {
    let bottom: CGFloat
    let height: CGFloat
    let viewport: CGFloat
    var offset: CGFloat { height - bottom }
}

/// Keeps the last line visible during layout changes until the reader scrolls back.
public struct AgentChatTimeline<Content: View>: View {
    private let followRequest: Int
    private let content: (CGFloat) -> Content
    @State private var following = true
    @Namespace private var space
    @Namespace private var end

    public init(followRequest: Int = 0, @ViewBuilder content: @escaping (CGFloat) -> Content) {
        self.followRequest = followRequest
        self.content = content
    }

    public var body: some View {
        GeometryReader { viewport in
            ScrollViewReader { reader in
                ScrollView {
                    VStack(spacing: 0) {
                        content(viewport.size.height)
                        Color.clear.frame(height: 1).id(end).accessibilityHidden(true)
                    }
                    .background {
                        GeometryReader { geometry in
                            let metrics = ScrollMetrics(bottom: geometry.frame(in: .named(space)).maxY,
                                                        height: geometry.size.height, viewport: viewport.size.height)
                            Color.clear.onChange(of: metrics, initial: true) { old, new in
                                let distance = new.bottom - new.viewport
                                if distance <= 2 {
                                    following = true
                                } else if old.viewport == new.viewport && old.height == new.height && new.offset < old.offset - 0.1 {
                                    following = false
                                } else if following && (old == new || new.height != old.height || new.viewport != old.viewport) {
                                    reader.scrollTo(end, anchor: .bottom)
                                }
                            }
                        }
                    }
                }
                .coordinateSpace(name: space)
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: followRequest) { _, _ in
                    following = true
                    reader.scrollTo(end, anchor: .bottom)
                }
                .overlay(alignment: .bottomTrailing) {
                    if !following {
                        Button {
                            following = true
                            reader.scrollTo(end, anchor: .bottom)
                        } label: {
                            Image(systemName: "arrow.down.circle.fill")
                                .font(.title2).padding(8).background(.regularMaterial, in: Circle())
                                .frame(minWidth: 44, minHeight: 44)
                        }
                        .buttonStyle(.plain).accessibilityLabel("최신 메시지로 이동").padding(6)
                    }
                }
            }
        }
    }
}
