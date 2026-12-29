import QRCode from "qrcode";
import helper from "helper:exe";
import { enroll } from "./enroll.js";
import { bridge, random, digest, connect, wake, version } from "./bridge.js";
import { capture } from "./board.js";
import { current, same } from "./current.js";
import { render, $, set } from "panel:view";

const api = window.eda || window.parent.eda;
const store = api.sys_Storage;
const lease = random();
let call,
  active,
  lastClick = 0,
  ips = [],
  ip = "",
  port = 0,
  busy = false,
  stopping = false,
  nextCheck = 0;
function message(text) {
  set("alert", text);
  $("alert").hidden = !text;
}
let pending;
function setup(title, detail, working = false) {
  $("waking").hidden = $("share").hidden = true;
  $("setup").hidden = false;
  $("manage").hidden = working;
  set("status", working ? "正在配置" : "本机设置");
  set("setupTitle", title);
  set("detail", detail);
  set("install", pending ? "重试安装并共享" : "安装或修复助手");
}
function configured() {
  return (
    store.getExtensionUserConfig("scan.version") === version &&
    store.getExtensionUserConfig("scan.key")
  );
}
async function configure(board, remove = false) {
  if (active) throw Error("请先停止共享");
  message("");
  pending = board;
  const title = remove
    ? "卸载本机助手"
    : board
      ? "首次连接 · 扫码焊接"
      : "安装或修复助手";
  const progress = (text) => setup(title, text, true);
  progress("正在校验扩展内置的 Windows 助手…");
  try {
    const key = await enroll(
      api,
      helper,
      remove ? "remove" : board ? "share" : "setup",
      progress,
      (path) => {
        $("cleanup").hidden = false;
        set("cleanup", "临时文件未能清除，请在助手退出后删除 " + path);
      },
    );
    if (remove) {
      await store.deleteExtensionUserConfig("scan.version");
      await store.deleteExtensionUserConfig("scan.key");
      setup("助手已卸载", "再次扫码时可以重新安装。");
      return;
    }
    progress("正在验证本机连接…");
    wake(api);
    await connect(bridge(api, key, lease), board ? "state" : "verify");
    if (
      !(await store.setExtensionUserConfig("scan.key", key)) ||
      !(await store.setExtensionUserConfig("scan.version", version)) ||
      configured() !== key
    )
      throw Error("配对信息保存失败，请检查本机扩展配置");
    pending = null;
    setup(
      "本机助手已连接",
      "已完成配对。下次在 PCB 页点击「生成并扫码焊接」即可。当前未共享工程。",
    );
    set("status", "配对成功");
  } catch (e) {
    setup(
      "配置未完成",
      "未发布工程。请检查外部交互权限、Windows 提示或旧版助手是否已退出。",
    );
    throw e;
  }
  if (board) {
    if (!same(board, await current(api)))
      throw Error("板面已切换，请重新点击扫码焊接");
    await publish(board, true);
  }
}
$("install").onclick = () =>
  run(async () => {
    if (pending && !same(pending, await current(api)))
      throw Error("板面已切换，请重新点击扫码焊接");
    await configure(pending);
  });
$("remove").onclick = () => run(() => configure(null, true));
function paint(notice = "", working = "") {
  render({
    current: active,
    interfaces: ips.map((address) => ({ address, name: "IPv4" })),
    endpoint: { ip, port },
    working,
    notice,
    available: ips.includes(ip),
    changing: false,
  });
}
async function refresh(reply) {
  ips = reply.ips;
  if (!ip) ip = ips[0] || "";
  if (!reply.url) {
    active = undefined;
    return;
  }
  if (active && active.url !== reply.url) {
    const url = new URL(reply.url);
    if (
      url.protocol !== "http:" ||
      !ips.includes(url.hostname) ||
      !/^\/board\/[a-f0-9]{32}\/$/.test(url.pathname)
    )
      throw Error("助手返回了不可用的共享地址");
    const qr = await QRCode.toString(url.href, {
      type: "svg",
      margin: 4,
      color: { dark: "#07362e" },
    });
    active = { ...active, url: url.href, qr };
  }
}
async function publish(board, awake = false) {
  const secret = configured();
  if (!secret) return configure(board);
  if (!active) {
    $("setup").hidden = $("share").hidden = true;
    $("waking").hidden = false;
    set("status", "正在连接");
  }
  try {
    if (!awake && !active) wake(api);
    call = bridge(api, secret, lease);
    await refresh(await connect(call));
    $("waking").hidden = $("setup").hidden = true;
    $("share").hidden = false;
    pending = null;
  } catch (e) {
    if (!active) {
      pending = board;
      setup("助手未连接", "检查本机助手，修复后将继续共享当前板。");
    }
    throw e;
  }
  if (!ips.includes(ip)) throw Error("请先连接可信局域网，选择网卡后重试");
  paint("", board.title);
  const data = await capture(api, board);
  const versionHash = await digest(JSON.stringify(data));
  const revision = versionHash.slice(0, 8);
  const design = await digest(JSON.stringify([board.project, board.id]));
  const payload = JSON.stringify({
    ...data,
    revision,
    design,
    versionHash,
  }).replaceAll("<", "\\u003c");
  if (new TextEncoder().encode(payload).length > 32 * 1024 * 1024)
    throw Error("装配数据超过 32 MiB");
  if (!same(board, await current(api))) throw Error("板面已切换，未发布");
  if (stopping) return;
  const reply = await call("publish", ip, port, payload);
  active = {
    board,
    title: data.title,
    name: data.name,
    revision,
    published: Date.now(),
    pending: data.parts.filter((p) => !p.dnp && !data.groups[p.group].excluded)
      .length,
    total: data.parts.length,
    issues: data.warnings,
  };
  await refresh(reply);
  paint();
}
async function run(task) {
  if (busy) return;
  busy = true;
  try {
    await task();
  } catch (e) {
    if ($("share").hidden) message(e.message);
    else paint("操作失败 · " + e.message);
  } finally {
    busy = false;
    nextCheck = Date.now() + 10000;
    if (stopping) {
      stopping = false;
      await stop();
    }
  }
}
function stop() {
  if (busy) {
    stopping = true;
    return;
  }
  return run(async () => {
    if (call) await refresh(await call("stop"));
    call = undefined;
    paint("共享已停止，本次链接已失效。");
  });
}
$("stop").onclick = stop;
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(active.url);
    set("copy", "已复制");
  } catch {
    set("copy", "请手动复制");
  }
};
document.querySelector("form").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const target = $("ip").value,
      num = Number($("port").value);
    if (active) await refresh(await call("network", target, num));
    ip = target;
    port = num;
    paint(active ? "" : "网卡已选择，请重新点击生成");
  });
};
async function tick() {
  if (!busy) {
    const req = store.getExtensionUserConfig("scan.request.09");
    if (req?.at > lastClick && Math.abs(Date.now() - req.at) < 15000) {
      lastClick = req.at;
      await run(async () => {
        await store.deleteExtensionUserConfig("scan.request.09");
        message("");
        if (!req.board && active) paint("请先停止共享再更改配对。");
        else if (!req.board && configured()) {
          pending = null;
          setup(
            "本机助手已配对",
            "可在这里修复或卸载助手。管理操作不会发布工程。",
          );
        } else if (!req.board) await configure(null);
        else await publish(req.board);
      });
    } else if (active && Date.now() >= nextCheck) {
      await run(async () => {
        try {
          const doc = await api.dmt_SelectControl.getCurrentDocumentInfo();
          if (
            doc?.documentType !== 3 ||
            doc.parentProjectUuid !== active.board.project ||
            doc.uuid !== active.board.id ||
            doc.tabId !== active.board.tab
          ) {
            await call("stop");
            active = call = undefined;
            paint("工程或板面已关闭或切换，已停止共享。");
            return;
          }
          await refresh(await call());
          if ($("setup").hidden) paint(active ? "" : "此面板的共享已结束");
        } catch (e) {
          active = undefined;
          throw e;
        }
      });
    }
  }
  setTimeout(tick, 500);
}
setup("连接本机助手", "首次使用时，在 Windows 确认一次即可自动安装和配对。");
tick();
