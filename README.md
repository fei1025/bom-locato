# PCBLink

用浏览器查看嘉立创 EDA 交互式 BOM。当前为 **0.1.0 · M0 验证版**。

## 在 Windows 上直接用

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

索引需要配套的工程目录。单板可省略 `--board`，多板请填板名或 UUID。当前通过 PATH 中的 lceda-pro / easyeda-pro 或 `PCBLINK_EDA` 找客户端。保持客户端已启动并能够接受 CLI 请求。只在可信工程上运行。

每次在当前目录新建 `pcblink-probe-随机串`，包含工程副本、EDA 导出的 `BOM.csv`（UTF-16LE，制表符分列）、`geometry.json`（原始 API 数据）和 `preview.html`（位置验证）。目录由本机保留，不要整体分享。可用 serve 单独分享预览文件。失败的导入也可能留下工程副本。

预览可查位号和封装、切换正反面、点击列表或图中标记互相定位。它只表示中心点，未处理板框、焊盘形状、完整物料聚合和密集位置重叠，不能用来确认极性或指导生产。当前也没有公网部署、任务同步、正式打印导出和独立目录解析功能。

## 开发与复测

```powershell
npm.cmd test
npm.cmd run verify
node tests/offline.mjs
# 以下两项会短暂在局域网提供仓库内的模拟页面
$env:PCBLINK_TEST_LAN='1'
npm.cmd test
node tests/panel.mjs
```

测试默认使用本机 Chrome，Edge 可设 `$env:PCBLINK_BROWSER='msedge'`。详情参见[首轮实测与技术决策](docs/decisions/001-import-viewer.md)、[开发计划](docs/开发计划.md)。示例为本项目编写的模拟点位，不计入最终三套真实工程。

#嘉立创EDA AI生态热身赛
