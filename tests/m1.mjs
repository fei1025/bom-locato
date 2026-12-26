import assert from "node:assert/strict";
import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { generate } from "../dist/assembly.js";
import { scene } from "../dist/engine.js";
import { startShare } from "../dist/share.js";
const [basic, dual] = process.argv.slice(2);
if (!dual)
  throw Error(
    "Usage: node tests/m1.mjs <eprj3-example probe directory> <RA6E2 PCB1 probe directory>",
  );
const browser = await chromium.launch({
  channel: process.env.PCBLINK_BROWSER || "chrome",
});
mkdirSync("test-results", { recursive: true });
try {
  for (const [dir, n, g, pads] of [
    [basic, 12, 3, 25],
    [dual, 35, 20, 175],
  ]) {
    const input = join(dir, "project");
    const path = await generate(dir, "PCB1");
    const api = JSON.parse(readFileSync(join(dir, "geometry.json"), "utf8"));
    const { objects } = scene(input, "PCB1");
    let checked = 0,
      max = 0;
    for (const c of api.components) {
      const o = objects.find(
        (o) => o.kind === "component" && o.title === c.ref,
      );
      assert.equal(Number(o.layerKey), c.layer);
      for (const p of c.pads) {
        const a = api.pads.find((x) => x.id === o.id + p.primitiveId);
        const b = objects.find(
          (x) => x.id === o.id + "::pad:" + p.primitiveId,
        ).bbox;
        assert.equal(p.padNumber, a.number);
        const delta =
          Math.hypot(
            o.node.x + (a.x - c.x) - (b.minX + b.maxX) / 2,
            o.node.y - (a.y - c.y) - (b.minY + b.maxY) / 2,
          ) * 0.0254;
        assert.ok(
          delta < 0.05,
          c.ref + " pad " + a.number + ": " + delta + " mm",
        );
        max = Math.max(max, delta);
        checked++;
      }
    }
    console.log({ checked, maxMm: max });
    const page = await browser.newPage({
      viewport: { width: 1360, height: 850 },
      offline: true,
    });
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url());
    });
    await page.goto(pathToFileURL(path).href);
    const data = await page.evaluate(() =>
      JSON.parse(document.querySelector("#payload").textContent),
    );
    assert.equal(data.parts.length, n);
    assert.equal(data.groups.filter((r) => !r.excluded).length, g);
    assert.equal(data.pads.length, pads);
    assert.equal(data.warnings.length, 0);
    assert.ok(!JSON.stringify(data).includes("libraryUuid"));
    const refs = async () =>
      page
        .locator(".component.selected")
        .evaluateAll((els) => els.map((e) => e.dataset.ref).sort());
    for (const [i, row] of data.groups.entries()) {
      await page.locator("#row-" + i + " .descr").click();
      assert.deepEqual(await refs(), row.refs.slice().sort());
    }
    for (const part of data.parts) {
      await page
        .locator(".refs button")
        .filter({ hasText: new RegExp("^" + part.ref + "$") })
        .click();
      assert.deepEqual(await refs(), [part.ref]);
      await page.locator('button[title^="取消选中"]').click();
      await page.locator('[data-ref="' + part.ref + '"] polygon').click();
      assert.equal(
        await page.locator(".item.chosen").getAttribute("id"),
        "row-" + part.group,
      );
      assert.equal(await page.locator(".refs .hit").textContent(), part.ref);
    }
    console.log("BOM 分组、位号和反选通过", data.groups.length, n);
    if (dir === dual) {
      await page.keyboard.press("Escape");
      await page.locator('[data-mode="0"]').click();
      await page.mouse.move(1, 1);
      await page.screenshot({ path: "test-results/双面.png" });
      const input = page.locator('input[aria-label="搜索"]');
      await input.fill("C14445");
      assert.equal(await page.locator(".item").count(), 1);
      await page.locator(".select select").selectOption("R0402");
      await page.locator(".controls .seg button").last().click();
      assert.equal(await page.locator(".item .refs button").count(), 3);
      await page.locator('[data-ref="R2"] polygon').click();
      await page.getByText("显示对应物料").click();
      assert.equal(await page.locator(".item.chosen .hit").textContent(), "R2");
      const before = await page.locator(".pcb").getAttribute("viewBox");
      await page.locator(".pcb").hover();
      await page.mouse.wheel(0, -160);
      await page.waitForFunction(
        (x) => document.querySelector(".pcb").getAttribute("viewBox") !== x,
        before,
      );
      await page.locator(".layerBtn").click();
      await page.getByText("焊盘编号", { exact: true }).click();
      assert.ok((await page.locator(".pin").count()) > 0);
      await page.getByText("丝印", { exact: true }).click();
      assert.ok(await page.locator(".art > g").nth(6).isHidden());
      await page.locator(".layerBtn").click();
      const dl = page.waitForEvent("download");
      await page.locator(".primary").click();
      const dst = resolve("test-results/download.html");
      await (await dl).saveAs(dst);
      await page.goto(pathToFileURL(dst).href);
      assert.equal(await page.locator(".component").count(), 35);
      const mobile = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const share = await startShare(path);
      try {
        await mobile.goto(share.url);
        await mobile.locator('[data-ref="U1"] polygon').tap();
        assert.equal(await mobile.locator(".hit").textContent(), "U1");
        await mobile.locator("#row-0 .descr").tap();
        assert.equal(await mobile.locator(".component.selected").count(), 3);
        assert.equal(
          await mobile.evaluate(() => document.documentElement.scrollWidth),
          390,
        );
        await mobile.screenshot({ path: "test-results/移动端.png" });
      } finally {
        await mobile.close();
        await share.close();
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
