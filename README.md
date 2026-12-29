# ZPN

ZPN（原名流枢 / FlowPivot）是一个多内核代理客户端项目。Windows x64 功能版位于 [`windows/client/`](windows/client/README.md)，支持真实核心转发，能力与验证范围见该目录说明。

浏览器直接打开 `index.html` 的版本仍是离线界面预览，不会运行内核、调用系统代理或访问外部站点。

## 浏览器离线预览

下载或克隆本仓库源码，用 Chrome 或 Edge 打开 `index.html`。如果下载的是 ZIP，请先完整解压。HTML、JS、CSS（包括共享的 `visuals.js`）需要放在同一目录。

- **订阅**：体验样本导入和本地文件格式识别；可整卡选择，支持右键更新样本、编辑名称和移除。
- **节点**：整行选择，不重绘页面；可模拟测延迟，按订阅顺序、延迟或名称排序。
- **首页和连接**：模拟启停、系统代理/TUN 模式、连接统计与流量显示。
- **检测**：连通性检测可添加和移除自定义网站，地址保存在当前浏览器；测速、连通性及 IP 数据均为模拟。
- **设置**：主题、模拟开机启动及 Mihomo、Xray、sing-box、V2Fly 的独立模拟版本管理。

## 验证

在安装了 Playwright 和 Chromium 的 Node.js 环境中执行 `node smoke.cjs`。已有浏览器时，可设置 `FLOWPIVOT_BROWSER` 指定 Chrome 可执行文件；`FLOWPIVOT_PLAYWRIGHT` 可指定预装 Playwright 模块的路径。测试覆盖七个页面、320–1440 px 的五种视口、节点切换与延迟排序、自定义检测站点持久化，并检查没有 HTTP(S) 请求或浏览器错误。

## Windows x64 · 0.2.0-alpha.56（预发布）

- 默认每 10 分钟对当前订阅的全部节点测一次延迟，最小化到托盘时也会运行。自动测速只刷新延迟，保留当前选中的节点。
- 在「设置 → 自动测速间隔（分钟）」中可设为 1–1440 分钟，填 0 关闭。重启后保留设置。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.56)

## Windows x64 · 0.2.0-alpha.55（历史预发布）

- 节点页显示可折叠的默认分组和自定义分组，每组可独立排序和测速。
- 页头的「分组管理」可添加、编辑和删除自定义分组。自动选择组可测速并切换到组内延迟最低的可用节点。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.55)

## Windows x64 · 0.2.0-alpha.54（历史预发布）

- 玻璃主题改为纯色页面背景，标题和右上角窗口按钮区域使用同一底色。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.54)

## Windows x64 · 0.2.0-alpha.53（历史预发布）

- 在「连接 → 分流规则」中可按进程名称配置直连或规则代理。也可点击连接表中的进程名称打开对应规则。
- 进程规则优先于域名和 IP 规则，保存后对新连接生效。
- 移除视频下载入口和随包下载器。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.53)

## Windows x64 · 0.2.0-alpha.51（历史预发布）

- 订阅下载出现网络错误时，提示检查其他 VPN、系统代理或 TUN 模式，并保留各内核的失败原因。
- 侧栏分隔线拖动时每帧最多更新一次宽度，减少连接列表较长时的卡顿。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.51)

## Windows x64 · 0.2.0-alpha.49（历史预发布）

- 原流枢 / FlowPivot 更名为 ZPN，安装向导、快捷方式和中英文界面统一使用新名称。
- 继续使用原有数据目录及安装标识。下载文件沿用 `FlowPivot-` 前缀，供旧版客户端识别更新。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.49)

## Windows x64 · 0.2.0-alpha.48（历史预发布）

- 「连接 → 显示列」可勾选默认隐藏的「进程」，并按目标或进程名搜索。
- 任务栏和托盘图标在连接时显示绿色对勾，断开后恢复原图标。
- 侧栏分隔线悬浮时保持细线，左侧菜单的选中和悬浮背景铺满侧栏两边。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.48)

## Windows x64 · 0.2.0-alpha.47（历史预发布）

- 普通窗口移除四周粗边框，保留边角拖拽缩放。侧栏下载和上传速率各自保持单行，并留出列间距。
- 批量测速期间可单独测一个节点，同一节点保留后启动的测试结果。
- 安装语言弹窗缩窄，安装完成默认勾选「打开流枢」。
- 随包提供视频下载工具。在「设置」打开免责声明弹窗，连续点击弹窗标题六次显示或隐藏「视频下载」入口。
- 「IP 纯净度检测」可手动勾选四个来源并分别查看报告。窄窗口中的「检测」子菜单改为浮层。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.47)

## Windows x64 · 0.2.0-alpha.44（历史预发布）

- 首页和托盘保存上次选择的代理模式。退出、重开或升级后，仍可按之前选择的 TUN 或系统代理启动。
- 安装器在关闭旧版前，识别并保留正在运行的流枢 TUN。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.44)

## Windows x64 · 0.2.0-alpha.43（历史预发布）

- 默认测速地址未返回有效延迟时尝试 HTTPS 备用地址。没有延迟结果时显示「未测通」，已设定的自定义地址仍单独使用。
- 单节点测速期间可启动批量测速。同一轮可以复用正在进行的单测。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.43)

## Windows x64 · 0.2.0-alpha.41（历史预发布）

- 「设置」新增「在 GitHub 收藏」，在默认浏览器打开流枢仓库。登录 GitHub 后可在仓库页点击 Star。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.41)

## Windows x64 · 0.2.0-alpha.40（历史预发布）

- 点击节点右侧的波形图标或延迟值可单独测速，页首按钮继续支持批量测试。
- 节点页支持按订阅创建、编辑和筛选分组。订阅卡片操作由右键菜单打开。
- 鼠标悬停只显示细描边，已选节点保留高亮底色。
- 安装器检测 WebView2，缺少时会联网安装运行库。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.40)

## Windows x64 · 0.2.0-alpha.38（历史预发布）

- 导入链接时填写订阅名称，导入预览会显示所填名称。
- 可以在连接中从首页或托盘切换系统代理和 TUN，沿用当前节点和端口。
- 首页链路动画去掉点阵和多余刻度。IP 检测页分开显示风险评分、风险等级和检测标记。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.38)

## Windows x64 · 0.2.0-alpha.37（历史预发布）

- 连通性检测在后台并行运行，每个站点完成时立即显示状态和用时，期间可以切换页面、添加或移除站点。
- TUN 使用阿里公共 DNS 和 DNSPod 两路加密 DNS，供网站与代理节点域名解析。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.37)

## Windows x64 · 0.2.0-alpha.36（历史预发布）

- 首页和托盘只提供「系统代理」和「TUN」。
- 打开客户端时申请 Windows 管理员权限。授权后，本次运行期间启动和停止 TUN 无需再次确认。取消授权仍可使用系统代理。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.36)

## Windows x64 · 0.2.0-alpha.35（历史预发布）

- TUN 改用 gVisor 用户态协议栈，解决 Windows 防火墙拦截系统栈 TCP 转发导致的断网。
- 启动前检查 TUN 地址是否已被其他虚拟网卡占用，冲突时提示先关闭其他代理软件的 TUN 模式。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.35)

## Windows x64 · 0.2.0-alpha.34（历史预发布）

- 拖动窗口四边和四角可调整大小，首页、节点和设置随可用宽度重新排版。
- 各页使用一致的固定标题区域，最小化、最大化和关闭按钮位于主界面右上角。
- 节点支持双列显示和按延迟实时排序，测速使用 Mihomo 统一延迟。订阅预览和分流规则布局已调整。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.34)

## Windows x64 · 0.2.0-alpha.29（历史预发布）

- 托盘右键可直接启停代理、选择代理模式、切换订阅及节点。
- 普通与最大化窗口的标题栏贴齐顶部。左侧导航和内容区之间的分隔线可拖动，宽度会自动保存。

订阅导入会先显示 Mihomo、Xray、sing-box 和 V2Fly 的兼容结果，可展开查看节点并多选保存。每项保存为独立订阅，更新保留选定的内核和请求格式。Clash YAML 的 VMess 节点支持旧式 WebSocket 字段。

[GitHub 安装包和免安装包](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.29)

## Windows x64 · 0.2.0-alpha.27（GitHub 预发布）

- 确认安装后，自动退出可识别的流枢旧进程，再卸载旧安装版并安装新版；保留用户订阅和设置。免安装版只退出，不删除文件。
- 订阅支持后台导入和拖放文件；测速时仍可启停代理或切换节点。
- 连接后托盘图标显示绿色标记；新版修复自绘标题栏的顶部白条和按钮样式。

- 链接订阅可通过右键或「···」菜单复制完整订阅链接。
- 每个订阅独立记住上次选中的节点；重启软件后仍保留。
- 本地订阅库打开失败时会重试、尝试恢复可用的加密备份；需要新建时先确认并保留原文件。

更新订阅时，只有正在使用的节点配置改变或被移除才会断开代理，并弹出 3 秒提醒；其他更新不会中断连接。支持单订阅自动更新间隔（右键设置，0 为关闭）。新配置默认使用暖纸主题，已保存的主题保持不变。Windows 标题栏关闭按钮不再绘制矩形焦点框。

本机代理默认固定在 `127.0.0.1:7897`。重新启动、重新连接和切换节点不会改变端口。停止代理后，可在「设置 → 本机代理端口」自定义；端口被占用时会提示，不会自动改用随机端口。

Git 使用 HTTPS 远程地址时，可在仓库目录配置一次。运行 Git 命令时需启动流枢，若自定义了端口请相应替换。

```powershell
git config http.proxy http://127.0.0.1:7897
```

Windows x64 安装包、免安装 ZIP、SHA-256 和第三方许可见 [GitHub Releases](https://github.com/KIT-1121/flowpivot/releases/tag/v0.2.0-alpha.27)。本版本不包含 Android、Windows 32 位、macOS 或 Linux 安装包。
