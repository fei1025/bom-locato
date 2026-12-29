import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { zipSync } from "fflate";
import { createHash } from "node:crypto";

if (process.platform !== "win32")
  throw Error("请在带 .NET Framework 4.8 的 Windows 上打包扫码助手");
const out = "output/M3/scan";
mkdirSync(out, { recursive: true });
const read = (p) => readFileSync(p, "utf8");
const exe = resolve(out, "PCBLinkHelper.exe");
const viewer = resolve(out, "viewer.html");
const inline = (js) => js.replace(/<\/script/gi, "<\\/script");
writeFileSync(
  viewer,
  `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:,"><title>PCBLink · 交互式 BOM</title><style>${read("web/theme.css")}</style></head>
<body><div id="app"></div><script type="application/json" id="payload">@@BOARD_JSON@@</script>
<script>/*${read("node_modules/vue/LICENSE")}*/\n${inline(read("dist/app.js"))}</script></body></html>`,
);
execFileSync(
  join(process.env.WINDIR, "Microsoft.NET/Framework64/v4.0.30319/csc.exe"),
  [
    "/nologo",
    "/target:winexe",
    "/codepage:65001",
    "/optimize+",
    "/out:" + exe,
    "/resource:" + viewer + ",viewer.html",
    "/r:System.Web.Extensions.dll",
    "/r:System.Security.dll",
    resolve("apps/helper/Server.cs"),
    resolve("apps/helper/Program.cs"),
    resolve("apps/helper/Enrollment.cs"),
  ],
  { stdio: "inherit", windowsHide: true },
);
const base = read("web/Share.html").replaceAll("\r\n", "\n");
const view = base.split("<script>")[1].split("async function update(")[0];
if (!view.includes("function render(") || view.includes("fetch("))
  throw Error("请检查分享面板模板");
const markup = base
  .split("<script>")[0]
  .replace(
    "<section>",
    () => read("apps/scan/setup.html") + '<div id="share" hidden><section>',
  )
  .replace(
    "<footer>",
    "</div><footer>共享期间请保持面板打开，失去连接 75 秒后自动停止。<br>",
  )
  .replace("保持电脑和助手运行。", "停止共享后助手自动退出。")
  .replace(
    "</style>",
    `body{padding:8px 0}main{width:97vw}#setup{padding:14px 0} #setup p{font-size:14px;margin:8px 0 12px}
    #setup h1{font-size:23px;margin:6px 0}.pairStep{border-top:1px solid #dae5e3;padding:14px 0 4px}
    #setup .pairStep{color:#526e66}#setup #remove{color:#933f2c;background:white;border:1px solid #e4ccc4}
    #setup #manage{display:flex;gap:12px;align-items:center;margin-top:14px}
    #waking{padding:40px 0;text-align:center;color:#075846} </style>`,
  );
const common = {
  platform: "browser",
  bundle: true,
  minify: true,
  write: false,
};
const alias = { "leafer-ui": "./engine/shapes.ts" };
const iframe = await build({
  ...common,
  entryPoints: ["apps/scan/panel.js"],
  alias,
  plugins: [
    {
      name: "embedded",
      setup(b) {
        b.onResolve({ filter: /^(helper:exe|panel:view)$/ }, ({ path }) => ({
          path,
          namespace: "embed",
        }));
        b.onLoad({ filter: /.*/, namespace: "embed" }, ({ path }) =>
          path === "helper:exe"
            ? { contents: readFileSync(exe), loader: "binary" }
            : { contents: view + "\nexport {render,$,set}", loader: "js" },
        );
      },
    },
  ],
});
const html =
  markup + "<script>" + inline(iframe.outputFiles[0].text) + "</script></html>";
const entry = await build({
  ...common,
  entryPoints: ["apps/scan/index.js"],
  format: "iife",
  globalName: "edaEsbuildExportName",
});
await build({
  ...common,
  entryPoints: ["apps/scan/board.js"],
  format: "esm",
  alias,
  write: true,
  outfile: join(out, "board.mjs"),
});
const file = join(out, "PCBLink-Scan.eext");
const files = {
  "extension.json": readFileSync("apps/scan/extension.json"),
  "dist/index.js": entry.outputFiles[0].contents,
  "iframe/scan.html": Buffer.from(html),
  LICENSE: readFileSync("LICENSE"),
  "THIRD_PARTY_NOTICES.md": readFileSync("THIRD_PARTY_NOTICES.md"),
  "licenses/viewer.txt": readFileSync("vendor/easyeda/LICENSE"),
};
for (const name of ["csv-parse", "fflate", "dijkstrajs", "qrcode", "vue"])
  files["licenses/" + name + ".txt"] = readFileSync(
    "node_modules/" +
      name +
      (name === "dijkstrajs"
        ? "/LICENSE.md"
        : name === "qrcode"
          ? "/license"
          : "/LICENSE"),
  );
writeFileSync(file, zipSync(files));
const sums = [file, exe]
  .map(
    (p) =>
      createHash("sha256").update(readFileSync(p)).digest("hex") +
      "  " +
      p.split(/[\\/]/).pop(),
  )
  .join("\n");
writeFileSync(join(out, "SHA256SUMS.txt"), sums + "\n");
console.log(out, sums);
