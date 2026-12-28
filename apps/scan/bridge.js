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
  if (!/^[0-9a-f]{32}$/.test(secret))
    throw Error("请从系统托盘复制 32 位配对密钥");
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
      throw Error(
        "无法连接 0.5 版助手。请检查扩展的外部交互权限、托盘助手和端口 49785。",
      );
    }
    const result = await r.json();
    if (result.error) throw Error(result.error);
    return result;
  }
  return async (action = "state", ip = "0", port = 0, body = "{}") => {
    const nonce = random();
    const { challenge, proof, version } = await request("hello/" + nonce);
    if (version !== "0.5.0") throw Error("助手版本不匹配，请更新助手");
    if (proof !== (await sign("pcblink-05:" + nonce + ":" + challenge)))
      throw Error("配对密钥不匹配，请检查托盘中的密钥");
    const path = [action, challenge, lease, ip, port].join("/");
    return request(
      path + "/" + (await sign(path + ":" + (await digest(body)))),
      body,
    );
  };
}
