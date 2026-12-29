export const version = "0.8.0";
const origin = "http://127.0.0.1:49785/v1/";
const bytes = (s) => new TextEncoder().encode(s);
export const hex = (b) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(
    "",
  );
export const random = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export const digest = async (s) =>
  hex(await crypto.subtle.digest("SHA-256", bytes(s)));
export function bridge(api, secret, lease) {
  if (!crypto.subtle)
    throw Error("当前面板不支持 Web Crypto，请使用桌面客户端");
  if (!/^[0-9a-f]{32}$/.test(secret)) throw Error("配对密钥无效，请修复助手");
  const key = crypto.subtle.importKey(
    "raw",
    bytes(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sign = async (s) =>
    hex(await crypto.subtle.sign("HMAC", await key, bytes(s)));
  async function request(path, body) {
    let r;
    try {
      r = await api.sys_ClientUrl.request(
        origin + path,
        body === undefined ? "GET" : "POST",
        body,
      );
      if (!r || r.status !== 200) throw Error();
    } catch {
      throw new OfflineError(
        "助手未响应。请检查外部交互权限、端口 49785，或修复助手。",
      );
    }
    const result = await r.json();
    if (result.error) throw Error(result.error);
    return result;
  }
  return async (action = "state", ip = "0", port = 0, body = "{}") => {
    const nonce = random();
    const {
      challenge,
      proof,
      version: installed,
    } = await request("hello/" + nonce);
    if (installed !== version)
      throw Error("请退出旧版托盘助手，再点击修复助手更新");
    if (proof !== (await sign("pcblink-05:" + nonce + ":" + challenge)))
      throw Error("配对密钥不匹配，请修复助手以重新配对");
    const path = [action, challenge, lease, ip, port].join("/");
    return request(
      path + "/" + (await sign(path + ":" + (await digest(body)))),
      body,
    );
  };
}

class OfflineError extends Error {}

export function wake(api) {
  // Only a fixed URI. No board data, credentials or commands in the OS handler.
  api.sys_Window.open("pcblink-scan://start", "_blank");
}

export async function connect(call, action = "state") {
  const deadline = Date.now() + 6500;
  for (;;) {
    try {
      return await call(action);
    } catch (e) {
      if (!(e instanceof OfflineError) || Date.now() >= deadline) throw e;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}
