// M0: a position proof, not a copper or footprint rendering.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Point = {
  ref: string;
  x: number;
  y: number;
  layer: number;
  footprint: { name: string };
};
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function preview(points: Point[], title: string) {
  if (
    !points.length ||
    points.some(
      (p) =>
        !p.ref ||
        ![1, 2].includes(p.layer) ||
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y),
    )
  )
    throw Error("缺少有效位号、面或坐标，无法生成预览");
  const x = points.map((p) => p.x),
    y = points.map((p) => p.y);
  const left = Math.min(...x),
    right = Math.max(...x),
    top = Math.max(...y),
    bottom = Math.min(...y);
  const scale = Math.min(
    720 / Math.max(1, right - left),
    480 / Math.max(1, top - bottom),
  );
  const active = points[0].layer;
  const sides = [1, 2].filter((side) => points.some((p) => p.layer === side));
  const name = (s: number) => (s === 1 ? "正面" : "背面");
  const controls = sides
    .map((s) => `<button data-face="${s}">${name(s)}</button>`)
    .join("");
  const boards = sides
    .map(
      (
        s,
      ) => `<svg data-side="${s}" viewBox="0 0 820 580" aria-label="${name(s)}">
    ${points
      .map((p, i) => {
        if (p.layer !== s) return "";
        const cx =
            410 + (s === 1 ? 1 : -1) * (p.x - (left + right) / 2) * scale,
          cy = 290 + ((top + bottom) / 2 - p.y) * scale;
        return `<g data-id="${i}" tabindex="0" role="button" aria-label="定位 ${escape(p.ref)}" transform="translate(${cx} ${cy})"><circle r="9"/><text y="-15" text-anchor="middle">${escape(p.ref)}</text></g>`;
      })
      .join("")}
  </svg>`,
    )
    .join("");
  const rows = points
    .map(
      (p, i) =>
        `<button class="row" data-id="${i}" data-layer="${p.layer}"><b>${escape(p.ref)}</b><small>${name(p.layer)} · ${escape(p.footprint?.name ?? "未知封装")}</small></button>`,
    )
    .join("");
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:,"><title>PCBLink · ${escape(title)}</title><style>
*{box-sizing:border-box}body{margin:0;background:#f3f6f5;color:#183834;font:15px/1.5 system-ui,sans-serif}
main{max-width:1280px;margin:auto;padding:3vw}h1{font-size:22px;margin:0 0 20px}em{font-style:normal;color:#007459;margin-right:16px}
section{display:grid;grid-template-columns:minmax(220px,28%) 1fr;gap:18px}
aside,article{background:white;border:1px solid #d9e3de;border-radius:14px;padding:15px;min-width:0}
nav{height:62vh;overflow:auto}button,input{font:inherit;border:0;border-radius:7px;padding:10px 14px;color:inherit;background:#ecf1ee;cursor:pointer}
input{width:100%;margin-bottom:10px;cursor:text}.row{text-align:left;width:100%;background:white;overflow-wrap:anywhere}
small{display:block;opacity:.8}.selected,button[aria-pressed=true]{background:#076552;color:white}
header{display:flex;gap:6px;align-items:center;flex-wrap:wrap}output{margin-left:auto;font-weight:bold}
svg{margin-top:14px;width:100%;background:#113f38;border-radius:10px}svg[hidden]{display:none}
g{fill:#d1f1df;cursor:pointer;font-size:17px}circle{stroke:#70bfae;stroke-width:3}text{paint-order:stroke;stroke:#113f38;stroke-width:4}
g.selected{fill:#ffd071;font-weight:700}g.selected circle{stroke:#ffc452;stroke-width:9;fill:#17332c}
footer{margin-top:14px;color:#57746c;font-size:13px}
@media(max-width:700px){section{display:flex;flex-direction:column-reverse}nav{height:32vh}h1{font-size:18px}}
@media print{aside,input{display:none}section{display:block}svg{print-color-adjust:exact}g{fill:#333}text{stroke:white}g.selected{fill:#b34500}}
</style><main><h1><em>PCBLink</em>${escape(title)}</h1><section>
<aside><input aria-label="查找位号或封装" placeholder="查找位号或封装"><nav>${rows}</nav></aside>
<article><header>${controls}<output></output></header>${boards}</article></section>
<footer>位置验证 · ${points.length} 个元件 · 背面按水平镜像观察。仅显示中心点，未还原板框、封装和焊盘，不能作为装配依据。</footer></main>
<script>
const all=s=>Array.from(document.querySelectorAll(s)),rows=all('.row'),input=document.querySelector('input');
function face(side){
 all('svg').forEach(el=>el.toggleAttribute('hidden',el.dataset.side!==side));
 all('[data-face]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.face===side)));
 all('.selected').forEach(el=>el.classList.remove('selected'));
 document.querySelector('output').textContent=side==='1'?'正面':'背面 · 镜像';
}
all('[data-face]').forEach(el=>el.onclick=()=>face(el.dataset.face));
input.oninput=()=>rows.forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(input.value.trim().toLowerCase()));
all('[data-id]').forEach(el=>{
 el.onclick=()=>{
   const row=rows[Number(el.dataset.id)];
   face(row.dataset.layer);
   if(row.hidden){input.value='';input.oninput()}
   all('[data-id]').filter(n=>n.dataset.id===el.dataset.id).forEach(n=>n.classList.add('selected'));
   document.querySelector('output').textContent=row.querySelector('b').textContent;
   row.scrollIntoView({block:'nearest'});
 };
 if(el.tagName==='g')el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.onclick()}};
});
face('${active}');
</script></html>`;
}

export function renderProbe(dir: string, board: string) {
  const { components } = JSON.parse(
    readFileSync(join(dir, "geometry.json"), "utf8"),
  );
  writeFileSync(join(dir, "preview.html"), preview(components, board));
}
