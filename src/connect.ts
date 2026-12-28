import { readFileSync, realpathSync, readdirSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { detect, probe, rpc } from "./eda.js";
import { generate, inputIndex } from "./assembly.js";

const extension = () =>
  JSON.parse(
    readFileSync(
      new URL("../apps/extension/extension.json", import.meta.url),
      "utf8",
    ),
  );
export interface Click {
  projectId: string;
  boardId: string;
  boardName: string;
  tabId: string;
  at: number;
}
interface Options {
  session?: string;
  dialog?: boolean;
  auto?: boolean;
  open?: boolean;
  once?: boolean;
}
interface Session {
  sessionId: string;
  status: string;
  path?: string;
  headless: boolean;
}
const matchPath = (path: string) => {
  try {
    return realpathSync.native(path);
  } catch {
    return "";
  }
};
export function bindSession(
  sessions: Session[],
  index: string,
  session?: string,
  matchesWindow?: (id: string) => boolean,
) {
  let valid = sessions.filter(
    (s) =>
      s.status === "alive" &&
      !s.headless &&
      (session
        ? s.sessionId === session
        : s.path && matchPath(s.path) === index),
  );
  // Manually opened windows can have path:null. Match the explicit file only.
  if (!session && !valid.length && matchesWindow) {
    valid = sessions.filter(
      (s) =>
        s.status === "alive" &&
        !s.headless &&
        !s.path &&
        matchesWindow(s.sessionId),
    );
  }
  if (valid.length !== 1)
    throw Error(
      "请在 EDA 中打开该工程。若有多个窗口或客户端未提供路径，请用 lceda-pro session list 查看，再加 --session 指定目标窗口。",
    );
  return valid[0].sessionId;
}

// Only the path explicitly selected on this computer is ever passed to probe.
export function diskStamp(index: string) {
  const root = join(dirname(index), "pcb");
  const hash = createHash("sha256").update(readFileSync(index));
  for (const n of readdirSync(root)
    .filter((n) => n.toLowerCase().endsWith(".epcb2"))
    .sort()) {
    hash.update(n).update(readFileSync(join(root, n)));
  }
  return hash.digest("hex");
}
export const activeCode = `
 const doc=await eda.dmt_SelectControl.getCurrentDocumentInfo()
 if(doc?.documentType!==3||!doc.uuid||!doc.parentProjectUuid)throw Error("请在已保存工程中选中 PCB 编辑页")
 if(!await eda.dmt_Project.waitForReady(__CLI__.args.index,2000))throw Error("当前窗口与指定的磁盘工程不一致，请检查路径并保存")
 if(!await eda.dmt_EditorControl.waitForDocumentReady(doc.tabId,5000))throw Error("PCB 尚未就绪")
 // 4.1.128 adds this optional flag to modified tabs only. A missing flag proves nothing.
 const tree=await eda.dmt_EditorControl.getSplitScreenTree()
 function dirty(node){
   return node?.tabs?.some(t=>t.tabId===doc.tabId && t.isUnSaved===true) || node?.children?.some(dirty)
 }
 if(dirty(tree))throw Error("当前 PCB 有未保存修改，请先保存后重试")
 const project=await eda.dmt_Project.getCurrentProjectInfo()
 const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
 if(!pcb?.name||doc.uuid!==pcb.uuid||doc.parentProjectUuid!==project?.uuid||pcb.parentProjectUuid!==project.uuid)throw Error("工程或板面已切换，请重试")
 const info={projectId:project.uuid,boardId:pcb.uuid,boardName:pcb.name,tabId:doc.tabId}
`;
export const measure =
  activeCode +
  `
 const parts=await eda.pcb_PrimitiveComponent.getAll()
 const bom=await eda.pcb_ManufactureData.getBomFile("BOM","csv")
 if(!bom || !parts.length)throw Error("当前 PCB 没有可读取的物料")
 const end=await eda.dmt_SelectControl.getCurrentDocumentInfo()
 if(end?.tabId!==doc.tabId)throw Error("读取期间切换了板面，请重试")
 return {...info,bytes:Array.from(new Uint8Array(await bom.arrayBuffer())),components:parts.map(p=>({
   ref:p.getState_Designator(),x:p.getState_X(),y:p.getState_Y(),rotation:p.getState_Rotation(),
   layer:p.getState_Layer(),include:p.getState_AddIntoBom(),footprint:p.getState_Footprint(),
   dnp:/^(yes|true|1|dnp)$/i.test(String(p.getState_OtherProperty?.()?.DNP??"").trim())
 }))}
`;
const dialog =
  activeCode +
  `
 const confirmed=await new Promise(resolve=>eda.sys_Dialog.showConfirmationMessage(
   project.friendlyName+' / '+pcb.name+'\\n只读取磁盘已保存版本，未保存的修改不会写入。请在 60 秒内选择。','PCBLink · 本机装配','生成装配页','取消',resolve))
 return confirmed?{...info,at:Date.now()}:null
`;
export function assertCurrent(click: Click, active: Click) {
  if (
    !click.boardId ||
    !click.projectId ||
    !click.tabId ||
    click.boardId !== active.boardId ||
    click.projectId !== active.projectId ||
    click.tabId !== active.tabId ||
    click.boardName !== active.boardName
  )
    throw Error("点击后切换了工程或 PCB，请返回目标板重试");
}

interface Part {
  ref: string;
  x: number;
  y: number;
  rotation: number;
  layer: number;
  include: boolean;
  dnp: boolean;
  footprint?: { name?: string };
}
export function verifySaved(
  live: { components: Part[]; bytes: number[] },
  saved: Part[],
  bom: Buffer,
) {
  const partKeys = (list: Part[]) =>
    list
      .map((p) =>
        JSON.stringify([
          p.ref,
          p.x,
          p.y,
          p.rotation,
          p.layer,
          p.include,
          p.dnp,
          p.footprint?.name,
        ]),
      )
      .sort();
  if (
    !Buffer.from(live.bytes).equals(bom) ||
    JSON.stringify(partKeys(live.components)) !==
      JSON.stringify(partKeys(saved))
  )
    throw Error("当前 PCB 的元件或 BOM 与磁盘不符，请保存并等待写入完成后重试");
}

// A bounded subscription avoids keeping stale listeners after disconnect.
export const waitForClick = `return await new Promise(resolve=>{
  const topic="pcblink56fca39c.generate"
  const sub=eda.sys_MessageBus.subscribeOncePublic(topic, request=>{
    clearTimeout(timer)
    if (!Number.isFinite(request?.at))return resolve(null)
    resolve(request)
  })
  const timer=setTimeout(()=>{sub.cancel();resolve(null)},20000)
})`;

// Acknowledge only after Node receives the click. A CLI invocation still
// waiting inside the editor after Ctrl+C cannot confirm a dead helper.
export const acknowledge = `eda.sys_MessageBus.publishPublic("pcblink56fca39c.generate.ack."+__CLI__.args.at,true);\n`;

export function editor(input: string, session?: string) {
  const index = realpathSync.native(inputIndex(input));
  if (!index.endsWith(".eprj3")) throw Error("需要已保存的 .eprj3 工程");
  const { exe } = detect();
  const id = bindSession(
    rpc(exe, "session", "list"),
    index,
    session,
    (sessionId) => {
      try {
        return (
          rpc(
            exe,
            "invoke",
            "--session",
            sessionId,
            "--code",
            "return await eda.dmt_Project.waitForReady(__CLI__.args.index,400)",
            "--args",
            JSON.stringify({ index }),
          ) === true
        );
      } catch {
        return false;
      }
    },
  );
  const invoke = (code: string, args: object = { index }) =>
    rpc(
      exe,
      "invoke",
      "--session",
      id,
      "--timeout",
      "60000",
      "--code",
      code,
      "--args",
      JSON.stringify(args),
    );
  if (
    !invoke(
      `for(let i=0;i<10;i++){
       if(await eda.dmt_Project.waitForReady(__CLI__.args.index,1000))return true
       await new Promise(r=>setTimeout(r,300))
      }
      return false`,
    )
  )
    throw Error("当前窗口与指定的磁盘工程不一致，已停止连接");
  const toast = (message: string, type = "info") => {
    try {
      invoke(
        "eda.sys_Message.showToastMessage(__CLI__.args.message,__CLI__.args.type,7);return true",
        { message: "PCBLink · " + message, type },
      );
    } catch {
      console.warn("无法通知 EDA，请查看本机日志");
    }
  };

  return { index, exe, id, invoke, toast };
}
export async function buildCurrent(
  { index, invoke }: ReturnType<typeof editor>,
  click: Click,
  ack = false,
) {
  const active = invoke((ack ? acknowledge : "") + measure, {
    index,
    at: click.at,
  });
  const before = diskStamp(index);
  assertCurrent(click, active);
  const report = probe(index, click.boardId);
  if (report.boardId !== click.boardId || report.board !== click.boardName)
    throw Error("磁盘 PCB 标识不匹配，请保存后重试");
  const copy = join(report.dir, "project", basename(index));
  if (before !== diskStamp(copy) || before !== diskStamp(index))
    throw Error("读取期间工程发生变化，请等待保存完成后重试");
  const saved = JSON.parse(
    readFileSync(join(report.dir, "geometry.json"), "utf8"),
  );
  verifySaved(
    active,
    saved.components,
    readFileSync(join(report.dir, "BOM.csv")),
  );
  const path = await generate(report.dir, click.boardId);
  assertCurrent(click, invoke(activeCode + "return info"));
  if (before !== diskStamp(index)) throw Error("生成时工程已更新，请重新生成");

  return { path, report };
}
export async function connect(input: string, opts: Options) {
  const client = editor(input, opts.session);
  const { index, exe, id, invoke, toast } = client;
  if (!opts.dialog) {
    const plugin = extension();
    const loaded = rpc(exe, "functions", "--session", id).some(
      (item: {
        uuid: string;
        config?: { version?: string };
        isEnable: boolean;
      }) =>
        item.uuid === plugin.uuid &&
        item.config?.version === plugin.version &&
        item.isEnable,
    );
    if (!loaded) {
      const reason = "当前窗口未启用 PCBLink v" + plugin.version + "。";
      if (!opts.auto)
        throw Error(
          reason + "请在高级 → 扩展管理器导入并启用本机扩展，或使用 --dialog。",
        );
      console.log(reason + "本次通过 EDA 原生对话框生成，不安装扩展。");
      opts = { ...opts, dialog: true };
    }
  }
  const next = () => invoke(waitForClick, {});
  console.log(
    "已连接",
    basename(index),
    "· 仅读取磁盘已保存版本，不启动共享。",
    opts.dialog
      ? "在 EDA 中确认生成"
      : "从 PCBLink 菜单点击生成，Ctrl+C 停止。",
  );
  let last = Date.now();
  while (true) {
    let click: Click | null;
    try {
      click = opts.dialog ? invoke(dialog) : next();
    } catch (e) {
      if (opts.dialog)
        toast(e instanceof Error ? e.message : "未能读取 PCB", "error");
      throw e;
    }
    if (!click) {
      if (opts.dialog) {
        console.log("已取消");
        return;
      }
      continue;
    }
    if (
      !Number.isFinite(click.at) ||
      click.at <= last ||
      Date.now() - click.at > 15000 ||
      click.at > Date.now() + 1000
    ) {
      console.warn("已忽略过期或重复的请求，请重新点击");
      if (opts.dialog) throw Error("请求已过期，请重新执行");
      await delay(500);
      continue;
    }
    try {
      console.log("收到装配请求", click.boardName, click.boardId);

      const { path, report } = await buildCurrent(client, click, !opts.dialog);
      const elapsed = ((Date.now() - click.at) / 1000).toFixed(1);
      console.log("已生成磁盘版", click.boardName, elapsed + " 秒");
      toast(
        click.boardName + " 磁盘版已生成 · " + report.components + " 个元件",
        "success",
      );
      if (opts.open !== false)
        spawn(
          process.platform === "win32"
            ? "explorer.exe"
            : process.platform === "darwin"
              ? "open"
              : "xdg-open",
          [path],
          { windowsHide: true },
        ).on("error", () => console.warn("请手动打开装配页面"));
      if (opts.dialog || opts.once) return path;
    } catch (e) {
      const message = e instanceof Error ? e.message : "装配生成失败";
      toast(
        message.startsWith("{")
          ? "读取失败，请检查当前 PCB 和本机助手日志"
          : message,
        "error",
      );
      if (opts.dialog || opts.once) throw e;
      console.error(message);
    } finally {
      last = Date.now();
    }
  }
}
