import { digest } from "./bridge.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const algorithm = { name: "RSA-OAEP", hash: "SHA-256" };

export async function enroll(api, helper, mode, progress, warn) {
  if (!["setup", "share", "remove"].includes(mode)) throw Error("操作无效");
  const fs = api.sys_FileSystem;
  const root = await fs.getEdaPath();
  if (!/^[A-Za-z]:\\/.test(root))
    throw Error("请使用 Windows 版嘉立创 EDA 专业版和本机文档目录");
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    {
      ...algorithm,
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
    },
    false,
    ["encrypt", "decrypt"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", publicKey);
  const modulus = jwk.n.replaceAll("-", "+").replaceAll("_", "/") + "==";
  const id = await digest(mode + ":" + modulus);
  const exe =
    root.replace(/[\\/]+$/, "") + "\\PCBLink-" + mode + "-" + id + ".exe";
  const pub = exe + ".pub",
    reply = exe + ".reply";
  for (const path of [exe, pub, reply]) {
    if (await fs.existsPathInFileSystem(path))
      throw Error("临时文件已存在，请重试");
  }
  const owned = [];
  async function write(path, data) {
    if (
      !(await fs.saveFileToFileSystem(
        path,
        new Blob([data], { type: "application/octet-stream" }),
      ))
    )
      throw Error("无法写入 EDA 文档目录，请检查外部交互权限和目录写入权限");
    owned.push(path);
  }
  try {
    await write(pub, modulus);
    await write(exe, helper);
    const file = await fs.readFileFromFileSystem(exe);
    const check = new Uint8Array(await file.arrayBuffer());
    if (
      check.length !== helper.length ||
      !check.every((v, i) => v === helper[i])
    )
      throw Error("安装包校验失败，已阻止运行");
    progress(
      "请在 Windows 窗口确认" + (mode === "remove" ? "卸载" : "安装或修复"),
    );
    owned.push(reply);
    api.sys_Window.open(exe, "_blank");
    const deadline = Date.now() + 125000;
    while (Date.now() < deadline) {
      await sleep(350);
      if (!(await fs.existsPathInFileSystem(reply))) continue;
      const result = await fs.readFileFromFileSystem(reply).catch(() => null);
      if (!result) continue;
      const text = await result.text();
      if (!text) continue;
      if (text === "cancel") throw Error("操作已取消或确认超时，未共享工程。");
      if (text.startsWith("error:")) throw Error(text.slice(6));
      if (mode === "remove" && text === "removed") return null;
      if (mode === "remove" || !/^[a-zA-Z0-9+/]{342}==$/.test(text))
        throw Error("安装请求无效或已过期，请重新尝试");
      const decoded = await crypto.subtle.decrypt(
        { name: algorithm.name },
        privateKey,
        Uint8Array.from(atob(text), (c) => c.charCodeAt(0)),
      );
      const key = new TextDecoder().decode(decoded);
      if (!/^[0-9a-f]{32}$/.test(key)) throw Error("助手返回的配对信息无效");
      return key;
    }
    throw Error("未等到确认，请检查安装窗口或 Windows 安全提示后重试。");
  } finally {
    // The installer may still be exiting when the response reaches the panel.
    for (const path of owned) {
      for (let i = 0; i < 6; ++i) {
        try {
          if (
            !(await fs.existsPathInFileSystem(path)) ||
            (await fs.deleteFileInFileSystem(path))
          )
            break;
        } catch {
          /* retry a transient file lock */
        }
        if (i === 5) warn(path);
        else await sleep(200);
      }
    }
  }
}
