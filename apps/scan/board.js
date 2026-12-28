import { unzipSync } from "fflate";
import { parse } from "csv-parse/browser/esm/sync";
import { match, parseRows } from "../../src/materials.ts";
import { project } from "../../engine/render.ts";
import { current, same } from "./current.js";

export function renderDocument(board, bytes, bom, parts) {
  let total = 0;
  const entries = Object.values(
    unzipSync(bytes, {
      filter: (file) => {
        if (!/\.epru$/i.test(file.name)) return false;
        total += file.originalSize;
        if (total > 128 * 1024 * 1024)
          throw Error("当前文档展开后超过 128 MiB");
        return true;
      },
    }),
  );
  if (entries.length !== 1) throw Error("无法唯一识别当前 PCB 文档");
  // EDA's document export includes the footprints in the same record stream.
  // Only this document is indexed. Archive filenames never become disk paths.
  const index = {
    name: board.name,
    profile: { pcbs: { selected: { uuid: board.id, title: board.title } } },
  };
  const scene = project(
    new Map([
      ["current.eprj3", new TextEncoder().encode(JSON.stringify(index))],
      ["current.epcb2", entries[0]],
    ]),
    board.id,
  );
  const csv = new TextDecoder(
    bom[0] === 255 && bom[1] === 254 ? "utf-16le" : "utf-8",
  ).decode(bom);
  const data = match(scene, parts, parseRows(csv, parse));
  if (data.parts.length !== parts.length || !data.pads.length)
    throw Error("元件或焊盘数据不完整，已取消发布");
  return data;
}

async function readParts(api) {
  const all = await api.pcb_PrimitiveComponent.getAll();
  return all
    .map((p) => ({
      ref: p.getState_Designator(),
      x: p.getState_X(),
      y: p.getState_Y(),
      rotation: p.getState_Rotation(),
      layer: p.getState_Layer(),
      include: p.getState_AddIntoBom(),
      footprint: p.getState_Footprint(),
      dnp: /^(yes|true|1|dnp)$/i.test(
        String(p.getState_OtherProperty?.()?.DNP ?? "").trim(),
      ),
    }))
    .sort((a, b) => a.ref.localeCompare(b.ref));
}
export async function capture(api, board) {
  if (!same(board, await current(api)))
    throw Error("当前 PCB 已切换，请重新点击生成");
  const parts = await readParts(api);
  const file = await api.sys_FileManager.getDocumentFile(
    "PCBLink",
    undefined,
    "epro2",
  );
  const bom = await api.pcb_ManufactureData.getBomFile("BOM", "csv");
  if (!file || !bom || !parts.length)
    throw Error("请检查文件导出权限、当前 PCB 和物料表");
  const data = renderDocument(
    board,
    new Uint8Array(await file.arrayBuffer()),
    new Uint8Array(await bom.arrayBuffer()),
    parts,
  );
  if (
    JSON.stringify(parts) !== JSON.stringify(await readParts(api)) ||
    !same(board, await current(api))
  )
    throw Error("生成期间切换板面或修改了元件，请保存后重试");
  return data;
}
