import AppKit
import SwiftUI
import UniformTypeIdentifiers

@main struct ZPNEntry {
    @MainActor static func main() {
        let arguments = CommandLine.arguments
        if arguments.count == 4 && arguments[1] == "--self-test" {
            Task {
                do {
                    try await smoke(fixture: arguments[2], request: arguments[3])
                    print("PASS: Mihomo forwarded an HTTP request through the imported subscription node.")
                    exit(0)
                } catch {
                    FileHandle.standardError.write(Data(("FAIL: " + error.localizedDescription + "\n").utf8))
                    exit(1)
                }
            }
            RunLoop.main.run()
        } else {
            ZPNApp.main()
        }
    }

    @MainActor private static func smoke(fixture: String, request: String) async throws {
        let data = try Subscription.readFile(URL(fileURLWithPath: fixture))
        let nodes = try Subscription.nodes(in: data)
        guard nodes.count == 1, nodes[0].name == "Smoke proxy",
              !Subscription.acceptsURL(URL(string: "http://example.test/")!) else {
            throw AppIssue("订阅解析结果异常。")
        }
        let port = try Mihomo.localPort()
        let session = try Mihomo(core: ProxyModel.core(), node: nodes[0], port: port)
        defer { session.stop() }
        try await session.awaitReady()
        let curl = Process()
        let output = Pipe()
        curl.executableURL = URL(fileURLWithPath: "/usr/bin/curl")
        curl.arguments = ["--fail", "--silent", "--show-error", "--max-time", "8",
                          "--noproxy", "", "--proxy", "http://127.0.0.1:\(port)", request]
        curl.standardOutput = output
        try curl.run()
        let result = output.fileHandleForReading.readDataToEndOfFile()
        curl.waitUntilExit()
        guard curl.terminationStatus == 0, String(data: result, encoding: .utf8) == "zpn-proxied\n" else {
            throw AppIssue("代理转发结果异常。")
        }
    }
}

@MainActor struct ZPNApp: App {
    @StateObject private var model = ProxyModel()

    var body: some Scene {
        Window("ZPN", id: "main") {
            MainView(model: model)
                .frame(minWidth: 620, minHeight: 365)
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.willTerminateNotification)) { _ in
                    model.disconnect()
                }
        }
        .defaultSize(width: 820, height: 490)
    }
}

@MainActor private struct MainView: View {
    @ObservedObject var model: ProxyModel
    @State private var showLink = false
    @State private var confirmingRemove = false
    @State private var name = ""
    @State private var link = ""

    var body: some View {
        HSplitView {
            VStack(alignment: .leading, spacing: 14) {
                Text("订阅").font(.title2.bold())
                HStack {
                    Button("导入文件", action: openFile)
                    Button("导入链接") { name = ""; link = ""; showLink = true }
                }
                .disabled(model.connected || model.busy)
                List(selection: Binding(get: { model.sourceID }, set: model.selectSource)) {
                    ForEach(model.subscriptions) { source in
                        Text(source.name).tag(source.id)
                    }
                }
                .disabled(model.connected || model.busy)
                Button("移除订阅", role: .destructive) { confirmingRemove = true }
                    .disabled(model.sourceID == nil || model.connected || model.busy)
                    .confirmationDialog("移除此订阅及其节点？", isPresented: $confirmingRemove) {
                        Button("移除订阅", role: .destructive) {
                            if let id = model.sourceID { model.removeSource(id) }
                        }
                    }
            }
            .padding(20)
            .frame(minWidth: 225, idealWidth: 255)
            .background(.regularMaterial)

            VStack(alignment: .leading, spacing: 18) {
                Text("代理控制").font(.largeTitle.bold())
                Label(model.connected ? "本地代理运行中" : "未连接",
                      systemImage: model.connected ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(model.connected ? Color.green : Color.secondary)
                Picker("节点", selection: Binding(get: { model.nodeName }, set: model.selectNode)) {
                    if model.nodes.isEmpty { Text("请先导入 Mihomo YAML").tag("") }
                    ForEach(model.nodes, id: \.name) { node in
                        Text(node.name).tag(node.name)
                    }
                }
                .disabled(model.connected || model.busy || model.nodes.isEmpty)
                HStack {
                    if model.busy { ProgressView().controlSize(.small) }
                    Button(model.connected ? "停止代理" : "启动代理") {
                        if model.connected { model.disconnect() }
                        else { Task { await model.connect() } }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(model.busy || model.nodeName.isEmpty)
                    if model.connected {
                        Button(model.measuring ? "测速中…" : "测试延迟") { Task { await model.measure() } }
                            .disabled(model.measuring)
                        if let delay = model.delay { Text("\(delay) ms").monospacedDigit() }
                    }
                }
                Divider()
                HStack {
                    Text("HTTP / SOCKS5").foregroundStyle(.secondary)
                    Text(model.address).monospaced().textSelection(.enabled)
                    Button {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(model.address, forType: .string)
                    } label: { Label("复制代理地址", systemImage: "doc.on.doc") }
                }
                Text("在需要走代理的应用中填写上面的地址。")
                    .font(.callout).foregroundStyle(.secondary)
                Spacer()
            }
            .padding(26)
            .frame(minWidth: 375, maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
        .sheet(isPresented: $showLink) {
            VStack(alignment: .leading, spacing: 13) {
                Text("导入 Mihomo 订阅").font(.title2.bold())
                TextField("订阅名称", text: $name)
                TextField("HTTPS 订阅链接", text: $link)
                HStack {
                    Spacer()
                    Button("取消", role: .cancel) { showLink = false }
                    Button("导入") {
                        let requestName = name
                        let requestLink = link
                        showLink = false
                        link = ""
                        Task { await model.importLink(name: requestName, link: requestLink) }
                    }.keyboardShortcut(.defaultAction)
                        .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || link.isEmpty)
                }
            }
            .padding(22)
            .frame(width: 405)
        }
        .alert("ZPN", isPresented: Binding(get: { model.error != nil }, set: { if !$0 { model.error = nil } })) {
            Button("完成", role: .cancel) { model.error = nil }
        } message: { Text(model.error ?? "") }
    }

    private func openFile() {
        let picker = NSOpenPanel()
        picker.allowedContentTypes = ["yaml", "yml"].compactMap { UTType(filenameExtension: $0) }
        picker.canChooseDirectories = false
        picker.allowsMultipleSelection = false
        if picker.runModal() == .OK, let url = picker.url { model.importFile(url) }
    }
}
