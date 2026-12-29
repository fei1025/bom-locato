# PCBLink · 嘉立创 EDA 交互式 BOM 与扫码焊接助手

#嘉立创EDA AI生态热身赛

[目标验收表](docs/acceptance.md) · [三个测试案例](#cases) · [扫码安装](#scan) · [58 秒续焊演示（触控模拟）](docs/PCBLink-T12.mp4) · [装配定位演示](docs/PCBLink-M2.mp4)

手工焊接时，选中 10 kΩ 和 R0603，就能在板图上找到这一组电阻。点选板上的元件也能反查 BOM。中途停工时，按实物板编号保存进度，回来后继续处理待装和缺料的元件。

CLI 版本为 **0.3.0**，Windows 扫码扩展与助手开发版为 **0.9.0**。三个离线示例无需 EDA，支持导出 SVG 和 PDF。已验证桌面端生成、二维码解码和触控模拟，实体手机扫码和实际打印待验证。详见 [M2 实测](docs/M2验证.md)和[开发计划](docs/开发计划.md)。

<a id="scan"></a>

## 手机上手（M3 · T12 验收中）

[观看 58 秒双面板续焊演示](docs/PCBLink-T12.mp4) · [查看验收结果和待测项](docs/acceptance.md)。视频使用 Chrome 触控模拟。

1. 在 EDA 工程树核对 PCB 所属的板，打开并保存目标 PCB。点「PCBLink 扫码 → 生成并扫码焊接（局域网）」。菜单栏较窄时先展开顶部「⌄」。
2. 在同一可信 Wi-Fi 下扫码，用手机浏览器核对板名和版本，点「开始焊接」。先用独立编号试操作，确认实物板面与屏幕一致。密集板建议横屏，在「本面队列」搜索完整位号。
3. 点「完成」后确认顶部出现「已保存到本机」。刷新后选择原编号继续。点「复查」可找回跳过或缺料的位号。补料时先点「恢复待装」，再确认完成。
4. 换手机或端口前，先从「复查」导出进度 JSON。导入时输入原编号，确认预览后再替换。结束时点电脑上的「停止共享」。

### 开发者示例与备份说明

运行 `npm.cmd run demo` 后打开 `site/double-sided.html`，或通过配套的 0.9.0 扩展和助手扫码进入。点「开始焊接」，选定实物板编号和板面，按位号逐件或按组确认。支持翻面确认、撤销、跳过、缺料和复查。**按实物板编号自动保存到当前浏览器。** 点「复查」可导出 JSON 或换板。换设备、IP 或端口前请先备份。[续焊与导入说明](docs/M3-T11验证.md) [试用步骤与验证结果](docs/M3-T10验证.md)

## EDA 内一键扫码焊接（M3 · T10.6 · Windows）

只需分发 `PCBLink-Scan.eext`，内含 Windows 助手。**首次确认一次安装，此后直接点击扫码焊接。** 无需单独下载、选目录、复制密钥或设置开机自启。

1. 在嘉立创 EDA 专业版桌面端导入扩展，启用顶部菜单、外部交互，关闭该扩展的配置同步。
2. 打开并保存 PCB，选择「PCBLink 扫码 → 生成并扫码焊接（局域网）」。首次在 Windows 窗口点「确认并共享」。配对成功后自动生成当前板的二维码。EDA 权限、Windows 安全检查或防火墙可能另行提示。
3. 手机连接同一可信局域网扫码。共享期间保持面板打开。点「停止共享」后旧链接失效，助手退出。已加载的装配页可以继续离线使用。

**仅安装或升级**　先停止共享并退出旧版托盘助手。更新扩展后点「安装或修复助手」，确认并配对即可，不会发布工程。升级保留原有配对文件。已配对时可从同一入口修复或卸载。

开发者执行 `npm.cmd ci` 和 `npm.cmd run scan`，在 `output/M3/scan/` 获取扩展及校验摘要。详见 [安装与验证记录](docs/M3-T10.6验证.md)。

## 在 EDA 点击生成，手机扫码查看（M3 · T09 试用）

1. Windows 上打开嘉立创 EDA 专业版，保存当前 PCB。需要 Node.js 22.14 或以上版本和可用的 EDA CLI，实测客户端为 4.1.140。
2. 首次将本地工程的 `.eprj3` 索引拖到 [扫码焊接.cmd](扫码焊接.cmd)，保持助手运行。启动器记住上次路径，之后可直接双击。无需安装扩展。
3. 在 EDA 画布上方点 **生成并扫码焊接（启动局域网共享）**。浏览器自动显示二维码、板名、版本与待装数。用同一局域网的手机扫码，直接进入交互式装配页。
4. 通过电脑上的面板切换网卡、换端口、复制链接或停止共享。按 Ctrl+C 退出助手。只在可信局域网使用，获得链接的人可保存装配页。

已验证真实 EDA 点击、局域网回读、二维码解码和手机触屏模拟。实体手机验收待补。[查看实测、命令与排查方法](docs/M3-T09验证.md)

## 在嘉立创 EDA 中生成当前板（M3 · T08 仅本机）

Windows 上已用嘉立创 EDA 专业版 4.1.140 实测。用 EDA 打开本地工程并保存当前 PCB，把工程的 `.eprj3` 文件拖到 [EDA内生成.cmd](EDA内生成.cmd)。没有扩展时直接在 EDA 弹窗中点击「生成装配页」，生成一次后退出。需要 Node.js 22.14 或以上版本。

要反复从菜单生成，先在仓库根目录运行 `npm.cmd ci` 和 `npm.cmd run extension`，再从 EDA 的「高级 → 扩展管理器」导入 `output/M3/pcblink-local.eext`。重新运行上述启动器，保持助手窗口打开，在 PCB 页选择「高级 → PCBLink → 生成装配页（已保存的磁盘版）」。部分新窗口需要重新导入扩展。

两种入口均只读磁盘已保存版本，默认打开本机 HTML，不启动共享。详见 [实机截图、复现命令与已知限制](docs/M3-T08验证.md)。

<a id="cases"></a>

## 三个可运行的测试案例

准备 Git 和 Node.js 22.14 或更高版本。首次安装依赖需要联网。在 Windows PowerShell 中执行以下命令。已有源码时，在仓库根目录从 `npm.cmd ci` 开始。

```powershell
git clone https://github.com/fei1025/bom-locato.git
cd bom-locato
npm.cmd ci
npm.cmd run demo
Start-Process .\site\index.html
```

示例构建读取仓库内的工程图形和配套的官方 CLI 导出数据，无需 EDA 客户端。可整目录复制 `site`，也可单独发送其中任意一块板的 HTML。三个工程都为装配演示自制，不能用于下单或生产。

| 案例与工程说明 | 构建后单独打开 | 操作 | 预期结果 |
|---|---|---|---|
| A · [电源模块板](examples/power-board/README.md) | `Start-Process .\site\power-board.html` | 搜 R2，再清空并查看 C2 | 只定位电阻 R2，不命中 PWR2。C2 标为 DNP，不计入待装 |
| B · [多封装混装板](examples/mixed-board/README.md) | `Start-Process .\site\mixed-board.html` | 搜 10k 并选 R0603，再清空条件搜 DEMO-MX32 | 第一次仅显示 R1、R2，不混入 R0402。第二次定位 U1 |
| C · [双面贴装板](examples/double-sided/README.md) | `Start-Process .\site\double-sided.html` | 选 10k 组，切换板面，再点背面 U2 | 正面 R1、背面 R2 同组选中。点 U2 后定位对应 BOM 行 |

**自动复测**：安装 Chrome 后运行 `npm.cmd run test:m2`，也可先执行 `$env:PCBLINK_BROWSER='msedge'` 使用 Edge。预期三例均输出“通过”，元件数和焊盘数依次为 7/16、9/58、7/41。缺料、撤销和刷新续焊见[场景 D](docs/acceptance.md#scenario-d)。

连接桌面客户端后，运行 `node dist/cli.js open examples/double-sided` 可从工程重新读取。局域网分享单板使用 `node dist/cli.js serve site/double-sided.html --lan --open`。

## 从工程生成交互式网页

1. 安装 Node.js 22.14 或更高版本，打开嘉立创 EDA 专业版桌面客户端。保留索引旁的 pcb、sch 等目录。
2. 双击 **打开工程.cmd**，选择可信的 .eprj3 索引。多板工程在窗口里选板。也可以把索引直接拖到启动器上。首次启动缺少依赖时运行 npm ci。
3. 命令行显示本次输出路径，浏览器打开独立的 **assembly.html**。打开工程默认不发布网络服务。
4. 点击整行定位一组物料，点击位号只定位单件，点板上的封装反查左表。绿色位号代表正面，蓝色代表背面。方向按从实物背面观察的方式水平翻转。
5. 用搜索框、封装和板面筛选。图层菜单可以开关铜层、过孔和焊盘、封装、丝印、位号与焊盘编号。按 / 搜索，0 适应画布，Esc 清除选择并复位。
6. **保存离线版**会另存初始交互网页，包含本次物料和图形，不含原始工程目录。要分享，可把 assembly.html 拖到 **启动共享.cmd**，或用下方 serve 直接从工程发布。分享前确认 BOM、型号、板上标识等内容均允许公开。

```powershell
Set-Location E:\gpt\PCBLink
npm.cmd ci
npm.cmd run build
node dist/cli.js boards "D:\MyBoard"
node dist/cli.js open "D:\MyBoard\MyBoard.eprj3" --board PCB1
node dist/cli.js open "D:\MyBoard" --board PCB1 --no-open
node dist/cli.js serve "D:\MyBoard" --board PCB1 --lan --open
# 重新从此前 probe 或 open 的输出目录生成页面，不必再次调用客户端
node dist/cli.js render ".\pcblink-probe-xxxxxx" --board PCB1
```

板名重复时请指定 UUID。每次 open 在新目录生成工程副本和结果。render 会更新所选快照中的 assembly.html，旧版快照须手动确认板名正确。分层渲染复用了开源查看器的部分逻辑，详见[第三方说明](THIRD_PARTY_NOTICES.md)。验证范围见 [M1 实测报告](docs/M1验证.md)。

## 装配定位图

点击右上角 **装配图**，选择正面、背面或双面。可高亮当前选中项、筛选结果，或取消高亮。网页按当前图层输出完整板框，忽略平移缩放。SVG 一次保存一面，双面 PDF 按正面、背面分页。手机顶部用打印机图标打开菜单。完整位号优先匹配，其余关键词在位号、型号、参数、厂商、料号和封装中搜索。

```powershell
# 双面矢量 PDF，突出同一物料的两个位号
node dist/cli.js export site/double-sided.html --out output/装配.pdf --refs R1,R2
# 同时输出 定位-top.svg 和 定位-bottom.svg
node dist/cli.js export site/double-sided.html --out output/定位.svg --scale actual --side both
# 背面单页
node dist/cli.js export site/double-sided.html --out output/背面.pdf --paper A3 --side bottom --refs U2
# 自己的工程需要已连接客户端
node dist/cli.js export "D:\MyBoard" --board PCB1 --out output/装配.html
```

`export` 接受可信的工程目录、.eprj3 索引、已有 probe 目录或 PCBLink 装配 HTML。按输出扩展名决定格式，默认 A4、适应纸张、双面。已有文件需显式加 `--force` 覆盖。HTML 总是包含全部位号和板面。通用第三方 HTML 仅支持原样共享。

- 按实际尺寸打印用 `--scale actual`，打印对话框选 **实际大小 / 100%**，核对 50 mm 校准尺。超出纸面会提示更换纸型或改用 `fit`。背面已水平镜像。
- 网页离线 PDF 使用位图，目标 300 dpi，每页至多 1200 万像素。CLI 用本机 Chrome、Edge 或 Playwright Chromium 生成矢量 PDF。密集板请按物料分批高亮，放大复核丝印和 1 脚。
- 仅明确的元件自定义属性 `DNP=Yes/True/1/DNP` 会标作不贴装。只排除出 BOM 的元件仍可定位。采购数量遵循官方导出，未自动推断装配变体。

## 公网只读示例

`npm run demo` 在 `site/` 中生成入口和三块板共四个静态 HTML。可将这四个文件放到 HTTPS 静态站点。仓库提供[手动发布工作流](.github/workflows/pages.yml)，使用前确认目标仓库允许公开示例、Pages 来源设为 GitHub Actions，再从 main 手动运行「发布 PCBLink 只读示例」。日常提交不会触发发布。公网访问尚待现场验收。

只读页面支持搜索、选择和下载。此版本没有协作写入、登录、过期或撤回机制。不要把工程、probe 目录、个人 BOM 或本地分享面板直接发布到公网。网页交互、导出、客户端接入、共享和示例站由 PCBLink 实现，图形解析与渲染复用部分见[第三方说明](THIRD_PARTY_NOTICES.md)。

## 在 Windows 上共享已有 HTML

1. 双击 **启动共享.cmd**，选择可信的交互式 BOM HTML。也可以把文件拖到这个启动器上。没有自己的文件可选择 [双面模拟示例](examples/quick/index.html)。
2. 保持命令窗口运行。本机浏览器会打开带二维码和链接的分享面板。手机连接同一局域网后扫码，电脑可复制链接打开。
3. 在命令窗口按 Ctrl+C 停止。关闭浏览器不会停止服务。重新启动会生成新链接。

启动器会用本机 Node.js 构建，缺少依赖时会执行 `npm ci`。首次安装需要联网。启动器会主动打开局域网共享，纯本机查看请使用下面不带 `--lan` 的命令。

**共享边界**　页面在启动时读取一次，更新文件后需要重启。本工具仅提供快照，原页面的勾选或修改不会在不同设备间同步。链接含随机路径，局域网使用 HTTP，任何取得链接的人都可下载页面。请只在可信网络共享自己有权分享的文件。已有 HTML 自带 JavaScript，必须信任其来源。默认阻止外部字体、联网查询等请求，某些依赖远程资源的页面可能显示不完整。

## 命令行

实测 Windows x64，Node.js 22.21.1，Chrome，嘉立创 EDA 专业版 4.1.128。仅共享已有 HTML 无需安装 EDA、Skill 或 AI 工具。

```powershell
Set-Location E:\gpt\PCBLink
npm.cmd ci
npm.cmd run build
node dist/cli.js --help

# 本机预览
node dist/cli.js serve .\examples\quick\index.html --open

# 临时局域网分享。先用 Ctrl+C 停掉上一个服务
node dist/cli.js serve .\examples\quick\index.html --lan --open

# 列出网卡并检查 EDA。找不到客户端时可将 PCBLINK_EDA 环境变量设为完整程序路径
node dist/cli.js doctor

# 有多块网卡时用实际的 Wi-Fi 或以太网 IPv4 替换示例值
node dist/cli.js serve .\examples\quick\index.html --lan --ip 192.168.1.10 --port 8800

# 多文件页面逐一列出依赖。相对路径以 index.html 所在目录为准
node dist/cli.js serve "D:\BOM\index.html" --lan --asset app.js styles.css images/logo.png
```

终端显示的本机面板地址仅能在发布电脑打开。手机用面板内的分享链接。默认选取一个私有 IPv4 网卡和系统分配的端口。若手机无法访问，核对所选地址、Wi-Fi 访客隔离、主机防火墙对专用网络的入站限制和电脑休眠状态。不要在路由器做公网端口转发。

资源须显式指定，限定在入口目录下。支持 JS、CSS、常见图片和 WOFF 字体。不会递归发布整个目录。资源提示仅检查 HTML 静态引用，不能完整识别动态脚本和 CSS 依赖。单次内存快照上限 128 MiB。

## 读取 EDA 工程副本

```powershell
node dist/cli.js probe "D:\MyBoard\MyBoard.eprj3" --board PCB1
```

索引需要配套的工程目录。单板可省略 `--board`，多板请填板名或 UUID。当前通过 PATH 中的 lceda-pro / easyeda-pro 或 `PCBLINK_EDA` 找客户端。保持客户端已启动并能够接受 CLI 请求。只在可信工程上运行。支持独立离线会话的客户端会在临时离线会话中打开工程副本，前台模式不变。CLI 续焊记录与原工程路径关联，移动或重命名索引后旧记录不会自动迁移。

每次在当前目录新建 `pcblink-probe-随机串`，包含工程副本、EDA 导出的 `BOM.csv`（UTF-16LE，制表符分列）、`geometry.json`（原始 API 数据）和 `preview.html`（位置验证）。目录由本机保留，不要整体分享。可用 serve 单独分享预览文件。失败的导入也可能留下工程副本。

旧版 probe 的 preview.html 仅供排查。该预览可查位号和封装、切换正反面、点击列表或图中标记互相定位。它只表示中心点，未处理板框、焊盘形状、完整物料聚合和密集位置重叠，不能用来确认极性或指导生产。正式定位和导出请使用 assembly.html。

## 开发与复测

```powershell
npm.cmd test
npm.cmd run verify
npm.cmd run test:m2
npm.cmd run test:t12
# 使用当前客户端在独立会话复测三个公开工程
node tests/t12-live.mjs
node tests/offline.mjs
# 以下两项会短暂在局域网提供仓库内的模拟页面
$env:PCBLINK_TEST_LAN='1'
npm.cmd test
node tests/panel.mjs
```

测试默认使用本机 Chrome，Edge 可设 `$env:PCBLINK_BROWSER='msedge'`。详情参见[首轮实测与技术决策](docs/decisions/001-import-viewer.md)、[开发计划](docs/开发计划.md)。`examples/quick` 是共享兼容性测试用模拟页，另有三组完整工程见上表。
