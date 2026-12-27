# A · 电源模块板

7 个元件、16 个焊盘、4 组计入 BOM 的物料。点击 10k 命中 R1 与 R2，反选 R2 回到同一行。直接搜 R2 不应匹配 PWR2。C2 有自定义属性 `DNP=Yes` 且不计入 BOM。U1 型号为 DEMO-5V。此例有 18 段走线，无地铺铜。

从仓库根目录运行 `npm ci` 和 `npm run demo`，打开 `site/power-board.html`。已连接嘉立创 EDA 专业版时，可执行 `node dist/cli.js open examples/power-board` 直接读取本目录工程。

工程为 PCBLink 自制定位测试数据，DEMO 型号为虚构编号，禁止用于生产或采购。使用 [EasyEDA eprj3 Skill](https://github.com/easyeda/easyeda-eprj3-skill) 创建，模板许可见 [MIT 声明](../LICENSE-eprj3.txt)。`design.json` 记录初始建板输入，后续用客户端写入型号、贴装属性或孔位，最终以索引及配套 pcb、sch 文件为准。

[验收值](expected.json) 取自客户端导出。[原始 BOM](reference/BOM.csv) 是 UTF-16LE 制表符文件。[几何数据](reference/geometry.json) 仅保留校验所需字段，坐标为 mil，Y 轴向上。[正面](reference/top.svg) 和 [背面](reference/bottom.svg) 是根据客户端坐标单独绘制的焊盘中心参考图，黄色为 1 脚，白色为定位孔。无焊盘的一面只显示板底。
