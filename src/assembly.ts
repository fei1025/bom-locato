import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { probe } from "./eda.js";

interface Item {
  ref: string;
  face: number;
  x: number;
  y: number;
  poly: number[][];
  angle: number;
}
interface Scene {
  name: string;
  title: string;
  parts: Item[];
  warnings: string[];
  pads: unknown[];
}
interface Component {
  ref: string;
  layer: number;
  include: boolean;
  dnp?: boolean;
  footprint?: { name: string };
  x: number;
  y: number;
}
interface Row {
  refs: string[];
  quantity: number;
  value: string;
  model: string;
  pkg: string;
  code: string;
  maker: string;
  excluded?: boolean;
  missing?: boolean;
}

export function parseBOM(buffer: Buffer): Row[] {
  const utf16 = buffer[0] === 255 && buffer[1] === 254;
  const raw = buffer
    .toString(utf16 ? "utf16le" : "utf8")
    .replace(/^\ufeff/, "");
  const [header, ...lines]: string[][] = parse(raw, {
    delimiter: raw.split(/\r?\n/)[0].includes("\t") ? "\t" : ",",
    skip_empty_lines: true,
    trim: true,
  });
  if (!header) throw Error("BOM 为空");
  const column = (...keys: string[]) =>
    header.findIndex((h) => keys.includes(h.toLowerCase()));
  const ref = column("designator", "designators", "位号", "元件位号");
  if (ref < 0) throw Error("BOM 缺少位号列，请核对导出模板");
  return lines.map((line) => {
    const val = (...keys: string[]) => line[column(...keys)]?.trim() ?? "";
    const refs = line[ref].split(/[,，、;；\s]+/).filter(Boolean);
    const quantity = Number(val("quantity", "qty", "数量") || refs.length);
    if (!refs.length || !Number.isInteger(quantity) || quantity < 1)
      throw Error("BOM 物料行缺少有效的位号或数量");
    return {
      refs,
      quantity,
      value: val("value", "值", "参数") || val("comment", "名称", "备注"),
      model: val("manufacturer part", "型号", "器件型号", "制造商编号", "mpn"),
      pkg: val("footprint", "封装"),
      code: val("supplier part", "供应商编号", "立创编号", "商城编号"),
      maker: val("manufacturer", "制造商"),
    };
  });
}
export function match(scene: Scene, components: Component[], rows: Row[]) {
  const byRef = new Map<string, Component>();
  for (const c of components) {
    if (!c.ref || byRef.has(c.ref))
      throw Error("工程位号为空或重复，无法唯一匹配：" + c.ref);
    byRef.set(c.ref, c);
  }
  const index = new Map<string, number>();
  const groups = rows.map((row) => ({ ...row }));
  for (const [i, row] of groups.entries()) {
    if (row.quantity !== row.refs.length)
      scene.warnings.push(row.refs[0] + " 所在物料组数量和位号数不符");
    for (const ref of row.refs) {
      if (index.has(ref)) throw Error("BOM 重复位号：" + ref);
      index.set(ref, i);
    }
  }
  const seen = new Set<string>();
  const parts = scene.parts.map((p) => {
    const c = byRef.get(p.ref);
    if (!c || seen.has(p.ref) || c.layer !== p.face || ![1, 2].includes(p.face))
      throw Error("工程副本与 CLI 的位号或板面不一致：" + p.ref);
    seen.add(p.ref);
    let group = index.get(p.ref);
    if (group === undefined) {
      group = groups.length;
      groups.push({
        quantity: 1,
        refs: [p.ref],
        pkg: c.footprint?.name || "",
        model: "",
        code: "",
        maker: "",
        value: c.dnp
          ? "DNP · 不贴装"
          : c.include === false
            ? "未计入 BOM"
            : "缺少物料记录",
        excluded: true,
        missing: c.include !== false,
      });
      if (c.include !== false) scene.warnings.push("BOM 未匹配：" + p.ref);
    }
    return { ...p, group, ...(c.dnp ? { dnp: true } : {}) };
  });
  for (const ref of new Set([...index.keys(), ...byRef.keys()]))
    if (!seen.has(ref)) scene.warnings.push("无图形位置：" + ref);
  return { ...scene, parts, groups };
}

export async function generate(
  dir: string,
  board: string,
  projectDir = join(dir, "project"),
  outputDir = dir,
) {
  const moduleUrl = new URL("./engine.js", import.meta.url);
  const { project } = await import(moduleUrl.href);
  const snapshot = JSON.parse(readFileSync(join(dir, "geometry.json"), "utf8"));
  if (
    snapshot.boardId &&
    board !== snapshot.boardId &&
    board !== snapshot.boardName
  )
    throw Error("快照不属于目标 PCB，请重新运行 open：" + board);
  const scene: Scene = project(projectDir, snapshot.boardId ?? board);
  const data = match(
    scene,
    snapshot.components,
    parseBOM(readFileSync(join(dir, "BOM.csv"))),
  );
  const revision = createHash("sha256")
    .update(JSON.stringify(data))
    .digest("hex")
    .slice(0, 8);
  const payload = JSON.stringify({ ...data, revision }).replaceAll(
    "<",
    "\\u003c",
  );
  const asset = (name: string) =>
    readFileSync(new URL(name, import.meta.url), "utf8");
  const app = asset("app.js").replace(/<\/script/gi, "<\\/script");
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:,"><title>PCBLink · 交互式 BOM</title>
<style>${asset("../web/theme.css")}</style></head><body><div id="app"></div>
<script type="application/json" id="payload">${payload}</script>
<script>/*${asset("../node_modules/vue/LICENSE")}*/\n${app}</script></body></html>`;
  const path = resolve(outputDir, "assembly.html");
  writeFileSync(path, html);
  console.log(
    "装配页面",
    path,
    "\n物料组",
    data.groups.filter((g) => !g.excluded).length,
    "元件",
    data.parts.length,
    "焊盘",
    scene.pads.length,
  );
  for (const msg of data.warnings) console.warn(msg);
  return path;
}

export function inputIndex(input: string) {
  if (!existsSync(input)) throw Error("找不到工程：" + input);
  if (!statSync(input).isDirectory()) return input;
  const paths = readdirSync(input).filter((p) => p.endsWith(".eprj3"));
  if (paths.length !== 1)
    throw Error("目录中需要有唯一的 .eprj3 索引，或直接指定索引路径");
  return join(input, paths[0]);
}
export async function convert(input: string, board?: string) {
  const report = probe(inputIndex(input), board);
  return generate(report.dir, report.boardId);
}
