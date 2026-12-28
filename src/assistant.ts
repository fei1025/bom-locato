import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";
import { createServer } from "node:net";
import { once } from "node:events";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { detect, rpc } from "./eda.js";
import { inputIndex } from "./assembly.js";
import { addresses } from "./share.js";
import { editor, type Click } from "./connect.js";
import { startPanel } from "./panel.js";

// Only the editor callback knows the short-lived topic. The signal is boolean.
// Read all identifiers inside the selected document, never from a bus payload.
export const nativeCommand = `return await new Promise(resolve=>{
  const topic=__CLI__.args.topic
  const id=topic
  const done=value=>{clearTimeout(timer);sub.cancel();eda.sys_Message.closeToastMessage(id);resolve(value)}
  const sub=eda.sys_MessageBus.subscribeOncePublic(topic,async signal=>{
    if(signal!==true)return done(null)
    const at=Date.now()
    try{
      const doc=await eda.dmt_SelectControl.getCurrentDocumentInfo()
      if(doc?.documentType!==3||!doc.uuid||!doc.parentProjectUuid)throw Error("请先保存工程并选择 PCB 编辑页")
      const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
      if(!pcb?.name||pcb.uuid!==doc.uuid)throw Error("PCB 未就绪，请稍后重试")
      done({boardId:doc.uuid,boardName:pcb.name,projectId:doc.parentProjectUuid,tabId:doc.tabId,at})
    }catch(e){done({error:e.message})}
  })
  const timer=setTimeout(()=>done(null),45000)
  eda.sys_Message.showToastMessage("PCBLink · 磁盘版 · "+__CLI__.args.ip+"  ","info",49,undefined,"生成并扫码焊接（启动局域网共享）","eda.sys_MessageBus.publishPublic("+JSON.stringify(topic)+",true)",id)
})`;
const run = promisify(execFile);
function convert(index: string, session: string, click: Click) {
  const worker = new Worker(new URL("./convert-worker.js", import.meta.url), {
    workerData: { index, session, click },
  });
  return new Promise<string>((resolve, reject) => {
    worker.once("message", (result) =>
      result.path ? resolve(result.path) : reject(Error(result.error)),
    );
    worker.once("error", reject);
    worker.once("exit", () => reject(Error("转换进程意外退出")));
  });
}
function openPanel(url: string) {
  spawn(
    process.platform === "win32"
      ? "explorer.exe"
      : process.platform === "darwin"
        ? "open"
        : "xdg-open",
    [url],
    { windowsHide: true },
  ).on("error", () => console.warn("请在本机打开", url));
}
interface Options {
  stay?: boolean;
  ip?: string;
  port?: string;
  session?: string;
  open?: boolean;
  once?: boolean;
}
export async function assistant(project: string, opts: Options) {
  if (opts.stay && opts.session)
    throw Error("重新连接时会话编号会改变，请移除 --session 或 --stay");
  const index = inputIndex(project);
  const { exe } = detect();
  let waiting = false;
  while (true) {
    if (opts.stay && !rpc(exe, "doctor").connected) {
      if (!waiting) console.log("正在等待 EDA 启动，请打开", index);
      waiting = true;
    } else {
      let client;
      try {
        client = editor(index, opts.session);
      } catch (error) {
        if (!opts.stay) throw error;
        if (!waiting)
          console.warn(
            "等待已配置的工程窗口",
            index,
            error instanceof Error ? error.message : "",
          );
        waiting = true;
      }
      if (client) {
        waiting = false;
        const retry = await listen(client, opts);
        if (!retry) return;
        console.log("窗口已断开，共享已关闭。等待重新打开", index);
      }
    }
    await new Promise((r) => setTimeout(r, 4000));
  }
}

async function listen(client: ReturnType<typeof editor>, opts: Options) {
  const list = addresses();
  const ip = opts.ip ?? list[0]?.address;
  if (!ip) throw Error("未找到局域网 IPv4 地址，请连接可信的局域网后再试");
  const { index, exe, id, invoke, toast } = client;
  // Exclusive local IPC name, no commands or data go through this socket.
  const lock = createServer((socket) => socket.destroy());
  const name = "pcblink-" + id.replace(/[^a-z0-9-]/gi, "");
  lock.listen(
    process.platform === "win32"
      ? "\\\\.\\pipe\\" + name
      : join(tmpdir(), name + ".sock"),
  );
  try {
    await once(lock, "listening");
  } catch {
    throw Error("此 EDA 窗口已有助手，请使用已有面板或先停止旧助手");
  }
  try {
    const panel = await startPanel({ ip, port: Number(opts.port ?? 0) });
    console.log(
      "已连接",
      basename(index),
      "·",
      ip,
      "· 仅在 EDA 点击后发布。按 Ctrl+C 退出。",
    );
    console.log("本机分享面板", panel.url);
    let exiting = false,
      topic = "",
      finished = false;
    const cancel = () => {
      exiting = true;
      void panel.stop();
      if (topic) {
        try {
          invoke(
            "eda.sys_MessageBus.publishPublic(__CLI__.args.topic,false);eda.sys_Message.closeToastMessage(__CLI__.args.topic);return true",
            { topic },
          );
        } catch {}
      }
    };
    process.once("SIGINT", cancel);
    process.once("SIGTERM", cancel);
    panel.onStop(() => {
      if (opts.once) exiting = true;
    });
    try {
      while (!exiting) {
        if (finished && opts.once) {
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
        topic = "pcblink-" + randomBytes(24).toString("hex");
        let click: Click & { error?: string };
        try {
          const result = await run(
            exe,
            [
              "invoke",
              "--session",
              id,
              "--timeout",
              "60000",
              "--code",
              nativeCommand,
              "--args",
              JSON.stringify({ topic, ip: panel.state().endpoint.ip }),
            ],
            { windowsHide: true, timeout: 68000 },
          );
          const msg = JSON.parse(result.stdout);
          if (!msg.ok) throw Error(msg.error?.message);
          click = msg.value;
        } catch {
          if (exiting) break;
          if (opts.stay) return true;
          throw Error("EDA 会话已断开，请打开目标工程后重新连接助手");
        } finally {
          topic = "";
        }
        if (!click || exiting) continue;
        let ticket: number;
        try {
          ticket = panel.begin(click.boardName || "PCB");
        } catch {
          toast("网卡切换中，请稍后再试", "warn");
          continue;
        }
        try {
          if (click.error) throw Error(click.error);
          if (
            !Number.isFinite(click.at) ||
            Math.abs(Date.now() - click.at) > 15000
          )
            throw Error("点击已过期，请重试");
          console.log("收到共享请求", click.boardName, click.boardId);
          toast("正在生成 " + click.boardName + " 的磁盘版，请保持当前板面");
          const path = await convert(index, id, click);
          const url = await panel.publish(ticket, path);
          if (!url || exiting) continue;
          finished = true;
          console.log("点击到二维码", Date.now() - click.at, "ms");
          if (opts.open !== false) openPanel(panel.url);
          toast(click.boardName + " 已共享，请在本机面板扫码", "success");
        } catch (e) {
          if (!panel.isCurrent(ticket)) continue;
          const message =
            e instanceof Error ? e.message : "请检查板面和网络设置";
          panel.fail(ticket, e);
          console.error(message);
          if (opts.open !== false && !exiting) openPanel(panel.url);
          toast(message, "error");
        }
      }
    } finally {
      process.off("SIGINT", cancel);
      process.off("SIGTERM", cancel);
      await panel.close();
      console.log("当前会话的分享面板和局域网共享已关闭");
    }
  } finally {
    lock.close();
  }
}
