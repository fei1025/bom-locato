# 第三方说明

PCBLink 集成 [EasyEDA Viewer](https://github.com/easyeda/easyeda-viewer) 0.7.17 的部分 TypeScript 源码，© EasyEDA 及该项目贡献者。许可为 [Apache License 2.0](vendor/easyeda/LICENSE)。快照来自上游 src/core，保留于 vendor/easyeda，使用其 eprj3 解析、模型、PCB 图元与 SVG 序列化逻辑。仅在构建环节用本项目的 Node 场景节点替代浏览器渲染依赖。共享文件不包含原工程、解析器或完整查看器。

浏览器运行时采用 Vue 3（MIT，Evan You 及 Vue 贡献者）。生成 HTML 内保留其许可。

三套自制示例由 [EasyEDA eprj3 Skill](https://github.com/easyeda/easyeda-eprj3-skill) 的脚本和模板生成，保留[模板的 MIT 声明](examples/LICENSE-eprj3.txt)。M1 回归使用的外部工程不在仓库与演示站内。
