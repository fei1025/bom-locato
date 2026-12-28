// Run against a temporary panel, or explicitly pass a disposable, running
// double-sided EDA test panel with --live. This switches its port and stops it.
import { chromium } from "playwright";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { addresses } from "../dist/share.js";
import { startPanel } from "../dist/panel.js";

const out = "test-results/t09";
mkdirSync(out, { recursive: true });
const live = process.argv[2] === "--live";
let browser, panel;
try {
  let host = process.argv[3];
  if (!live) {
    panel = await startPanel({ ip: addresses()[0].address, port: 0 });
    const t = panel.begin("PCB1");
    await panel.publish(t, "site/double-sided.html");
    host = panel.url;
  }
  assert.equal(new URL(host).hostname, "127.0.0.1");
  browser = await chromium.launch({
    channel: process.env.PCBLINK_BROWSER || "chrome",
  });
  const desk = await browser.newPage({
    viewport: { width: 1080, height: 780 },
  });
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  for (const p of [desk, mobile]) {
    p.setDefaultTimeout(6000);
    p.on("pageerror", (e) => errors.push(e.message));
  }
  await desk.goto(host);
  const scan = async () => {
    const qr = desk.locator("#code svg");
    const png = PNG.sync.read(await qr.screenshot());
    const url = jsQR(
      new Uint8ClampedArray(png.data),
      png.width,
      png.height,
    )?.data;
    assert.equal(url, await desk.locator("#open").getAttribute("href"));
    assert.equal(url, await desk.locator("#url").textContent());
    assert.match(new URL(url).pathname, /^\/s\/[0-9a-f]{32}\/$/);
    assert.ok(addresses().some((i) => i.address === new URL(url).hostname));
    return url;
  };
  const url = await scan();
  assert.equal(await desk.locator("#board").textContent(), "PCB1");
  assert.equal(await desk.locator("#pending").textContent(), "7");
  await desk.screenshot({ path: out + "/panel.png" });
  const start = Date.now();
  await mobile.goto(url);
  await mobile.locator(".pcb").first().waitFor();
  const elapsed = Date.now() - start;
  const data = await mobile
    .locator("#payload")
    .evaluate((e) => JSON.parse(e.textContent));
  assert.equal(data.title, "PCB1");
  assert.equal(data.parts.length, 7);
  assert.ok(
    (await desk.locator("#revision").textContent()).includes(data.revision),
  );
  assert.equal(
    await mobile.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  const search = mobile.locator(".search input");
  await search.fill("R2");
  await mobile.locator(".refs button").tap();
  assert.equal(
    await mobile.locator(".component.selected").getAttribute("data-ref"),
    "R2",
  );
  await mobile.screenshot({ path: out + "/mobile.png" });
  console.log("二维码解码与手机模拟触控通过", data.revision, elapsed + " ms");
  await desk.locator("summary").click();
  await desk.locator("#port").fill("");
  await desk.locator("#apply").click();
  await desk.waitForFunction(
    (old) => document.querySelector("#url").textContent !== old,
    url,
  );
  const next = await scan();
  assert.notEqual(new URL(next).port, new URL(url).port);
  await assert.rejects(fetch(url));
  assert.equal((await fetch(next)).status, 200);
  assert.equal(
    (await fetch(new URL(new URL(host).pathname + "state", next))).status,
    404,
  );
  let last = next;
  const other = addresses().find((i) => i.address !== new URL(next).hostname);
  if (!live && other) {
    await desk.selectOption("#ip", other.address);
    await desk.locator("#apply").click();
    await desk.waitForFunction(
      (old) => document.querySelector("#url").textContent !== old,
      next,
    );
    last = await scan();
    assert.equal(new URL(last).hostname, other.address);
    await assert.rejects(fetch(next));
    assert.equal((await fetch(last)).status, 200);
    console.log("网卡切换、二维码重读与原地址关闭通过");
  }
  await desk.locator("#stop").click();
  await desk.locator("#qr").waitFor({ state: "hidden" });
  await assert.rejects(fetch(last));
  await search.fill("R1");
  await mobile.locator(".refs button").tap();
  assert.equal(
    await mobile.locator(".component.selected").getAttribute("data-ref"),
    "R1",
  );
  await mobile.locator('button[title^="取消选中"]').tap();
  await mobile.locator('[data-ref="R1"] polygon').first().tap();
  assert.equal(await mobile.locator(".refs .hit").textContent(), "R1");
  assert.deepEqual(errors, []);
  console.log("端口切换、旧链接失效、停止后新请求失败、原页仍可双向定位通过");
} finally {
  await browser?.close();
  await panel?.close();
}
