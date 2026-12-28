import QRCode from "qrcode";
import helper from "helper:exe";
import { bridge, random, digest } from "./bridge.js";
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
function setup(show) {
  $("setup").hidden = !show;
  $("share").hidden = show;
  if (show) set("status", "本机设置");
}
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
$("install").onclick = async () => {
  try {
    const name = "PCBLinkHelper.exe";
    await api.sys_FileSystem.saveFile(
      new File([helper], name, { type: "application/octet-stream" }),
      name,
    );
    message(
      "请运行刚保存的助手并确认安装。若已安装，请从托盘菜单显示配对密钥。",
    );
  } catch (e) {
    message("未能导出助手，请检查外部交互权限。" + e.message);
  }
};
$("pair").onclick = async () => {
  try {
    const key = $("secret").value.trim().toLowerCase();
    const check = bridge(api, key, lease);
    await check();
    if (!(await store.setExtensionUserConfig("scan.key", key)))
      throw Error("无法保存配对信息");
    call = check;
    $("secret").value = "";
    set("status", "配对成功");
    message(
      "配对成功。请从 PCBLink 扫码菜单点击「生成并扫码焊接（局域网）」开始共享。",
    );
  } catch (e) {
    message(e.message);
  }
};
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
async function publish(board) {
  setup(false);
  const secret = store.getExtensionUserConfig("scan.key");
  if (!secret) {
    setup(true);
    return;
  }
  call = bridge(api, secret, lease);
  try {
    await refresh(await call());
  } catch (e) {
    setup(true);
    throw e;
  }
  if (!ips.includes(ip)) throw Error("请先连接可信局域网，选择网卡后重试");
  paint("", board.title);
  const data = await capture(api, board);
  const revision = (await digest(JSON.stringify(data))).slice(0, 8);
  const payload = JSON.stringify({ ...data, revision }).replaceAll(
    "<",
    "\\u003c",
  );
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
    paint("共享已停止。");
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
    const req = store.getExtensionUserConfig("scan.request");
    if (req?.at > lastClick && Math.abs(Date.now() - req.at) < 15000) {
      lastClick = req.at;
      await run(async () => {
        await store.deleteExtensionUserConfig("scan.request");
        message("");
        if (!req.board) setup(true);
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
            active = undefined;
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
setup(true);
tick();
