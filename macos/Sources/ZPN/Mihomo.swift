import Darwin
import Foundation
import Yams

final class Mihomo {
    static let defaultPort = 7897
    private let process = Process()
    private let directory: URL
    private let port: Int
    private let controlPort: Int
    private let secret = UUID().uuidString

    var running: Bool { process.isRunning }
    var onExit: (@MainActor () -> Void)?

    init(core: URL, node: ProxyNode, port: Int) throws {
        self.port = port
        guard try Self.localPort(port) == port else { throw AppIssue("无效的本机代理端口。") }
        controlPort = try Self.localPort()
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("zpn-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false,
                                                attributes: [.posixPermissions: 0o700])
        do {
            let config: [String: Any] = [
                "mixed-port": port, "allow-lan": false, "bind-address": "127.0.0.1",
                "mode": "global", "log-level": "silent", "find-process-mode": "off",
                "ipv6": false, "external-controller": "127.0.0.1:\(controlPort)", "secret": secret,
                "tun": ["enable": false], "profile": ["store-selected": false, "store-fake-ip": false],
                "proxies": [node.config], "proxy-groups": [["name": "ZPN", "type": "select", "proxies": ["ZPN-NODE"]]]
            ]
            let file = directory.appendingPathComponent("config.yaml")
            try Yams.dump(object: config).write(to: file, atomically: true, encoding: .utf8)
            process.executableURL = core
            process.arguments = ["-d", directory.path, "-f", file.path]
            process.standardOutput = FileHandle.nullDevice
            process.standardError = FileHandle.nullDevice
            process.terminationHandler = { [weak self] _ in
                DispatchQueue.main.async { [weak self] in self?.onExit?() }
            }
            try process.run()
        } catch {
            try? FileManager.default.removeItem(at: directory)
            throw error
        }
    }

    func awaitReady() async throws {
        let session = Self.client()
        defer { session.invalidateAndCancel() }
        let endpoint = URL(string: "http://127.0.0.1:\(controlPort)")!
        var request = URLRequest(url: endpoint.appendingPathComponent("version"), timeoutInterval: 0.5)
        request.setValue("Bearer \(secret)", forHTTPHeaderField: "Authorization")
        for _ in 0..<40 {
            guard process.isRunning else { throw AppIssue("Mihomo 无法启动。请检查节点是否兼容。") }
            if let (_, response) = try? await session.data(for: request),
               (response as? HTTPURLResponse)?.statusCode == 200 {
                request = URLRequest(url: endpoint.appendingPathComponent("proxies").appendingPathComponent("GLOBAL"), timeoutInterval: 1)
                request.httpMethod = "PUT"
                request.setValue("Bearer \(secret)", forHTTPHeaderField: "Authorization")
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                request.httpBody = Data(#"{"name":"ZPN-NODE"}"#.utf8)
                let (_, selected) = try await session.data(for: request)
                guard (selected as? HTTPURLResponse)?.statusCode == 204 else {
                    throw AppIssue("Mihomo 未能选中代理节点。")
                }
                return
            }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        throw AppIssue("等待 Mihomo 启动超时。")
    }

    func probe(_ endpoint: URL) async throws -> Int {
        let session = Self.client(port: port)
        defer { session.invalidateAndCancel() }
        let start = DispatchTime.now().uptimeNanoseconds
        let (_, response) = try await session.data(from: endpoint)
        guard let code = (response as? HTTPURLResponse)?.statusCode, (200...299).contains(code) else {
            throw AppIssue("测速地址没有返回成功响应。")
        }
        return Int((DispatchTime.now().uptimeNanoseconds - start) / 1_000_000)
    }

    func stop() {
        onExit = nil
        if process.isRunning {
            process.terminate()
        }
    }

    deinit { stop(); try? FileManager.default.removeItem(at: directory) }

    static func localPort(_ port: Int = 0) throws -> Int {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { throw AppIssue("无法创建本机监听。") }
        defer { close(fd) }
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = in_port_t(port).bigEndian
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        var size = socklen_t(MemoryLayout<sockaddr_in>.size)
        try withUnsafeMutablePointer(to: &address) { pointer in
            try pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { socketAddress in
                guard bind(fd, socketAddress, size) == 0, getsockname(fd, socketAddress, &size) == 0 else {
                    throw AppIssue("本机代理端口 \(port) 已被占用。")
                }
            }
        }
        return Int(UInt16(bigEndian: address.sin_port))
    }

    private static func client(port: Int? = nil) -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 10
        configuration.timeoutIntervalForResource = 10
        configuration.connectionProxyDictionary = [
            "HTTPEnable": port == nil ? 0 : 1, "HTTPProxy": "127.0.0.1", "HTTPPort": port ?? 0,
            "HTTPSEnable": port == nil ? 0 : 1, "HTTPSProxy": "127.0.0.1", "HTTPSPort": port ?? 0,
            "SOCKSEnable": 0
        ]
        return URLSession(configuration: configuration)
    }
}
