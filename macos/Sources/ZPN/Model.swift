import AppKit
import Combine
import Foundation

@MainActor final class ProxyModel: ObservableObject {
    @Published private(set) var subscriptions: [Subscription] = []
    @Published private(set) var nodes: [ProxyNode] = []
    @Published private(set) var sourceID: UUID?
    @Published private(set) var nodeName = ""
    @Published private(set) var connected = false
    @Published private(set) var busy = false
    @Published private(set) var measuring = false
    @Published private(set) var delay: Int?
    @Published var error: String?
    private var session: Mihomo?
    private var store: URL?

    var address: String { "127.0.0.1:\(Mihomo.defaultPort)" }

    init() {
        do {
            let root = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                    appropriateFor: nil, create: true).appendingPathComponent("ZPN")
            try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true,
                                                    attributes: [.posixPermissions: 0o700])
            let file = root.appendingPathComponent("subscriptions.json")
            store = file
            if FileManager.default.fileExists(atPath: file.path) {
                subscriptions = try JSONDecoder().decode([Subscription].self, from: Data(contentsOf: file))
            }
            let remembered = UserDefaults.standard.string(forKey: "subscription")
                .flatMap(UUID.init(uuidString:))
            selectSource(subscriptions.first(where: { $0.id == remembered })?.id ?? subscriptions.first?.id)
        } catch {
            self.error = "无法读取订阅数据。\(error.localizedDescription)"
        }
    }

    func selectSource(_ id: UUID?) {
        guard !connected, !busy else { return }
        sourceID = id
        UserDefaults.standard.set(id?.uuidString, forKey: "subscription")
        nodes = []
        nodeName = ""
        delay = nil
        guard let source = subscriptions.first(where: { $0.id == id }) else { return }
        do {
            nodes = try Subscription.nodes(in: source.yaml)
            nodeName = nodes.contains { $0.name == source.selectedNode } ? source.selectedNode : nodes.first?.name ?? ""
        } catch { self.error = error.localizedDescription }
    }

    func selectNode(_ name: String) {
        guard !connected, !busy, let index = subscriptions.firstIndex(where: { $0.id == sourceID }) else { return }
        guard nodes.contains(where: { $0.name == name }) else { return }
        var changed = subscriptions
        changed[index].selectedNode = name
        do {
            try save(changed)
            nodeName = name
            delay = nil
        } catch { self.error = error.localizedDescription }
    }

    func importFile(_ url: URL) {
        do { try importSource(name: url.deletingPathExtension().lastPathComponent, data: Subscription.readFile(url)) }
        catch { self.error = error.localizedDescription }
    }

    func importLink(name: String, link: String) async {
        guard !connected, !busy else { return }
        guard let url = URL(string: link.trimmingCharacters(in: .whitespacesAndNewlines)),
              Subscription.acceptsURL(url), !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            error = "请填写订阅名称和有效的 HTTPS 链接。"; return
        }
        busy = true
        do {
            let data = try await Subscription.download(url)
            busy = false
            try importSource(name: name, data: data)
        } catch let fault as URLError {
            busy = false
            error = "无法下载订阅。请检查网络连接，断开可能影响下载的其他 VPN 或代理后重试。\n\(fault.localizedDescription)"
        } catch {
            busy = false
            self.error = error.localizedDescription
        }
    }

    func removeSource(_ id: UUID) {
        guard !connected, !busy else { return }
        do {
            try save(subscriptions.filter { $0.id != id })
            if sourceID == id { selectSource(subscriptions.first?.id) }
        } catch { self.error = error.localizedDescription }
    }

    func connect() async {
        guard !busy, !connected, let node = nodes.first(where: { $0.name == nodeName }) else { return }
        busy = true
        defer { busy = false }
        do {
            let session = try Mihomo(core: Self.core(), node: node, port: Mihomo.defaultPort)
            self.session = session
            try await session.awaitReady()
            guard self.session === session else { return }
            guard session.running else { throw AppIssue("Mihomo 已退出。") }
            session.onExit = { [weak self] in
                self?.disconnect()
                self?.error = "Mihomo 已退出。"
            }
            connected = true
            delay = nil
        } catch {
            disconnect()
            self.error = error.localizedDescription
        }
    }

    func disconnect() {
        session?.stop()
        session = nil
        connected = false
        delay = nil
    }

    func measure() async {
        guard let session, connected, !measuring else { return }
        measuring = true
        defer { measuring = false }
        do {
            let result = try await session.probe(URL(string: "https://www.gstatic.com/generate_204")!)
            if self.session === session { delay = result }
        } catch {
            if self.session === session { self.error = "当前节点未测通指定地址。\n\(error.localizedDescription)" }
        }
    }

    static func core() throws -> URL {
        guard let url = Bundle.main.url(forAuxiliaryExecutable: "mihomo") else {
            throw AppIssue("应用包缺少 Mihomo，请重新复制完整的 ZPN.app。")
        }
        return url
    }

    private func importSource(name: String, data: Data) throws {
        guard !connected, !busy else { return }
        let label = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !label.isEmpty, label.count <= 70 else { throw AppIssue("订阅名称应为 1–70 个字符。") }
        let parsed = try Subscription.nodes(in: data)
        let source = Subscription(name: label, yaml: data, selectedNode: parsed[0].name)
        try save(subscriptions + [source])
        selectSource(source.id)
    }

    private func save(_ values: [Subscription]) throws {
        guard let store else { throw AppIssue("订阅存储目录不可用。") }
        let data = try JSONEncoder().encode(values)
        try data.write(to: store, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: store.path)
        subscriptions = values
    }
}
