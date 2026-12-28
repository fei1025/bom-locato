import Fastify from "fastify";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import QRCode from "qrcode";
import {
  addresses,
  publishSnapshot,
  snapshot,
  type Snapshot,
} from "./share.js";

type Endpoint = { ip: string; port: number };
type Service = Awaited<ReturnType<typeof publishSnapshot>>;
type Part = { group: number; dnp?: boolean; ref: string };
type Group = { excluded?: boolean; missing?: boolean };
function summary(data: Snapshot) {
  const raw = data.files
    .get("index.html")
    ?.toString()
    .match(
      /<script type="application\/json" id="payload">([^<]*)<\/script>/,
    )?.[1];
  if (!raw || data.warnings.length) throw Error("装配页不完整，请重新生成");
  const { name, title, revision, parts, groups, warnings } = JSON.parse(
    raw,
  ) as {
    name: string;
    title: string;
    revision: string;
    parts: Part[];
    groups: Group[];
    warnings: string[];
  };
  if (!title || !revision || !parts.length)
    throw Error("装配页缺少板名、版本或元件");
  const pending = parts.filter(
    (p) => !p.dnp && !groups[p.group].excluded,
  ).length;
  const issues = [...new Set([...warnings, ...data.warnings])];
  return { name, title, revision, pending, total: parts.length, issues };
}
export function validateEndpoint({ ip, port }: Endpoint) {
  if (!addresses().some((a) => a.address === ip))
    throw Error("请选择当前可用的局域网网卡");
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw Error("端口应为 1～65535，留空自动分配");
}
function errorText(e: unknown) {
  if ((e as NodeJS.ErrnoException)?.code === "EADDRINUSE")
    return "端口已被占用，请换端口或留空自动分配";
  return e instanceof Error ? e.message : "操作失败，请查看助手日志";
}
type Active = {
  board: ReturnType<typeof summary>;
  data: Snapshot;
  service: Service;
  qr: string;
  published: number;
};
export async function startPanel(initial: Endpoint) {
  validateEndpoint(initial);
  let stopped: (() => void) | undefined;
  const app = Fastify({ bodyLimit: 1024, forceCloseConnections: true });
  const prefix = "/host/" + randomBytes(24).toString("hex") + "/";
  const page = readFileSync(
    new URL("../web/Share.html", import.meta.url),
    "utf8",
  );
  let origin = "",
    active: Active | undefined,
    endpoint = initial,
    notice = "",
    working = "",
    generation = 0,
    changing = false;
  function state() {
    const list = addresses();
    const current = active && {
      ...active.board,
      published: active.published,
      url: active.service.url,
      qr: active.qr,
    };
    return {
      current,
      interfaces: list,
      endpoint,
      working,
      notice,
      changing,
      available: list.some((a) => a.address === endpoint.ip),
    };
  }
  async function stop() {
    generation++;
    const old = active;
    active = undefined;
    working = "";
    notice = "共享已停止，已加载的页面仍可使用。";
    await old?.service.close();
  }
  // A failed rebind never invalidates the working link. Even a fixed port
  // can accept a new immutable revision without closing the old server first.
  async function install(
    data: Snapshot,
    target: Endpoint,
    ticket: number,
    rebind = false,
  ) {
    validateEndpoint(target);
    const board = summary(data);
    const old = active;
    const same =
      old &&
      target.ip === endpoint.ip &&
      (target.port === Number(new URL(old.service.url).port) ||
        (!rebind && target.port === endpoint.port));
    const stage = same ? old.service.prepare(data) : undefined;
    const service = same
      ? old.service
      : await publishSnapshot(data, target.ip, target.port);
    let committed = false;
    try {
      const url = stage?.url ?? service.url;
      const qr = await QRCode.toString(url, {
        type: "svg",
        margin: 4,
        errorCorrectionLevel: "M",
        color: { dark: "#07362e" },
      });
      if (ticket !== generation) return;
      stage?.commit();
      active = { board, data, service, qr, published: Date.now() };
      committed = true;
      endpoint = target;
      notice = "";
      working = "";
      if (old && !same) await old.service.close();
      console.log("局域网共享", board.title, board.revision, url);
      return url;
    } finally {
      if (!committed && !same) await service.close();
    }
  }
  app.addHook("onRequest", async (req, reply) => {
    reply.headers({
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    });
    if (
      "http://" + req.headers.host !== origin ||
      (req.method === "POST" &&
        (req.headers.origin !== origin || req.headers["x-pcblink"] !== "host"))
    )
      return reply.code(403).send();
  });
  app.get(prefix, async (_, reply) =>
    reply.type("text/html; charset=utf-8").send(page),
  );
  app.get(prefix + "state", async () => state());
  app.post(prefix + "stop", async () => {
    await stop();
    stopped?.();
    return state();
  });
  app.post<{ Body: Endpoint }>(prefix + "network", async (req, reply) => {
    if (working || changing)
      return reply.code(409).send({ error: "正在处理，请稍后重试" });
    changing = true;
    try {
      const target = { ip: req.body?.ip, port: req.body?.port };
      validateEndpoint(target);
      if (active) await install(active.data, target, generation, true);
      else {
        endpoint = target;
        notice = "网卡已选择，回到 EDA 点击生成。";
      }
    } catch (e) {
      return reply.code(400).send({ error: errorText(e) });
    } finally {
      changing = false;
    }
    return state();
  });
  origin = await app.listen({ host: "127.0.0.1", port: 0 });
  return {
    url: origin + prefix,
    state,
    stop,
    onStop(cb: () => void) {
      stopped = cb;
    },
    begin(name: string) {
      if (working || changing) throw Error("正在处理上次操作，请稍后再试");
      working = name;
      notice = "";
      return ++generation;
    },
    isCurrent(ticket: number) {
      return ticket === generation;
    },
    fail(ticket: number, e: unknown) {
      if (ticket !== generation) return;
      working = "";
      notice = "本次未发布 · " + errorText(e);
    },
    async publish(ticket: number, path: string) {
      if (ticket !== generation || !working) return;
      try {
        const data = await snapshot(path);
        if (ticket !== generation) return;
        return await install(data, endpoint, ticket);
      } catch (e) {
        this.fail(ticket, e);
        throw Error(errorText(e));
      }
    },
    async close() {
      await stop();
      await app.close();
    },
  };
}
