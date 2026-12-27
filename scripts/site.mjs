import { generate } from "../dist/assembly.js";
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";

// Never publish a working tree. Only the following three checked-in examples
// and the landing page are allowed in the static directory.
const cases = ["power-board", "mixed-board", "double-sided"];
const dest = resolve("site");
const allowed = ["index.html", ...cases.map((n) => n + ".html")];
mkdirSync(dest, { recursive: true });
for (const e of readdirSync(dest, { withFileTypes: true }))
  assert.ok(
    allowed.includes(e.name) && e.isFile(),
    "站点目录包含非示例文件，请使用干净的工作目录",
  );
const cards = [];
for (const [idx, n] of cases.entries()) {
  const dir = resolve("examples", n);
  const expected = JSON.parse(readFileSync(join(dir, "expected.json")));
  const stage = resolve("test-results/site", n);
  mkdirSync(stage, { recursive: true });
  const path = await generate(join(dir, "reference"), "PCB1", dir, stage);
  const html = readFileSync(path, "utf8");
  const raw = html.match(/id="payload">([^<]+)<\/script>/)[1];
  assert.ok(
    !/libraryUuid|owner_uuid|\.esch2|\.epcb2|\.eprj3|[a-z]:\\\\|@\w+\./i.test(
      raw,
    ),
    "页面包含源文件或身份字段",
  );
  const data = JSON.parse(raw);
  assert.equal(data.name, n);
  assert.equal(data.parts.length, expected.parts);
  assert.equal(data.pads.length, expected.pads);
  assert.equal(data.groups.filter((g) => !g.excluded).length, expected.groups);
  assert.deepEqual(data.warnings, []);
  writeFileSync(join(dest, n + ".html"), html);
  const [x, y, r, b] = data.bounds,
    s = data.sides[0];
  const svg = `<svg aria-hidden="true" viewBox="${x - 15} ${y - 15} ${r - x + 30} ${b - y + 30}"><path d="${data.shape}" fill="#145749"/>${s.fill + s.tracks + s.vias + s.body + s.pads + data.holes + s.silk + data.outline}</svg>`;
  cards.push(
    `<a href="./${n}.html"><div class="thumb">${svg}</div><section><small>0${idx + 1}　/　${n.toUpperCase()}</small><h2>${expected.name} <span>↗</span></h2><p>${expected.groups} 组物料　·　${expected.parts} 个元件　·　${expected.pads} 个焊盘</p></section></a>`,
  );
}
writeFileSync(
  join(dest, "index.html"),
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>PCBLink · 交互式装配示例</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f4f7f7;color:#142f31;font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif}main{max-width:1180px;margin:auto;padding:6vh 4%}strong{font-size:25px;letter-spacing:-1px;color:#075947}header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #ceddd9;padding-bottom:20px}header span{border-radius:20px;padding:4px 14px;background:#dbf4e9;color:#14664e;font-size:13px}h1{font-size:clamp(26px,4vw,38px);margin:6vh 0 0}p,footer{color:#596e76}nav{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin:35px 0}a{color:inherit;text-decoration:none;background:white;border-radius:14px;overflow:hidden;border:1px solid #dae3e0;transition:.15s}a:hover{transform:translateY(-3px);box-shadow:0 8px 25px #123d3114}section{padding:22px}.thumb{display:grid;place-items:center;background:radial-gradient(#ffffff16 1px,transparent 1px) 0 0/16px 16px,#11232d;padding:24px}svg{width:100%;height:175px}small,h2 span{color:#08745e}h2 span{float:right}h2{font-size:20px;margin:6px 0}section p{font-size:13px;margin:0}footer{font-size:13px}@media(max-width:850px){nav{grid-template-columns:1fr}.thumb{padding:12px}svg{height:145px}section{padding:15px 20px}}</style>
<main><header><strong>PCBLink</strong><span>只读演示</span></header><h1>交互式装配示例</h1><p>选择一块板，点击物料或封装双向定位。可保存离线网页，也可导出带高亮的装配图。</p><nav>${cards.join("")}</nav><footer>自制测试工程仅用于演示定位与导出，不能用于生产。操作仅在当前浏览器生效。</footer></main></html>`,
);
assert.deepEqual(readdirSync(dest).sort(), allowed.sort());
console.log("只读站点已生成", dest);
