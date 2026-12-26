import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: process.env.PCBLINK_BROWSER || "chrome",
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    offline: true,
  });
  const remote = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) remote.push(r.url());
  });
  await page.goto(
    pathToFileURL(resolve(process.argv[2] || "examples/quick/index.html")).href,
  );
  assert.deepEqual(remote, []);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  const n = await page.locator(".row").count();
  for (let i = 0; i < n; i++) {
    const row = page.locator(".row").nth(i);
    await row.tap();
    assert.equal(
      await page.locator("svg:visible g.selected text").textContent(),
      await row.locator("b").textContent(),
    );
  }
  await page.locator("svg:visible g circle").first().tap();
  assert.equal(
    await page.locator("output").textContent(),
    await page.locator(".row.selected b").textContent(),
  );
  const pdf = await page.pdf({ format: "A4", printBackground: true });
  assert.ok(pdf.length > 1000);
  console.log({ positions: n, remote: remote.length, pdfBytes: pdf.length });
} finally {
  await browser.close();
}
