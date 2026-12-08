# ZPN macOS Preview 1

适用于 Apple Silicon Mac（M 系列），系统需为 macOS 14 或更高版本。打开 DMG，把 ZPN 拖入「应用程序」。

此预览版提供 Clash / Mihomo YAML 文件与 HTTPS 订阅链接导入、选节点、本地 HTTP / SOCKS5 代理和当前连接测速。在需要走代理的应用里填写 `127.0.0.1:7897`。支持 YAML 中的内联节点，部分高级字段和协议尚未接入。

此版本提供本地代理。系统代理自动切换、TUN、其他三个内核、节点分组和自动更新待实现。DMG 内的应用使用临时签名，尚未经过 Apple 公证。

在 Apple Silicon macOS 上运行 `bash macos/build.sh output` 构建，产物与 SHA-256 文件在 `output`。GitHub Actions 使用本机回环测试验证打包后的应用能通过一个导入的 Mihomo 节点转发实际 HTTP 请求。
