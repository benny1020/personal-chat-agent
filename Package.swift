// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "AgentChatUI",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "AgentChatUI", targets: ["AgentChatUI"])],
    targets: [.target(name: "AgentChatUI", path: "packages/chat-swiftui/Sources/AgentChatUI")]
)
