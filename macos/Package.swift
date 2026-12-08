// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "ZPN",
    platforms: [.macOS(.v14)],
    dependencies: [.package(url: "https://github.com/jpsim/Yams.git", exact: "5.4.0")],
    targets: [
        .executableTarget(name: "ZPN", dependencies: [.product(name: "Yams", package: "Yams")])
    ]
)
