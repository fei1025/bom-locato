import Fastify from "fastify";
import { randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import { readFile, realpath, stat } from "node:fs/promises";
import {
  dirname,
  extname,
  relative,
  resolve,
  isAbsolute,
  sep,
} from "node:path";
import { parse, type DefaultTreeAdapterMap } from "parse5";

const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};
export function addresses() {
  return Object.entries(networkInterfaces())
    .flatMap(([name, ips]) =>
      (ips ?? [])
        .filter(
          (i) =>
            i.family === "IPv4" &&
            !i.internal &&
            /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
        )
        .map((i) => ({ name, address: i.address })),
    )
    .sort(
      (a, b) =>
        Number(/virtual|wsl|vethernet|vmware|vpn|docker/i.test(a.name)) -
        Number(/virtual|wsl|vethernet|vmware|vpn|docker/i.test(b.name)),
    );
}

function checkReferences(html: string, files: Map<string, Buffer>) {
  const warnings = new Set<string>();
  function visit(n: DefaultTreeAdapterMap["node"]) {
    if ("attrs" in n) {
      for (const a of n.attrs) {
        if (a.name !== "src" && !(a.name === "href" && n.tagName === "link"))
          continue;
        if (/^(data:|blob:|#)/i.test(a.value)) continue;
        try {
          const url = new URL(a.value, "http://local.invalid/share/");
          if (
            url.origin !== "http://local.invalid" ||
            !url.pathname.startsWith("/share/")
          )
            warnings.add("已阻止外部或绝对路径资源");
          else {
            const name = decodeURIComponent(url.pathname.slice(7));
            if (!files.has(name))
              warnings.add("缺少资源，请核对后用 --asset 指定：" + name);
          }
        } catch {
          warnings.add("无法解析资源地址");
        }
      }
    }
    if ("childNodes" in n) n.childNodes.forEach(visit);
  }
  visit(parse(html));
  return Array.from(warnings);
}

export async function snapshot(input: string, assets: string[] = []) {
  if (!/\.html?$/i.test(input)) throw Error("请选择可信的 BOM HTML 文件");
  const entry = await realpath(input);
  const base = dirname(entry);
  const files = new Map<string, Buffer>();
  let total = 0;
  async function add(name: string, path: string) {
    const info = await stat(path);
    total += info.size;
    if (!info.isFile() || total > 128 * 1024 * 1024)
      throw Error("仅支持普通文件，快照总大小上限 128 MiB");
    files.set(name, await readFile(path));
  }
  await add("index.html", entry);
  for (const asset of assets) {
    const name = asset.replaceAll("\\", "/");
    const type = extname(name).toLowerCase();
    if (
      !Object.hasOwn(mime, type) ||
      type.startsWith(".htm") ||
      /[:?#%\x00-\x1f]/.test(name) ||
      name.split("/").some((p) => !p || p.startsWith("."))
    )
      throw Error("资源路径或类型不允许：" + name);
    const file = await realpath(resolve(base, name));
    const rel = relative(base, file);
    if (isAbsolute(rel) || rel.split(sep)[0] === "..")
      throw Error("资源超出页面目录");
    await add(name, file);
  }
  return {
    files,
    warnings: checkReferences(files.get("index.html")!.toString(), files),
  };
}

export async function startShare(
  input: string,
  opts: { lan?: boolean; ip?: string; port?: number; asset?: string[] } = {},
) {
  const list = addresses();
  const host = opts.lan ? (opts.ip ?? list[0]?.address) : "127.0.0.1";
  if (opts.ip && !opts.lan) throw Error("--ip 需要配合 --lan 使用");
  if (opts.lan && !list.some((i) => i.address === host))
    throw Error("未找到对应局域网网卡，请运行 doctor 核对地址");
  const data = await snapshot(input, opts.asset);
  return publishSnapshot(data, host, opts.port);
}

export type Snapshot = Awaited<ReturnType<typeof snapshot>>;
export async function publishSnapshot(data: Snapshot, host: string, port = 0) {
  let { files, warnings } = data;
  const app = Fastify({ logger: false, forceCloseConnections: true });
  const token = () => "/s/" + randomBytes(16).toString("hex") + "/";
  let root = token();
  // Only serve the immutable map. Requests never touch a file system path.
  app.get("/*", async (req, reply) => {
    const path = req.params as { "*": string };
    const key = "/" + path["*"];
    const name = key.slice(root.length) || "index.html";
    const data = key.startsWith(root) && files.get(name);
    if (!data) return reply.code(404).send("Not found");
    return reply
      .headers({
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      })
      .type(mime[extname(name).toLowerCase()])
      .send(data);
  });
  const origin = await app.listen({ host, port });
  return {
    get url() {
      return origin + root;
    },
    get warnings() {
      return warnings;
    },
    get count() {
      return files.size;
    },
    // Prepare the new URL and QR before atomically invalidating the old path.
    prepare(next: Snapshot) {
      const nextRoot = token();
      return {
        url: origin + nextRoot,
        commit() {
          files = next.files;
          warnings = next.warnings;
          root = nextRoot;
        },
      };
    },
    close: () => app.close(),
  };
}
