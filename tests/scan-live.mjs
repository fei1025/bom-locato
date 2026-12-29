import { gzipSync } from "node:zlib";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { bridge, connect, random, digest } from "../apps/scan/bridge.js";
import { detect, rpc } from "../dist/eda.js";
import { diskStamp } from "../dist/connect.js";
import { resolve, join } from "node:path";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  cpSync,
  mkdtempSync,
} from "node:fs";
import assert from "node:assert/strict";
import { renderDocument } from "../output/M3/scan/board.mjs";
const { exe } = detect();
const out = resolve("output/M3/scan/fixtures");
mkdirSync(out, { recursive: true });
// Installation smoke test supplies only its newly created pairing key on stdin.
const installed = process.argv.includes("--installed");
const installedKey = installed ? readFileSync(0, "utf8").trim() : "";
if (installed && !/^[0-9a-f]{32}$/.test(installedKey))
  throw Error("缺少安装测试配对信息");
const extra = process.argv.indexOf("--ra6");
const cases = ["double-sided", "power-board", "mixed-board"];
if (extra >= 0) cases.push("RA6E2");
let previous;
const owner = random();
for (const name of cases) {
  const multi = name === "RA6E2";
  const root = multi
      ? resolve(process.argv[extra + 1])
      : resolve("examples", name),
    index = join(root, name + ".eprj3");
  const dir = mkdtempSync(join(out, "copy-"));
  const ref = multi
    ? { boardId: "69a86c8ee108645c", components: { length: 35 } }
    : JSON.parse(readFileSync(join(root, "reference/geometry.json")));
  for (const file of ["pcb", "sch", name + ".eprj3"])
    cpSync(join(root, file), join(dir, file), { recursive: true });
  const copy = join(dir, name + ".eprj3");
  const before = diskStamp(copy);
  const id = rpc(exe, "open", "--path", copy, "--headless", "true").sessionId;
  try {
    const response = rpc(
      exe,
      "invoke",
      "--session",
      id,
      "--code",
      `
      for(let i=0;i<40;i++){
        if(await eda.dmt_Project.waitForReady()&&(await eda.dmt_Pcb.getAllPcbsInfo())?.length)break
        await new Promise(r=>setTimeout(r,500))
      }
      const tab=await eda.dmt_EditorControl.openDocument(__CLI__.args.id)
      if(!await eda.dmt_EditorControl.waitForDocumentReady(tab,15000))throw Error("PCB 未就绪")
      const p=await eda.dmt_Project.getCurrentProjectInfo(), b=await eda.dmt_Pcb.getCurrentPcbInfo();
      const doc=await eda.sys_FileManager.getDocumentFile("PCBLink",undefined,"epro2")
      const bom=await eda.pcb_ManufactureData.getBomFile("BOM","csv")
      const parts=await eda.pcb_PrimitiveComponent.getAll()
      const components=parts.map(p=>({
        ref:p.getState_Designator(),x:p.getState_X(),y:p.getState_Y(),rotation:p.getState_Rotation(),
        layer:p.getState_Layer(),include:p.getState_AddIntoBom(),footprint:p.getState_Footprint(),
        dnp:/^(yes|true|1|dnp)$/i.test(String(p.getState_OtherProperty?.()?.DNP??"").trim())
      }))
      return {components,id:b.uuid,title:b.name,name:p.friendlyName,doc:Array.from(new Uint8Array(await doc.arrayBuffer())),bom:Array.from(new Uint8Array(await bom.arrayBuffer()))}
    `,
      "--args",
      JSON.stringify({ id: ref.boardId }),
    );
    const { doc, bom, components, ...board } = response;
    assert.equal(board.id, ref.boardId);
    const data = renderDocument(
      board,
      Uint8Array.from(doc),
      Uint8Array.from(bom),
      components,
    );
    assert.equal(data.parts.length, ref.components.length);
    writeFileSync(join(out, name + ".epro2"), Buffer.from(doc));
    writeFileSync(join(out, name + ".csv"), Buffer.from(bom));
    if (multi) {
      assert.equal(board.title, "PCB1_1");
      assert.equal(data.pads.length, 175);
    }
    if (installed || name === "double-sided")
      await testDesktop(id, data, name === cases.at(-1));
    console.log(
      name,
      data.title,
      data.parts.length,
      data.pads.length,
      data.groups.length,
      data.warnings,
    );
  } finally {
    console.log(
      rpc(exe, "session", "close", "--session", id, "--destroy", "true").status,
    );
  }
  assert.equal(diskStamp(copy), before);
  assert.equal(diskStamp(index), before);
}

// Exercise the actual desktop HTTP transport in an isolated CLI session.
// Does not install an extension or change the registry.
async function testDesktop(id, data, final) {
  const child = installed
    ? null
    : spawn(resolve("output/M3/scan/PCBLinkHelper.exe"), ["--test"], {
        windowsHide: true,
      });
  const done = child ? once(child, "exit") : null;
  try {
    const key =
      installedKey ||
      (await Promise.race([
        once(child.stdout, "data").then(([b]) => b.toString().trim()),
        done.then(() => {
          throw Error("请先退出已有助手");
        }),
      ]));
    const request = (url, method, body) => {
      // CLI source is limited to 1 MiB. Only compress the harness input.
      // The EDA HTTP proxy still sends the unmodified JSON to the real helper.
      const prep =
        body?.length > 450000
          ? `
        const zipped=Uint8Array.from(atob("${gzipSync(body).toString("base64")}"),c=>c.charCodeAt(0))
        const reader=new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip")).getReader()
        const chunks=[]
        for(;;){const {value,done}=await reader.read();if(done)break;chunks.push(value)}
        const body=await new Blob(chunks).text()
      `
          : `const body=${JSON.stringify(body)};`;
      const input = `${prep}\nconst r=await eda.sys_ClientUrl.request(${JSON.stringify(url)},${JSON.stringify(method)},body);return {status:r.status,text:await r.text()}`;
      const r = JSON.parse(
        execFileSync(exe, ["invoke", "--session", id, "--code-file", "-"], {
          input,
          encoding: "utf8",
          windowsHide: true,
          timeout: 25000,
        }),
      );
      assert.ok(r.ok, r.error?.message);
      assert.equal(r.value.status, 200);
      return { status: r.value.status, json: () => JSON.parse(r.value.text) };
    };
    const call = bridge({ sys_ClientUrl: { request } }, key, owner);
    // Headless EDA has no menu click. Exercise Windows activation separately
    // here and verify the actual menu in a visible editor.
    if (installed && !previous)
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          "Start-Process -FilePath 'pcblink-scan://start' -WindowStyle Hidden",
        ],
        { windowsHide: true },
      );
    const state = await connect(call);
    if (installed) assert.equal(state.url, previous || "");
    const revision = (await digest(JSON.stringify(data))).slice(0, 8);
    const msg = JSON.stringify({ ...data, revision }).replaceAll(
      "<",
      "\\u003c",
    );
    const { url } = await call("publish", state.ips[0], 0, msg);
    const text = await (await fetch(url)).text();
    assert.ok(text.includes(msg));
    if (previous) await assert.rejects(fetch(previous));
    previous = url;
    if (!installed || final) {
      await call("stop");
      await assert.rejects(fetch(url));
    }
    console.log("真实 EDA sys_ClientUrl 配对验证、发布与回读通过", revision);
  } finally {
    child?.stdin.end();
    await done;
  }
}
