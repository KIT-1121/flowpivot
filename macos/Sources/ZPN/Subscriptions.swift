import Foundation
import Yams

struct ProxyNode {
    let name: String
    let kind: String
    let config: [String: Any]
}

struct Subscription: Codable, Identifiable {
    var id = UUID()
    let name: String
    let yaml: Data
    var selectedNode: String

    static let limit = 1_600_000
    private static let protocols: Set<String> = [
        "ss", "vmess", "vless", "trojan", "hysteria", "hysteria2", "tuic",
        "http", "socks5", "anytls"
    ]
    private static let fields = Set("""
        name type server port username password cipher uuid alterId network tls servername sni skip-cert-verify
        udp ws-opts grpc-opts alpn flow client-fingerprint reality-opts obfs obfs-password auth auth-str
        up down congestion-controller udp-relay-mode reduce-rtt disable-sni version ip-version packet-encoding
        http-opts h2-opts tfo fast-open smux idle-session-check-interval idle-session-timeout min-idle-session
        heartbeat-interval request-timeout recv-window-conn recv-window disable-mtu-discovery
        v2ray-http-upgrade v2ray-http-upgrade-fast-open
        """.split(whereSeparator: \.isWhitespace).map(String.init))

    static func nodes(in data: Data) throws -> [ProxyNode] {
        guard data.count <= limit, let text = String(data: data, encoding: .utf8) else {
            throw AppIssue("订阅必须是 1.6 MB 以内的 UTF-8 YAML。")
        }
        let parsed: Any?
        do { parsed = try Yams.load(yaml: text) }
        catch { throw AppIssue("无法解析 YAML，请检查文件格式。") }
        guard let document = parsed as? [String: Any],
              let proxies = document["proxies"] as? [Any], proxies.count <= 1500 else {
            throw AppIssue("请选择含有内联 proxies 节点的 Clash / Mihomo YAML。")
        }
        var names = Set<String>()
        let nodes: [ProxyNode] = proxies.compactMap { item in
            guard var proxy = item as? [String: Any],
                  let name = proxy["name"] as? String, !name.isEmpty,
                  let kind = proxy["type"] as? String, protocols.contains(kind),
                  let server = proxy["server"] as? String, !server.isEmpty,
                  let port = (proxy["port"] as? Int) ?? (proxy["port"] as? String).flatMap(Int.init),
                  (1...65535).contains(port),
                  Set(proxy.keys).isSubset(of: fields), names.insert(name).inserted else {
                return nil
            }
            proxy["name"] = "ZPN-NODE"
            proxy["port"] = port
            return ProxyNode(name: name, kind: kind, config: proxy)
        }
        guard !nodes.isEmpty else {
            throw AppIssue("订阅中没有此预览版支持的 Mihomo 节点。")
        }
        return nodes
    }

    static func readFile(_ url: URL) throws -> Data {
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        let data = try file.read(upToCount: limit + 1) ?? Data()
        guard data.count <= limit else { throw AppIssue("订阅文件超过 1.6 MB。") }
        return data
    }

    static func download(_ url: URL) async throws -> Data {
        guard acceptsURL(url) else {
            throw AppIssue("请输入有效的 HTTPS 订阅链接。")
        }
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 20
        let session = URLSession(configuration: config, delegate: SubscriptionRedirects(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url)
        request.setValue("clash-verge/v2.5.9", forHTTPHeaderField: "User-Agent")
        request.setValue("application/yaml, text/yaml, text/plain, */*", forHTTPHeaderField: "Accept")
        let (bytes, response) = try await session.bytes(for: request)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            throw AppIssue("订阅服务器返回 HTTP \(status)。请检查服务商或订阅链接。")
        }
        guard response.expectedContentLength <= Int64(limit) else {
            throw AppIssue("订阅响应超过 1.6 MB。")
        }
        var data = Data()
        for try await byte in bytes {
            guard data.count < limit else { throw AppIssue("订阅响应超过 1.6 MB。") }
            data.append(byte)
        }
        return data
    }

    static func acceptsURL(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && url.host != nil && url.user == nil && url.password == nil
    }
}

private final class SubscriptionRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(request.url.map(Subscription.acceptsURL) == true ? request : nil)
    }
}

struct AppIssue: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}
