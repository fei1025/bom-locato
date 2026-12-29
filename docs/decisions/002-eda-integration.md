# T09.5 · 纯 EDA 插件可行性与安装方案

2026-12-28 · Windows x64 · 嘉立创 EDA 专业版 4.1.140.8cc86230 · [返回开发计划](../开发计划.md#t095)

## T10.6 更新

0.8.0 在 Windows 桌面端沿用独立助手和固定启动协议。内嵌面板从扩展读取安装包字节，在 EDA 文档目录临时写入并回读校验，通过 `sys_Window.open` 打开。确认后使用临时 RSA 公钥接收加密凭据，通过已有回环控制服务验证配对。安装器不开放新的网络接口。升级使用「安装或修复助手」可保持工程关闭共享。见 [T10.6 记录](../M3-T10.6验证.md)。

## T10.5 更新

Windows 客户端 4.1.140 在真实菜单点击中可通过 `sys_Window.open` 唤起本机已注册协议。扩展与 Windows 助手版本 0.7.0 起使用 `pcblink-scan://start`。安装器只注册当前用户的固定唤起命令，助手收到配对验证通过的发布请求后才监听局域网。停止、失联、空唤起均有退出路径。不再创建登录启动项或常驻托盘。详见 [T10.5 验证](../M3-T10.5验证.md)。

## T09.5 结论与证据范围

**纯插件方案目前卡在局域网网页托管。** 目标是仅安装一个 `.eext`，不运行独立助手、不把设计上传公网，手机用普通浏览器扫码直接打开页面。生成 HTML、在电脑上预览和让另一台设备访问是三项不同的能力。当前版本的公开接口可以支持前两项，未找到第三项所需的入站 HTTP 监听或静态页面托管接口。

**选型决定**　已复核官方文档、本机 CLI 静态 API 目录和官方 SDK 类型声明。三者都没有给出能直接接收手机 HTTP 请求的入口。当前版本满足下文的 A 转 B 条件，已完成当前用户级安装与卸载测试。若后续官方增加入站监听或静态托管能力，按 A 的最小测试重新评估。

初次调研时未连接客户端。后续在 4.1.140 的独立示例窗口运行最小测试扩展，外部交互关闭和开启时均无法加载 node:http，也没有启动监听。已实施 B，详见[实测与交付记录](../M3-T09.5验证.md)。

| 要解决的问题 | 已核对的接口与证据 | 对 PCBLink 的意义 |
|---|---|---|
| 选中当前板 | [T08 实测](../M3-T08验证.md) 已核对工程 UUID、板 UUID 和标签页 | 可以确定点击时的目标板。后台方案还需验证 GUI 多窗口下是否能直接定位工程或传递完整快照 |
| 生成内容 | 本机 `PCB_ManufactureData.getInteractiveBomFile` 返回 `File 或 undefined`。另有 `getBomFile` 和元件、焊盘接口 | 可以获取文件或装配数据。原生 BOM 文件与 PCBLink 自有页面的功能、版本和字段需分别核对 |
| 在 EDA 内显示二维码 | [SYS_IFrame.openIFrame](https://prodocs.lceda.cn/cn/api/reference/pro-api.sys_iframe.openiframe.html) 可打开扩展包内的 HTML | 可以设计内嵌面板。需用真实扩展验证，独立脚本不支持该调用 |
| 提供可扫码的网址 | [SYS_FileSystem.createObjectURL](https://prodocs.lceda.cn/cn/api/reference/pro-api.sys_filesystem.createobjecturl.html) 为 Blob 或 File 创建对象地址 | 手机无法用电脑上的对象地址、文件路径或回环地址直接取得页面 |
| 网络连接 | [SYS_ClientUrl.request](https://prodocs.lceda.cn/cn/api/reference/pro-api.sys_clienturl.request.html) 发起请求，[SYS_WebSocket.register](https://prodocs.lceda.cn/cn/api/reference/pro-api.sys_websocket.register.html) 连接已有服务。两者需外部交互权限 | 可评估用于连接本机助手。没有找到允许手机连接进来的服务端方法 |
| 运行环境 | [扩展开发指南](https://prodocs.lceda.cn/cn/api/guide/how-to-start.html) 说明扩展的运行环境与访问限制 | 不假设扩展能使用 Node.js 的 `http`、`net` 或启动外部程序。CLI 的 MCP 控制接口不用于分发网页 |

### 如何复核

以下为只读查询，可在客户端升级后重复。先记录版本，再按关键词、类和方法逐层查看。

```powershell
lceda-pro --help | Select-Object -First 1
lceda-pro doctor | Out-String
foreach ($term in 'HTTP','server','TCP','socket','listen','监听端口','服务器','系统 /') {
    $result = lceda-pro doc api --search $term | ConvertFrom-Json
    [PSCustomObject]@{ Query=$term; Count=$result.value.total; Matches=$result.value.matches.name -join ', ' }
}
lceda-pro doc api --class-name SYS_WebSocket | Out-String
lceda-pro doc api --class-name SYS_ClientUrl | Out-String
lceda-pro doc api --class-name PCB_ManufactureData --method-name getInteractiveBomFile | Out-String
```

本机查询结果中，`HTTP`、`server`、`TCP`、`监听端口` 均为 0 项。`listen` 匹配 8 项，均与应用事件监听有关。`socket` 只匹配 `SYS_WebSocket`，方法为 `register`、`send`、`close`。`SYS_ClientUrl` 只有 `request`。同时检查了系统类目录和文件、窗口、消息总线接口，未发现局域网静态托管能力。关键词匹配结果仅作为选型证据，不代表所有未来版本。

### SDK 复核

核对 [官方 SDK 1.6.33](https://github.com/easyeda/pro-api-sdk/tree/6dd790c92482968f6431709fad80da6cc01b0b07) 及其锁定的 [@jlceda/pro-api-types 0.4.33](https://www.npmjs.com/package/@jlceda/pro-api-types/v/0.4.33)。类型包已按锁文件校验完整性。检查系统类和全部 `.d.ts` 声明，能找到 `getInteractiveBomFile` 和 `openIFrame`，未找到 `listen()`、`createServer`、`HttpServer`、`WebSocketServer` 等监听或建站入口。

SDK 的 [build/dev.ts](https://github.com/easyeda/pro-api-sdk/blob/6dd790c92482968f6431709fad80da6cc01b0b07/build/dev.ts) 确实调用了 `new WebSocketServer`，但它由 `npm run debug` 在开发电脑启动，监听 59394 用于调试和推送扩展包。它需要额外进程，且没有向手机提供装配网页的功能。

## A · 先验证纯插件

1. 在目标客户端复核扩展 SDK、官方接口或厂商明确支持的页面托管方式。记录版本、权限、接口签名和返回值。若支持直接托管文件，也可采用，无需自行实现 HTTP 服务器。
2. 若有候选接口，只安装测试扩展，先用固定文本页验证。关闭 PCBLink 助手，确保没有其他服务代管测试页。选择局域网网卡，显示实际 URL 和随机测试标记，实体手机扫码核对标记。停止后用新请求确认页面不可达。若失败，先用同一网卡上的 T09 示例对照排除网络隔离和防火墙。
3. 最小页通过后，验证插件独立生成双面板快照、核对版本和料件、展示二维码、重复发布与释放端口。保持主机不连接公网时也能在局域网使用。

**切换条件**　若目标版本的官方 SDK 与接口目录复核后仍无受支持的入站监听或静态托管路径，记录缺失的能力即可转 B，不要求调用不存在的接口。若有候选接口，需记录最小页的复现步骤和受限原因后才能转 B。仅遇到桥接未连接、网卡错误或手机连不上时，保持待验证状态。A 通过则停止 B 的开发。

## B · 仅在 A 受阻后实施

| 环节 | 设计与验证 |
|---|---|
| 一次安装 | 扩展内置 Windows 助手安装程序，使用系统 .NET Framework。检测 EDA 版本和扩展状态。[T09 前的安装试验](../M3-T08验证.md) 曾出现 CLI 返回 false，首次引导需保留官方扩展管理器确认路径，并核实确已启用 |
| 助手就绪 | 0.7.0 使用 Windows 协议按需启动。日常无需打开 CMD 或安装 Node.js。助手就绪时不向局域网发布任何设计 |
| 自动选板 | 优先由扩展提交当前板的白名单快照。若仍需磁盘工程，助手用本机可信会话校验目标、板 UUID 和保存状态。先验证普通 GUI 窗口缺失路径时的处理。不能可靠匹配则阻断并解释，禁止猜测第一块板或复用不匹配的上次路径 |
| 本机通信 | 优先评估复用现有 CLI 与 EDA 消息机制。若改用回环连接，先验证授权、配对、请求来源和过期处理。不给手机开放管理接口，不接受远端命令和文件路径 |
| 发布与停止 | 用户点击后才复用 [T09 只读发布](../M3-T09验证.md)。扩展面板展示板名、版本、待装数、异常、网卡、端口、二维码、复制和停止。换地址刷新二维码，失败保留上次成功版本。关闭工程或退出助手时停止对应发布 |
| 升级与卸载 | 验证版本不匹配提示、重装幂等、单实例和卸载清理。移除助手及其启动项、释放监听端口，保留用户工程和个人数据 |

## 验收清单

| 场景 | 通过标准 | 当前状态 |
|---|---|---|
| 方案判定 | 记录 A 的支持证据或具体阻塞点，确定交付形态 | A 未找到托管入口，B 已完成真实菜单及临时 EXE 发布验证 |
| 干净安装、重启和换工程 | 只做首次配置。重启后打开另一工程，直接在 EDA 点一次看到二维码，无需另启助手或拖索引 | 开发机实装、按启动项冷启动、同一助手跨工程通过。干净系统重登和 GUI 配置保留未测 |
| 多板及保存状态 | 同名工程、非首块板和未保存变更均按 AC13 处理。保留工程摘要及失败记录 | 集成版已模拟未保存阻断，真实四板工程 PCB1_1 已通过 |
| 手机与网络 | 实体手机扫码核对目标板，测试 R2 双向定位、换地址、停止及旧页操作。按 AC14 留同屏录像 | T09.5 实际二维码解码、主机触屏模拟通过，真机待验 |
| 生命周期 | 停止后无法新访问，重开工程不会自动发布。若采用 B，另验证升级、卸载和启动项清理 | 手动停止和 75 秒失联自动停止通过，正式安装、同版修复、开关自启、启动命令及卸载通过。跨版本升级与实际重登待验 |

交付时记录采用的方案、客户端版本、权限、安装包或扩展版本和实测证据。若仍需每次手动启动助手或切换工程时拖入索引，T09.5 不通过。
