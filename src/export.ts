import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname, extname, join } from "node:path";
import { convert, generate } from "./assembly.js";
import { sheet } from "./sheet.js";

export async function exportBoard(input: string, opts: any) {
  const out = resolve(opts.out);
  const format = opts.format ?? extname(out).slice(1).toLowerCase();
  const side = opts.side ?? "both",
    paper = opts.paper ?? "A4",
    scale = opts.scale ?? "fit";
  if (
    !["html", "svg", "pdf"].includes(format) ||
    extname(out).toLowerCase() !== "." + format
  )
    throw Error("输出扩展名应与格式一致（html、svg、pdf）");
  if (!["top", "bottom", "both"].includes(side))
    throw Error("板面请选择 top、bottom 或 both");
  const faces = side === "both" ? [1, 2] : side === "top" ? [1] : [2];
  const paths =
    format === "svg" && faces.length === 2
      ? ["top", "bottom"].map((f) => out.slice(0, -4) + "-" + f + ".svg")
      : [out];
  if (!opts.force && paths.some((file) => existsSync(file)))
    throw Error("目标文件已存在，确认覆盖请加 --force");
  const htmlPath = /\.html?$/i.test(input)
    ? input
    : existsSync(join(input, "geometry.json"))
      ? await generate(
          input,
          opts.board ||
            JSON.parse(readFileSync(join(input, "geometry.json"), "utf8"))
              .boardName,
        )
      : await convert(input, opts.board);
  const html = readFileSync(htmlPath, "utf8");
  const payload = html.match(
    /<script type="application\/json" id="payload">([^<]*)<\/script>/,
  )?.[1];
  if (!payload) throw Error("仅支持由 PCBLink 生成的装配 HTML");
  const data = JSON.parse(payload);
  const refs = opts.refs?.split(/[,，\s]+/).filter(Boolean) ?? [];
  for (const ref of refs)
    if (!data.parts.some((p: any) => p.ref === ref))
      throw Error("位号不存在：" + ref);
  if (
    refs.length &&
    !data.parts.some((p: any) => faces.includes(p.face) && refs.includes(p.ref))
  )
    throw Error("选中的位号不在该板面");
  if (format === "html" && (opts.refs || opts.side || opts.scale || opts.paper))
    throw Error("HTML 保存所有位号和板面，选区与比例仅适用于 SVG/PDF");
  const outputs: (Buffer | string)[] = [];
  if (format === "html") outputs.push(html);
  else {
    const pages = faces.map((face) =>
      sheet(data, { face, scale, paper, refs }),
    );
    if (format === "svg") outputs.push(...pages.map((p) => p.svg));
    else {
      const { chromium } = await import("playwright");
      const channels = process.env.PCBLINK_BROWSER
        ? [process.env.PCBLINK_BROWSER]
        : ["chrome", "msedge", undefined];
      let browser;
      for (const channel of channels) {
        try {
          browser = await chromium.launch({ channel, headless: true });
          break;
        } catch {}
      }
      if (!browser)
        throw Error("PDF 导出需要本机 Chrome、Edge 或 Playwright Chromium");
      try {
        const page = await browser.newPage({
          offline: true,
          javaScriptEnabled: false,
        });
        const { width, height } = pages[0];
        await page.setContent(
          `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>@page{size:${width}mm ${height}mm;margin:0}body{margin:0}svg{display:block;break-after:page}svg:last-child{break-after:auto}</style>` +
            pages.map((p) => p.svg).join(""),
        );
        outputs.push(
          await page.pdf({ preferCSSPageSize: true, printBackground: true }),
        );
      } finally {
        await browser.close();
      }
    }
  }
  mkdirSync(dirname(out), { recursive: true });
  paths.forEach((p, i) => {
    writeFileSync(p, outputs[i], { flag: opts.force ? "w" : "wx" });
    console.log("已导出", p);
  });
}
