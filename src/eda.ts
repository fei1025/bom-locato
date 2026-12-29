import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

function run(exe: string, args: string[]) {
  try {
    return execFileSync(exe, args, {
      encoding: "utf8",
      stdio: "pipe",
      windowsHide: true,
      timeout: 95000,
      maxBuffer: 32 * 1024 * 1024,
    }).trim();
  } catch (e: any) {
    let detail;
    try {
      detail = JSON.parse(e.stdout)?.error?.message;
    } catch {}
    throw Error(detail || e.stdout || e.code || "EDA 客户端调用失败");
  }
}

export function detect() {
  for (const exe of process.env.PCBLINK_EDA
    ? [process.env.PCBLINK_EDA]
    : ["lceda-pro", "easyeda-pro"]) {
    try {
      const version = run(exe, ["--help"]).split(/\r?\n/)[0];
      if (/EDA Pro/i.test(version)) return { exe, version };
    } catch {}
  }
  throw Error("未找到 EDA 客户端，请检查 PATH 或 PCBLINK_EDA");
}

export function rpc(exe: string, ...args: string[]) {
  const r = JSON.parse(run(exe, args));
  if (!r.ok) throw Error(JSON.stringify(r.error));
  return r.value;
}

export function doctor() {
  const { exe, version } = detect();
  return { version, ...rpc(exe, "doctor"), ...rpc(exe, "mode", "query") };
}

export function chooseBoard(
  boards: { name: string; uuid: string }[],
  board?: string,
) {
  if (!boards.length) throw Error("未读到 PCB，检查工程文件和客户端");
  const selected = board
    ? (boards.find((b: any) => b.uuid === board) ??
      (boards.filter((b: any) => b.name === board).length === 1
        ? boards.find((b: any) => b.name === board)
        : null))
    : boards.length === 1
      ? boards[0]
      : null;
  if (!selected?.uuid)
    throw Error(
      "请用 --board 指定 PCB：" + JSON.stringify(boards).slice(0, 700),
    );
  return selected;
}

// Keep local folder imports independent of the foreground editor's online mode.
export function openLocalCopy(exe: string, index: string): string {
  const options = run(exe, ["open", "--help"]);
  const args = ["open", "--path", index, "--headless", "true"];
  if (/^\s*--mode\b/m.test(options)) {
    args.push("--mode", "offline");
  } else if (rpc(exe, "mode", "query").mode === "ONLINE") {
    throw Error("当前客户端不支持独立离线会话，请升级客户端后再打开本地工程。");
  }
  const session = rpc(exe, ...args).sessionId;
  if (!session) throw Error("EDA 未返回会话");
  return session;
}

// Read canvas data from a disposable copy. Do not mutate the source project.
export function probe(index: string, board?: string) {
  if (!index.endsWith(".eprj3")) throw Error("请选择工程目录内的 .eprj3 索引");
  const { exe } = detect();
  const dir = mkdtempSync(resolve("pcblink-probe-"));
  const copy = join(dir, "project");
  mkdirSync(copy);
  cpSync(index, join(copy, basename(index)));
  for (const folder of [
    "pcb",
    "sch",
    "panel",
    "lib",
    "symbol",
    "footprint",
    "device",
    "block",
  ]) {
    const src = join(dirname(resolve(index)), folder);
    if (existsSync(src))
      cpSync(src, join(copy, folder), {
        recursive: true,
        filter: (p) => !lstatSync(p).isSymbolicLink(),
      });
  }
  const session = openLocalCopy(exe, join(copy, basename(index)));
  try {
    const invoke = (code: string) =>
      rpc(exe, "invoke", "--session", String(session), "--code", code);
    const boards = invoke(`
      for(let n=0;n<40;n++) {
        if(await eda.dmt_Project.waitForReady()){
          const boards=await eda.dmt_Pcb.getAllPcbsInfo();
          if(boards?.length) return boards;
        }
        await new Promise(r=>setTimeout(r,500));
      }
      throw Error("未读到 PCB，检查工程文件和客户端");
    `);
    const selected = chooseBoard(boards, board);
    const data = invoke(`
      const id=${JSON.stringify(selected.uuid)};
      await eda.dmt_EditorControl.openDocument(id);
      if(!await eda.dmt_EditorControl.waitForDocumentReady(id,30000)) throw Error("PCB 未就绪");
      const parts=await eda.pcb_PrimitiveComponent.getAll();
      const pads=await eda.pcb_PrimitivePad.getAll();
      const bom=await eda.pcb_ManufactureData.getBomFile("BOM","csv");
      if(!bom) throw Error("BOM 导出失败");
      return {
        components:parts.map(p=>({ref:p.getState_Designator(),x:p.getState_X(),y:p.getState_Y(),
          layer:p.getState_Layer(),rotation:p.getState_Rotation(),footprint:p.getState_Footprint(),
          pads:p.getState_Pads(),include:p.getState_AddIntoBom(),
          dnp:/^(yes|true|1|dnp)$/i.test(String(p.getState_OtherProperty?.()?.DNP??"").trim())})),
        pads:pads.map(p=>({id:p.getState_PrimitiveId(),number:p.getState_PadNumber(),x:p.getState_X(),
          y:p.getState_Y(),layer:p.getState_Layer(),pad:p.getState_Pad()})),
        bytes:Array.from(new Uint8Array(await bom.arrayBuffer()))
      };`);
    const { bytes, ...geometry } = data;
    if (!bytes?.length || !geometry.components?.length)
      throw Error("空 BOM 或空 PCB");
    // Temporary EDA sessions assign fresh project UUIDs to identical copies.
    // Keep the original index path private and stable across repeated imports.
    const projectId = createHash("sha256")
      .update(realpathSync.native(index))
      .digest("hex");
    writeFileSync(join(dir, "BOM.csv"), Buffer.from(bytes));
    writeFileSync(
      join(dir, "geometry.json"),
      JSON.stringify(
        {
          projectId,
          boardId: selected.uuid,
          boardName: selected.name,
          ...geometry,
        },
        null,
        2,
      ),
    );
    return {
      dir,
      board: selected.name,
      boardId: selected.uuid,
      components: data.components.length,
      pads: data.pads.length,
      bomBytes: bytes.length,
    };
  } finally {
    rpc(
      exe,
      "session",
      "close",
      "--session",
      String(session),
      "--destroy",
      "true",
    );
  }
}
