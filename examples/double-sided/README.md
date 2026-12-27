# C · 双面贴装板

7 个元件、5 组物料、39 个元件焊盘及 2 个多层定位孔焊盘。点击 10k，正面 R1、背面 R2 同时高亮。背面还有 U2 和 C2。U2 旋转 270°，1 脚在 (972.6, 450.4) mil。孔心分别在 (105, 110) 和 (1280, 735) mil，背面镜像后左右互换。此板仅演示封装定位，电气引脚设为 NC。

从仓库根目录运行 `npm ci` 和 `npm run demo`，打开 `site/double-sided.html`。已连接嘉立创 EDA 专业版时，可执行 `node dist/cli.js open examples/double-sided` 直接读取本目录工程。

工程为 PCBLink 自制定位测试数据，DEMO 型号为虚构编号，禁止用于生产或采购。使用 [EasyEDA eprj3 Skill](https://github.com/easyeda/easyeda-eprj3-skill) 创建，模板许可见 [MIT 声明](../LICENSE-eprj3.txt)。`design.json` 记录初始建板输入，后续用客户端写入型号、贴装属性或孔位，最终以索引及配套 pcb、sch 文件为准。

[验收值](expected.json) 取自客户端导出。[原始 BOM](reference/BOM.csv) 是 UTF-16LE 制表符文件。[几何数据](reference/geometry.json) 仅保留校验所需字段，坐标为 mil，Y 轴向上。[正面](reference/top.svg) 和 [背面](reference/bottom.svg) 是根据客户端坐标单独绘制的焊盘中心参考图，黄色为 1 脚，白色为定位孔。无焊盘的一面只显示板底。
