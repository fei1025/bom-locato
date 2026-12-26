# M0 · 导入、查看器与分享验证

2026-12-26 · Windows x64 · Node 22.21.1 · 桌面 Chrome

## 当前结论

CLI 能在工程副本中导出真实 BOM 和原始几何。M1 先用此路径建立基准。官方 Viewer 可作本机核对视图。分享端先走自有装配图层，避免下发原工程，确保点击、翻面和导出使用同一份几何。是否能直接复用 Viewer 的部分渲染代码，待核对依赖、许可与视图变换。暂不宣称可脱离 EDA 解析任意工程。

| 任务 | 证据 | 状态 |
|---|---|---|
| T01 | 独立本地 Git、依赖锁、工程与验证数据隔离 | 本地就绪，未公开到 GitHub |
| T02 | 两份本机现有 HTML，官方格式示例和 RA6E2 双面工程 | 已取样，未逐脚人工标注和双面截图对照 |
| T03 | 模拟页通过 WLAN 地址访问、面板二维码解码正确、停止后无法请求 | 本机通过，真机跨设备待测 |
| T04 | 两份工程的 CLI 输出见下表 | 样本验证通过，仍需做原理图字段对照 |
| T05 | Viewer 选中、取消、错误位号和 SVG 对照 | 正向通过，反向点击尚无已验证的公开回调，导出不含选区 |
| T06 | 精简 HTML 在离线移动视口双向点击、翻面，无网络请求 | 中心点通过，非装配级几何 |
| T07 | 本文及 tests 复测脚本 | 已记录，M1 以独立视图为主 |

## 工程实测

官方 [easyeda-eprj3-format](https://github.com/easyeda/easyeda-eprj3-format) 的 example/eprj3-example，以及 [easyeda-viewer](https://github.com/easyeda/easyeda-viewer) 的 samples/RA6E2-eprj3。均为本机验证输入，不随仓库提交，不代表取得样例再分发许可。

| 工程与板名 | BOM 行数（不含表头） | 元件 | 顶层 / 底层 | 焊盘 API 记录 | BOM 字节 |
|---|---:|---:|---:|---:|---:|
| eprj3-example / PCB1 | 3 | 12 | 12 / 0 | 25 | 696 |
| RA6E2 / PCB1 | 20 | 35 | 17 / 18 | 175 | 3170 |

- 客户端为大陆版 JLCEDA Pro 4.1.128.eafc08c8。官方 detector、`--help`、`doctor`、`mode query` 与分级 `doc api` 已调用。端点连接成功，版本一致。首次查询 ONLINE，最后 HALF_OFFLINE，工具未调用模式切换。
- 用 `open --path ... --headless true` 加载副本。最初立即读取列表得到空值，现用 `dmt_Project.waitForReady` 配合有界重试。选择 `dmt_Pcb.getAllPcbsInfo` 的目标后，调用 `openDocument` 和 `waitForDocumentReady`，再取元件、焊盘和 `getBomFile`。没有写入 Source API，无需等待落盘。各次自动化会话已用 `session close --destroy true` 关闭。
- eprj3-example 中 C1/C2/C3 为 180 pF，C1 位于顶层、90°。RA6E2 中 C1 位于底层，原始坐标 (4414.6245, -2800)、270°；U1 位于顶层、-135°。原始单位与标准模型分开，未按 mm 发布。元件内焊盘记录只有编号、网络与 ID 摘要，完整几何需与另一份焊盘列表建立关联。不能把独立焊盘直接算入元件。
- 两工程 PCB1.epcb2 的源文件与验证副本哈希一致。eprj3-example 文件哈希前缀 1677EE414708664F，RA6E2 文件哈希前缀 6B115E6B10FF2D6B。

## 浏览器与 Viewer

- 使用 [v0.7.17 独立 HTML](https://github.com/easyeda/easyeda-viewer/releases/tag/v0.7.17)，公开 API 1.4.0。明确打开 PCB1。分别选中 R1 和 C1，各命中 1 项，虚构位号为 0。选中前后 SVG 完全相同。当前可枚举的选择相关方法只有 selectByDesignators、clearSelection。后续需用独立图层补足反向选择与选区打印。
- 两份已有 BOM 均仅通过回环地址加载，得到 51 和 43 个表格行元素，均有两个 canvas，点击物料后首个画布截图发生变化。未核对所有高亮位号。页面控制台出现“离线焊接辅助工具数据错误 []”及外部字体、联网查询被拦截提示，没有未捕获异常。第三方远程功能未验证。
- RA6E2 精简预览在 390×844 触摸模拟、离线模式下逐个点击 35 行，选中位号相符，图形反选样本通过。观察到 0 个 HTTP(S) 请求，打印生成非空 PDF 字节。仅证明预览可打印，不等同于装配图、比例尺和方向验收。
- LAN 测试只分享自制模拟数据。已在同一台主机上解码实际面板二维码、访问 WLAN 地址、验证 8 个点位与停止服务。未改动系统防火墙。跨设备仍需在另一台手机或平板实际打开，记录网络、加载、点选及服务停止后的重载结果。

## 复测方式

将两个官方仓库和 Viewer 对应版本 HTML 放在本地忽略目录，按实际路径调整。根目录执行以下命令。

```powershell
npm.cmd run build
$format = '.local/easyeda-eprj3-format-main/example/eprj3-example'
$ra = '.local/easyeda-viewer-main/samples/RA6E2-eprj3'
node dist/cli.js probe "$format/eprj3-example.eprj3"
node dist/cli.js probe "$ra/RA6E2.eprj3" --board PCB1
node tests/viewer.mjs .local/viewer.html $format R1
node tests/viewer.mjs .local/viewer.html $ra C1
# 以下替换为上面输出的实际路径，以及有权本地测试的嘉立创交互式 BOM
node tests/offline.mjs "pcblink-probe-xxxxxx/preview.html"
node tests/browser.mjs "D:\BOM\index.html"
```

下一步先补第二设备扫码和非对称封装 1 脚人工基准，再做 BOM TSV 解码、物料与实例匹配、几何标准化。测试标准保留在开发计划 AC01～AC16。
