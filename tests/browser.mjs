import { chromium } from "playwright";
import { startShare } from "../dist/share.js";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const browser = await chromium.launch({
  channel: process.env.PCBLINK_BROWSER || "chrome",
});
try {
  for (const path of process.argv.length > 2
    ? process.argv.slice(2)
    : ["examples/quick/index.html"]) {
    const share = await startShare(resolve(path));
    try {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 800 },
      });
      const errors = [],
        blocked = [];
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
      page.on("console", (m) => {
        if (m.type() === "error") blocked.push(m.text().slice(0, 140));
      });
      await page.goto(share.url);
      await page.waitForTimeout(1800);
      console.log({
        files: share.count,
        warnings: share.warnings,
        errors: errors.slice(0, 4),
        blocked: blocked.slice(0, 4),
        summary: await page.evaluate(() => [
          document.body.innerText.slice(0, 95),
          document.querySelectorAll("canvas").length,
          document.querySelectorAll("tr").length,
        ]),
      });
      if (!process.argv[2]) {
        await page.locator(".row").first().click();
        assert.equal(await page.locator("g.selected text").textContent(), "R1");
        await page.getByRole("button", { name: "背面", exact: true }).click();
        await page.locator("svg:visible text").last().click();
        assert.equal(
          await page.locator("button.selected b").textContent(),
          "C1",
        );
      }
      if (process.argv[2]) {
        assert.ok((await page.locator("tr").count()) > 1);
        assert.ok((await page.locator("canvas").count()) > 0);
        const canvas = page.locator("canvas").first();
        const before = await canvas.screenshot();
        await page.locator("tr").nth(2).locator("td").nth(1).click();
        await page.waitForTimeout(550);
        assert.ok(
          !before.equals(await canvas.screenshot()),
          "选择物料后未观察到画布变化",
        );
        console.log("点击物料行后画布变化已验证");
      }
      assert.equal(errors.length, 0);
      await page.close();
    } finally {
      await share.close();
    }
  }
} finally {
  await browser.close();
}
