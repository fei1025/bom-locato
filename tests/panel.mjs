import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import jsQR from "jsqr";
const child = spawn(
  process.execPath,
  ["dist/cli.js", "serve", "examples/quick/index.html", "--lan"],
  { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] },
);
const done = once(child, "exit");
let browser, url;
try {
  let log = "";
  const timer = setTimeout(() => child.kill(), 15000);
  let panel;
  for await (const chunk of child.stdout) {
    log += chunk.toString();
    panel = log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (panel) break;
  }
  clearTimeout(timer);
  assert.ok(panel, "分享面板未启动");
  browser = await chromium.launch({
    channel: process.env.PCBLINK_BROWSER || "chrome",
  });
  const page = await browser.newPage();
  await page.goto(panel);
  url = await page.locator("a").getAttribute("href");
  const png = PNG.sync.read(await page.locator("svg").screenshot());
  const qr = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.equal(qr?.data, url);
  await page.goto(qr.data);
  assert.equal(await page.locator(".row").count(), 8);
  console.log("面板二维码解码、局域网地址加载、8 个模拟位号已验证");
} finally {
  child.kill();
  await done;
  await browser?.close();
}
await assert.rejects(fetch(url));
