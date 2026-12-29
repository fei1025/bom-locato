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

import { match, parseRows, type Scene } from "./materials.js";
export { match };
export function parseBOM(buffer: Buffer) {
  const utf16 = buffer[0] === 255 && buffer[1] === 254;
  const raw = buffer
    .toString(utf16 ? "utf16le" : "utf8")
    .replace(/^\ufeff/, "");
  return parseRows(raw, parse);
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
  const design = createHash("sha256")
    .update(
      JSON.stringify([
        snapshot.projectId || scene.name,
        snapshot.boardId || board,
      ]),
    )
    .digest("hex");
  const versionHash = createHash("sha256")
    .update(JSON.stringify(data))
    .digest("hex");
  const revision = versionHash.slice(0, 8);
  const payload = JSON.stringify({
    ...data,
    revision,
    design,
    versionHash,
  }).replaceAll("<", "\\u003c");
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
