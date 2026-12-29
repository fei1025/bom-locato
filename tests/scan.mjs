import { chromium } from "playwright";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, createConnection } from "node:net";
import { once } from "node:events";
import { readFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { bridge, random } from "../apps/scan/bridge.js";

const root = "output/M3/scan/";
const artifacts = "test-results/scan/";
mkdirSync(artifacts, { recursive: true });
const files = unzipSync(readFileSync(root + "PCBLink-Scan.eext"));
const html = strFromU8(files["iframe/scan.html"]);
const exe = readFileSync(root + "PCBLinkHelper.exe");
const host = "http://127.0.0.1:49785/";
const child = spawn(root + "PCBLinkHelper.exe", ["--test"], {
  windowsHide: true,
});
const done = once(child, "exit");
let browser;
try {
  const key = await Promise.race([
    once(child.stdout, "data").then(([b]) => b.toString().trim()),
    done.then(() => {
      throw Error("助手启动失败，请先退出已有助手");
    }),
  ]);
  let last;
  const request = (url, method, body) => {
    if (method === "POST") last = [url, { method, body }];
    return fetch(url, { method, body });
  };
  const api = { sys_ClientUrl: { request } };
  assert.equal((await bridge(api, key, random())()).url, "");
  assert.equal((await fetch(...last)).status, 404, "不允许重放");
  await assert.rejects(bridge(api, random(), random())(), /密钥/);
  assert.equal(
    (await fetch(host + "v1/publish", { method: "POST", body: "{}" })).status,
    404,
  );
  browser = await chromium.launch({
    channel: process.env.PCBLINK_BROWSER || "chrome",
  });
  const panel = await browser.newPage({
    viewport: { width: 780, height: 640 },
  });
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const errors = [];
  for (const p of [panel, mobile]) {
    p.setDefaultTimeout(6000);
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
  }
  await panel.route(host + "preview", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  // Emulate only the EDA interface. The viewer, document, bridge, QR and EXE are real.
  await panel.addInitScript(() => {
    const storage = new Map();
    window.wakes = [];
    window.files = new Map();
    window.installs = [];
    window.eda = {
      sys_Storage: {
        getExtensionUserConfig: (k) => storage.get(k),
        setExtensionUserConfig: (k, v) => !!storage.set(k, v),
        deleteExtensionUserConfig: (k) => storage.delete(k),
      },
      sys_ClientUrl: {
        request: (url, method, body) => fetch(url, { method, body }),
      },
      sys_FileSystem: {
        getEdaPath: async () => "C:\\EDA",
        existsPathInFileSystem: async (p) => window.files.has(p),
        saveFileToFileSystem: async (p, data) => {
          if (window.behavior === "blocked") return false;
          window.files.set(p, data);
          return true;
        },
        readFileFromFileSystem: async (p) =>
          window.behavior === "changed" && p.endsWith(".exe")
            ? new Blob(["changed"])
            : window.files.get(p),
        deleteFileInFileSystem: async (p) => window.files.delete(p),
      },
      sys_Window: {
        open: async (path, target) => {
          if (path === "pcblink-scan://start")
            return window.wakes.push([path, target]);
          if (
            !/^C:\\EDA\\PCBLink-(setup|share|remove)-[a-f0-9]{64}\.exe$/.test(
              path,
            )
          )
            throw Error("unexpected installer");
          window.installs.push(path);
          const n = await window.files.get(path + ".pub").text();
          window.saved = Array.from(
            new Uint8Array(
              await crypto.subtle.digest(
                "SHA-256",
                await window.files.get(path).arrayBuffer(),
              ),
            ),
          );
          let reply = "cancel";
          if (window.behavior === "remove") reply = "removed";
          else if (window.behavior !== "cancel") {
            const algorithm = { name: "RSA-OAEP", hash: "SHA-256" };
            const pub = await crypto.subtle.importKey(
              "jwk",
              {
                kty: "RSA",
                e: "AQAB",
                n: n
                  .replaceAll("+", "-")
                  .replaceAll("/", "_")
                  .replace(/=+$/, ""),
              },
              algorithm,
              false,
              ["encrypt"],
            );
            const data = await crypto.subtle.encrypt(
              algorithm,
              pub,
              new TextEncoder().encode(window.testKey),
            );
            reply = btoa(String.fromCharCode(...new Uint8Array(data)));
          }
          if (window.behavior === "switch")
            window.board.boardId = "another-board";
          window.files.set(path + ".reply", new Blob([reply]));
        },
      },
      sys_IFrame: { openIFrame: () => true },
      dmt_SelectControl: {
        getCurrentDocumentInfo: () => ({
          documentType: 3,
          uuid: board.boardId,
          tabId: "tab",
          parentProjectUuid: "project",
        }),
      },
      dmt_EditorControl: {
        getSplitScreenTree: () => ({
          tabs: [{ tabId: "tab", isUnSaved: window.dirty }],
        }),
      },
      dmt_Pcb: {
        getCurrentPcbInfo: () => ({
          name: board.boardName,
          uuid: board.boardId,
          parentProjectUuid: "project",
        }),
      },
      dmt_Project: {
        getCurrentProjectInfo: () => ({
          uuid: "project",
          friendlyName: board.name,
        }),
      },
      sys_FileManager: {
        getDocumentFile: () => new Blob([new Uint8Array(board.file)]),
      },
      pcb_ManufactureData: {
        getBomFile: () => new Blob([new Uint8Array(board.csv)]),
      },
      pcb_PrimitiveComponent: {
        getAll: () =>
          board.components.map((c) => ({
            getState_Designator: () => c.ref,
            getState_X: () => c.x,
            getState_Y: () => c.y,
            getState_Rotation: () => c.rotation,
            getState_Layer: () => c.layer,
            getState_AddIntoBom: () => c.include,
            getState_Footprint: () => c.footprint,
            getState_OtherProperty: () => ({ DNP: c.dnp }),
          })),
      },
      sys_Message: { showToastMessage: (msg) => (window.warning = msg) },
    };
  });
  await panel.goto(host + "preview");
  await panel.addScriptTag({ content: strFromU8(files["dist/index.js"]) });
  assert.equal(await panel.locator("#secret").count(), 0);
  for (const [behavior, error] of [
    ["blocked", "无法写入"],
    ["changed", "校验失败"],
    ["cancel", "取消"],
    ["mismatch", "密钥不匹配"],
  ]) {
    await panel.evaluate(
      ({ behavior, key }) => {
        window.behavior = behavior;
        window.testKey = key;
      },
      { behavior, key: random() },
    );
    await panel.click("#install");
    await panel.waitForFunction(
      (t) => document.querySelector("#alert").textContent.includes(t),
      error,
    );
    assert.deepEqual(
      await panel.evaluate(() => [
        window.files.size,
        eda.sys_Storage.getExtensionUserConfig("scan.key"),
      ]),
      [0, undefined],
    );
    if (behavior === "changed")
      assert.equal(await panel.evaluate(() => window.installs.length), 0);
  }
  await panel.evaluate((k) => {
    window.testKey = k;
    window.behavior = "ok";
  }, key);
  await panel.evaluate(() => edaEsbuildExportName.setup());
  await panel.waitForFunction(
    () => document.querySelector("#status").textContent === "配对成功",
  );
  assert.deepEqual(
    Buffer.from(await panel.evaluate(() => window.saved)),
    createHash("sha256").update(exe).digest(),
  );
  await panel.screenshot({ path: artifacts + "setup.png" });
  assert.equal(await panel.locator("#qr").isVisible(), false);
  assert.equal(
    await panel.evaluate(() =>
      eda.sys_Storage.getExtensionUserConfig("scan.key"),
    ),
    key,
  );
  const count = await panel.evaluate(() => window.installs.length);
  await panel.evaluate(() => edaEsbuildExportName.setup());
  await panel.waitForFunction(
    () =>
      document.querySelector("#setupTitle").textContent === "本机助手已配对",
  );
  assert.equal(await panel.evaluate(() => window.installs.length), count);
  await panel.evaluate(() => (window.behavior = "remove"));
  await panel.click("#remove");
  await panel.waitForFunction(
    () => document.querySelector("#setupTitle").textContent === "助手已卸载",
  );
  assert.equal(
    await panel.evaluate(() =>
      eda.sys_Storage.getExtensionUserConfig("scan.key"),
    ),
    undefined,
  );
  await panel.evaluate(async () => {
    window.behavior = "switch";
    window.board = {
      name: "switch-test",
      boardId: "before",
      boardName: "before",
    };
    await edaEsbuildExportName.startShare();
  });
  await panel.waitForFunction(() =>
    document.querySelector("#alert").textContent.includes("板面已切换"),
  );
  assert.equal(await panel.locator("#qr").isVisible(), false);
  assert.equal(await panel.evaluate(() => window.files.size), 0);
  await panel.reload();
  await panel.addScriptTag({ content: strFromU8(files["dist/index.js"]) });
  await panel.evaluate((k) => (window.testKey = k), key);
  async function qr() {
    const png = PNG.sync.read(await panel.locator("#code svg").screenshot());
    const url = jsQR(
      new Uint8ClampedArray(png.data),
      png.width,
      png.height,
    )?.data;
    assert.equal(url, await panel.locator("#url").textContent());
    assert.match(new URL(url).pathname, /^\/board\/[a-f0-9]{32}\/$/);
    return url;
  }
  async function assertRevoked(old, current) {
    // A pooled/preconnected TCP socket can survive listener shutdown. Such
    // requests must not return the previous page. New connections must fail.
    const before = new URL(old);
    const sameOrigin = before.origin === new URL(current).origin;
    const response = await fetch(old).catch(() => null);
    if (response || sameOrigin) {
      assert.equal(response?.status, 404, "旧路径必须失效");
      assert.equal(await response.text(), "");
    }
    if (!sameOrigin) {
      const socket = createConnection({
        host: before.hostname,
        port: Number(before.port),
      });
      try {
        await assert.rejects(once(socket, "connect"), { code: "ECONNREFUSED" });
      } finally {
        socket.destroy();
      }
    }
  }
  let url = "";
  for (const name of ["power-board", "mixed-board", "double-sided"]) {
    const data = JSON.parse(
      readFileSync("examples/" + name + "/reference/geometry.json"),
    );
    const expected = JSON.parse(
      readFileSync("examples/" + name + "/expected.json"),
    );
    await panel.evaluate(
      async (board) => {
        window.board = board;
        window.originalBoardId = board.boardId;
        await edaEsbuildExportName.startShare();
      },
      {
        ...data,
        name,
        file: [...readFileSync(root + "fixtures/" + name + ".epro2")],
        csv: [...readFileSync(root + "fixtures/" + name + ".csv")],
      },
    );
    await panel.waitForFunction(
      (name) => document.querySelector("#kind").textContent.includes(name),
      name,
    );
    const old = url;
    url = await qr();
    if (old) await assertRevoked(old, url);
    assert.equal(
      (await fetch(new URL("/v1/hello/" + random(), url))).status,
      404,
    );
    await mobile.goto(url);
    await mobile.locator(".pcb").first().waitFor();
    const payload = await mobile
      .locator("#payload")
      .evaluate((el) => JSON.parse(el.textContent));
    assert.equal(payload.parts.length, expected.parts);
    assert.equal(
      payload.groups.filter((g) => !g.excluded).length,
      expected.groups,
    );
    assert.deepEqual(
      payload.groups.filter((g) => g.excluded).flatMap((g) => g.refs),
      expected.excluded,
    );
    assert.equal(payload.pads.length, expected.pads);
    assert.deepEqual(
      payload.parts
        .filter((p) => p.face === 2)
        .map((p) => p.ref)
        .sort(),
      expected.bottom.sort(),
    );
    console.log("二维码、只读分享、元件与焊盘通过", name, payload.revision);
  }
  assert.deepEqual(
    await panel.evaluate(() => window.wakes),
    Array(1).fill(["pcblink-scan://start", "_blank"]),
  );
  const installs = await panel.evaluate(() => window.installs);
  assert.equal(installs.length, 1);
  assert.match(installs[0], /PCBLink-share-/);
  assert.equal(await panel.evaluate(() => window.files.size), 0);
  const stranger = bridge(api, key, random());
  await stranger("verify");
  await stranger("stop");
  assert.equal((await fetch(url)).status, 200, "其他面板不能终止现有共享");
  await panel.screenshot({ path: artifacts + "qr.png" });
  await mobile.fill(".search input", "R2");
  await mobile.locator(".refs button").tap();
  assert.equal(
    await mobile.locator(".component.selected").getAttribute("data-ref"),
    "R2",
  );
  await mobile.screenshot({ path: artifacts + "mobile.png" });
  await panel.evaluate(async () => {
    window.dirty = true;
    await edaEsbuildExportName.startShare();
  });
  assert.match(await panel.evaluate(() => window.warning), /保存/);
  assert.equal((await fetch(url)).status, 200);
  await panel.locator("#address").click();
  const blocker = createServer();
  blocker.listen(0, new URL(url).hostname);
  await once(blocker, "listening");
  try {
    await panel.fill("#port", String(blocker.address().port));
    await panel.locator("#apply").click();
    await panel.waitForFunction(() =>
      document.querySelector("#alert").textContent.includes("端口"),
    );
    assert.equal(await qr(), url);
    assert.equal((await fetch(url)).status, 200);
  } finally {
    blocker.close();
  }
  await panel.fill("#port", "");
  await panel.locator("#apply").click();
  await panel.waitForFunction(
    (old) => document.querySelector("#url").textContent !== old,
    url,
  );
  const current = await qr();
  assert.notEqual(url, current);
  await assertRevoked(url, current);
  await panel.click("#stop");
  await panel.locator("#qr").waitFor({ state: "hidden" });
  await assert.rejects(fetch(current));
  await mobile.fill(".search input", "R1");
  await mobile.locator(".refs button").tap();
  await mobile.locator('button[title^="取消选中"]').tap();
  await mobile.locator('[data-ref="R1"] polygon').first().tap();
  assert.equal(await mobile.locator(".refs .hit").textContent(), "R1");
  await mobile.locator(".startJob").tap();
  await mobile.locator(".workDialog .go").tap();
  await mobile.locator('[data-ref="R1"] polygon').first().tap();
  await mobile.getByRole("button", { name: "完成 R1", exact: true }).tap();
  assert.match(await mobile.locator(".workProgress").textContent(), /1 \/ 7/);
  console.log("停止共享后已载入的局域网页仍可离线焊接，R1 完成后 1/7");
  await panel.evaluate(async () => {
    window.dirty = false;
    await edaEsbuildExportName.startShare();
  });
  const previous = await qr();
  await panel.evaluate(() => {
    window.board.boardId = "switched";
  });
  await panel.locator("#qr").waitFor({ state: "hidden", timeout: 17000 });
  await assert.rejects(fetch(previous));
  console.log("同一工程切换 PCB，旧版链接自动停止通过");
  await panel.evaluate(() => {
    window.board.boardId = window.originalBoardId;
  });
  if (process.argv.includes("--lease")) {
    await panel.evaluate(async () => {
      window.dirty = false;
      await edaEsbuildExportName.startShare();
    });
    const stale = await qr();
    await panel.close();
    assert.equal((await fetch(stale)).status, 200);
    await new Promise((r) => setTimeout(r, 77500));
    await assert.rejects(fetch(stale));
    console.log("关闭面板后，75 秒失联自动停止通过");
  }
  assert.deepEqual(errors, []);
  console.log(
    "内嵌 EXE、一键发布、拒绝重放、换板、未保存阻断、换端口、停止与手机模拟双向定位通过",
  );
} catch (e) {
  for (const p of browser?.contexts()[0]?.pages() || [])
    console.error(
      (await p.locator("body").innerText())
        .replace(/https?:\/\/\S+/g, "[link]")
        .slice(0, 320),
    );
  throw e;
} finally {
  child.stdin.end();
  await browser?.close();
  await done;
}
