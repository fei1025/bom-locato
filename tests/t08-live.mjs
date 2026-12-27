// Optional test: requires the desktop client, only opens a temporary copy of C.
// Executes the packaged functions within one CLI invocation. Does not install
// the extension or test the desktop's menu dispatcher.
import assert from "node:assert/strict";
import { cpSync, readFileSync, mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { detect, rpc } from "../dist/eda.js";
import {
  activeCode,
  waitForClick,
  acknowledge,
  measure,
  verifySaved,
  diskStamp,
} from "../dist/connect.js";

const files = unzipSync(readFileSync("output/M3/pcblink-local.eext"));
const entry = strFromU8(files["dist/index.js"]);
const cfg = JSON.parse(strFromU8(files["extension.json"]));
const fn = cfg.headerMenus.pcb[0].menuItems[0].registerFn;
assert.equal(fn, "generateLocal");
const { exe } = detect();
const dir = mkdtempSync(resolve("pcblink-probe-"));
const source = "examples/double-sided";
for (const name of ["pcb", "sch", "double-sided.eprj3"])
  cpSync(join(source, name), join(dir, name), { recursive: true });
const index = join(dir, "double-sided.eprj3");
const reference = JSON.parse(readFileSync(source + "/reference/geometry.json"));
const stamp = diskStamp(index);
const session = rpc(
  exe,
  "open",
  "--path",
  index,
  "--headless",
  "true",
).sessionId;
assert.ok(session);
const invoke = (code) =>
  rpc(
    exe,
    "invoke",
    "--session",
    session,
    "--args",
    JSON.stringify({ index, id: reference.boardId }),
    "--code",
    code,
  );
try {
  const test = invoke(`
  for(let i=0;i<36;i++){
    if(await eda.dmt_Project.waitForReady(undefined,2000) && (await eda.dmt_Pcb.getAllPcbsInfo())?.some(b=>b.uuid===__CLI__.args.id))break
    await new Promise(r=>setTimeout(r,400))
  }
  if(!await eda.dmt_Project.waitForReady(__CLI__.args.index,2500))throw Error('工程尚未就绪')
  const tab=await eda.dmt_EditorControl.openDocument(__CLI__.args.id)
  if(!await eda.dmt_EditorControl.waitForDocumentReady(tab,15000)) throw Error("未打开 PCB")
  ${entry}
  const pending=(async()=>{ ${waitForClick} })()
  const send=edaEsbuildExportName.generateLocal()
  const request=await pending
  if (!request) throw Error("未收到扩展消息")
  await ((__CLI__)=>{ ${acknowledge} })({args:request})
  await send
  return request
 `);
  assert.equal(test?.boardId, reference.boardId);
  const live = invoke(measure);
  assert.equal(live.boardId, reference.boardId);
  verifySaved(
    live,
    reference.components,
    readFileSync(source + "/reference/BOM.csv"),
  );
  console.log(
    "扩展回调 / 消息与回执 / 当前 PCB / BOM 与封装坐标通过",
    live.boardName,
    live.boardId,
  );
  const sch = invoke(`
  const page=(await eda.dmt_Schematic.getAllSchematicPagesInfo())[0]
  const tab=await eda.dmt_EditorControl.openDocument(page.uuid)
  if(!await eda.dmt_EditorControl.waitForDocumentReady(tab,15000))throw Error('原理图未就绪')
  return (await eda.dmt_SelectControl.getCurrentDocumentInfo()).documentType
 `);
  assert.equal(sch, 1);
  assert.throws(() => invoke(activeCode + "return info"), /选中 PCB/);
  console.log("原理图阻断通过");
} finally {
  const result = rpc(
    exe,
    "session",
    "close",
    "--session",
    session,
    "--destroy",
    "true",
  );
  assert.equal(result.status, "closed");
  assert.equal(diskStamp(index), stamp);
  console.log("测试会话已关闭，磁盘工程未改写");
}
