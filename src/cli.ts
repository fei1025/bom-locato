#!/usr/bin/env node
import { assistant } from "./assistant.js";
import { connect } from "./connect.js";
import { exportBoard } from "./export.js";
import { Command } from "commander";
import { readFileSync } from "node:fs";
import { convert, generate, inputIndex } from "./assembly.js";
import { basename } from "node:path";
import { spawn } from "node:child_process";
import Fastify from "fastify";
import QRCode from "qrcode";
import { addresses, startShare } from "./share.js";
import { renderProbe } from "./preview.js";
import { doctor, probe } from "./eda.js";

const cli = new Command()
  .name("pcblink")
  .version("0.3.0")
  .description("PCBLink · 交互式 BOM 共享");
cli
  .command("assistant <project>")
  .description("在 EDA 内提供生成并扫码焊接按钮，点击后启动局域网共享")
  .option("--session <id>", "指定可见的 EDA 工程窗口")
  .option("--stay", "等待已选工程打开，窗口断开后停止共享并等待重新连接")
  .option("--ip <address>", "指定 doctor 列出的局域网地址")
  .option("--port <number>", "固定共享端口，默认自动分配")
  .option("--once", "发布一次，在面板停止共享后退出助手")
  .option("--no-open", "在终端打印面板地址，不自动打开浏览器")
  .action(assistant);
cli
  .command("connect <project>")
  .description("连接已打开的 EDA 工程，生成当前板的本机装配页（T08）")
  .option("--session <id>", "指定现有 EDA 可见会话")
  .option("--auto", "当前窗口缺少匹配的扩展时，通过 EDA 对话框执行一次")
  .option("--dialog", "通过 EDA 对话框执行一次，无需扩展")
  .option("--once", "处理一个菜单请求后退出")
  .option("--no-open", "只生成，不打开浏览器")
  .action(async (input, opts) => {
    await connect(input, opts);
  });
cli
  .command("export <input>")
  .description("从工程、快照或装配页面导出 HTML、SVG 或 PDF")
  .requiredOption("--out <file>", "输出文件路径")
  .option("--board <name>", "板名或 UUID")
  .option("--format <format>", "html、svg、pdf，默认按扩展名")
  .option("--side <side>", "top、bottom 或 both")
  .option("--refs <refs>", "高亮位号，逗号分隔")
  .option("--paper <size>", "A4 或 A3")
  .option("--scale <mode>", "fit 或 actual")
  .option("--force", "覆盖同名输出文件")
  .action(exportBoard);
cli
  .command("doctor")
  .description("检测本机网卡及 EDA 客户端")
  .action(() => {
    console.table(addresses());
    console.log(doctor());
  });
cli
  .command("probe <index>")
  .option("--board <name>")
  .description("在工程副本中提取原始 BOM 和几何数据")
  .action((index, opts) => {
    const report = probe(index, opts.board);
    console.log(report);
    renderProbe(report.dir, report.board);
    console.log("已生成 preview.html 位置验证图");
  });

cli
  .command("boards <project>")
  .description("列出工程中的 PCB 名称和 UUID")
  .action((input) => {
    const bytes = readFileSync(inputIndex(input));
    let raw;
    try {
      raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      raw = new TextDecoder("gbk").decode(bytes);
    }
    const idx = JSON.parse(raw);
    console.log(
      JSON.stringify(
        Object.values(idx.profile?.pcbs ?? {}).map((b: any) => ({
          name: b.title,
          uuid: b.uuid,
        })),
      ),
    );
  });
cli
  .command("render <dir>")
  .requiredOption("--board <name>", "验证目录内的板名或 UUID")
  .description("从已有 probe 输出生成独立装配网页")
  .action(async (dir, opts) => {
    await generate(dir, opts.board);
  });
cli
  .command("open <project>")
  .option("--board <name>", "板名或 UUID")
  .option("--no-open", "只生成，不打开浏览器")
  .description("读取工程并打开交互式装配网页")
  .action(async (input, opts) => {
    const path = await convert(input, opts.board);
    if (opts.open)
      spawn(
        process.platform === "win32"
          ? "explorer.exe"
          : process.platform === "darwin"
            ? "open"
            : "xdg-open",
        [path],
        { windowsHide: true },
      ).on("error", () => console.warn("请手动打开生成的 HTML"));
  });
cli
  .command("serve <html-or-project>")
  .option("--board <name>", "工程板名或 UUID")
  .description("为可信 BOM 页面创建临时只读快照")
  .option("--lan", "通过局域网共享")
  .option("--ip <address>", "选择 doctor 列出的网卡")
  .option("--port <number>", "指定端口，默认自动分配")
  .option("--asset <files...>", "额外公开的资源，路径相对于页面")
  .option("--open", "在本机浏览器打开分享卡片")
  .action(async (input, opts) => {
    if (opts.port !== undefined) {
      opts.port = Number(opts.port);
      if (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535)
        throw Error("端口应为 1～65535");
    }
    if (!/\.html?$/i.test(input)) input = await convert(input, opts.board);
    const share = await startShare(input, opts);
    const info = Fastify({ forceCloseConnections: true });
    try {
      console.log("共享快照文件数", share.count);
      for (const w of share.warnings) console.warn(w);
      console.log(opts.lan ? "局域网链接" : "本机链接", share.url);
      if (opts.lan)
        console.log(
          await QRCode.toString(share.url, { type: "terminal", small: true }),
        );
      const qr = await QRCode.toString(share.url, {
        type: "svg",
        margin: 3,
        color: { dark: "#10342F" },
      });
      const safe = (s: string) =>
        s
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;");
      const page = `<!doctype html><html lang="zh-CN"><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>PCBLink · 共享面板</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#edf3f0;color:#10342f;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif;display:grid;min-height:100vh;place-items:center}
main{width:min(92%,760px);padding:32px clamp(18px,5vw,44px);border:1px solid #dce6df;background:white;border-radius:20px;box-shadow:0 18px 70px #15383110}
header,section{display:flex;align-items:center;justify-content:space-between;gap:26px}header{border-bottom:1px solid #dee7e3;padding-bottom:20px;font-size:20px;font-weight:800}
span{font-size:13px;color:#007052;background:#def7ed;padding:5px 12px;border-radius:30px}
section{padding:28px 0}article{min-width:0}h1{font-size:26px;line-height:1.3;margin:10px 0}p,footer{color:#56716b;overflow-wrap:anywhere}svg{flex:none;width:208px;border:1px solid #dee7e3;border-radius:12px}
a,button{font:inherit;font-weight:600;display:inline-block;text-decoration:none;border:0;cursor:pointer;color:white;background:#076650;padding:10px 17px;border-radius:9px}button{background:#e9f1ee;color:#124d42;margin-left:10px}
code{overflow-wrap:anywhere;display:block;padding:13px;background:#f4f8f6;border-radius:8px;user-select:all}
footer{font-size:13px;margin-top:16px}aside{color:#88540b;overflow-wrap:anywhere}
@media(max-width:620px){section{flex-direction:column;align-items:start}svg{align-self:center}}
</style><main><header>PCBLink<span id="status">● ${opts.lan ? "局域网共享中" : "仅本机预览"}</span></header>
<section><article><h1>${opts.lan ? "扫码打开交互式 BOM" : "打开交互式 BOM"}</h1><p>${safe(basename(input))}</p>
<a href="${share.url}" target="_blank" rel="noreferrer">打开页面 ↗</a><button onclick="navigator.clipboard.writeText(document.querySelector('code').textContent).then(()=>this.textContent='已复制',()=>this.textContent='请手动复制')">复制链接</button></article>${opts.lan ? qr : ""}</section>
<code>${share.url}</code><aside>${share.warnings.map(safe).join("<br>")}</aside>
<footer>${opts.lan ? "请连接同一局域网。获得链接的人可查看和保存此页面。" : "仅此电脑可以访问。"}<br>保持命令窗口运行，按 Ctrl+C 停止服务。页面中的勾选状态不会跨设备同步。</footer></main>
<script>setInterval(()=>fetch('/status',{cache:'no-store'}).catch(()=>document.querySelector('#status').textContent='服务已断开'),3000)</script></html>`;
      info.get("/", (_, res) =>
        res
          .header("Cache-Control", "no-store")
          .header("X-Frame-Options", "DENY")
          .type("text/html; charset=utf-8")
          .send(page),
      );
      info.get("/status", async () => ({ active: true }));
      const url = await info.listen({ host: "127.0.0.1", port: 0 });
      console.log("本机分享面板", url, "\n保持窗口运行，按 Ctrl+C 停止。");
      if (opts.open)
        spawn(
          process.platform === "win32"
            ? "explorer.exe"
            : process.platform === "darwin"
              ? "open"
              : "xdg-open",
          [url],
          { windowsHide: true },
        ).on("error", () => console.warn("请手动打开面板地址"));
      const stop = async () => {
        await Promise.all([info.close(), share.close()]);
        console.log("共享已停止");
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    } catch (err) {
      await Promise.all([info.close(), share.close()]);
      throw err;
    }
  });

cli.parseAsync().catch((e) => {
  console.error(
    e.code === "EADDRINUSE"
      ? "端口被占用，请移除 --port 自动分配或更换端口"
      : e.message,
  );
  process.exitCode = e.code === "EADDRINUSE" ? 5 : 1;
});
