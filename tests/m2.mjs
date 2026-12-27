import { chromium } from "playwright";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { startShare } from "../dist/share.js";
import { sheet } from "../dist/sheet.js";
const out = resolve("test-results/m2");
mkdirSync(out, { recursive: true });
const file = (p) => pathToFileURL(resolve(p)).href;
const browser = await chromium.launch({
  channel: process.env.PCBLINK_BROWSER || "chrome",
});
const run = (...args) =>
  execFileSync(process.execPath, ["dist/cli.js", "export", ...args], {
    encoding: "utf8",
    stdio: "pipe",
  });
const report = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    offline: true,
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  page.setDefaultTimeout(5000);
  await page.goto(file("site/index.html"));
  assert.equal(await page.locator("nav a").count(), 3);
  await page.screenshot({ path: out + "/gallery.png" });
  for (const n of ["power-board", "mixed-board", "double-sided"]) {
    const read = (f) =>
      JSON.parse(readFileSync("examples/" + n + "/" + f + ".json"));
    const goal = read("expected"),
      { components, pads } = read("reference/geometry");
    const html = "site/" + n + ".html";
    await page.goto(file(html));
    const d = await page.evaluate(() =>
      JSON.parse(document.querySelector("#payload").textContent),
    );
    assert.equal(d.name, n);
    assert.equal(d.parts.length, goal.parts);
    assert.equal(d.groups.filter((g) => !g.excluded).length, goal.groups);
    assert.equal(d.pads.length, goal.pads);
    assert.deepEqual(
      d.parts
        .filter((p) => p.face === 2)
        .map((p) => p.ref)
        .sort(),
      goal.bottom.sort(),
    );
    assert.deepEqual(
      d.groups.filter((g) => g.excluded).flatMap((g) => g.refs),
      goal.excluded,
    );
    assert.deepEqual(
      d.parts.filter((p) => p.dnp).map((p) => p.ref),
      goal.dnp,
    );
    assert.deepEqual(
      d.groups
        .filter((g) => !g.excluded)
        .map(({ refs, quantity, pkg, model, value }) => ({
          refs,
          quantity,
          pkg,
          model,
          value,
        })),
      goal.rows,
    );
    const available = [...d.pads];
    let maxPadErrorMM = 0;
    for (const p of pads) {
      const delta = (b) =>
        Math.hypot((b.minX + b.maxX) / 2 - p.x, (b.minY + b.maxY) / 2 + p.y) *
        0.0254;
      const i = available.findIndex(
        (a) => a.layer === p.layer && a.num === p.number && delta(a.box) < 0.05,
      );
      assert.ok(i >= 0, JSON.stringify(p));
      maxPadErrorMM = Math.max(
        maxPadErrorMM,
        delta(available.splice(i, 1)[0].box),
      );
    }
    assert.equal(available.length, 0);
    const [ref, x, y] = goal.keyPad;
    const b = d.pads.find((p) => p.ref === ref && p.num === "1").box;
    const deviation =
      Math.hypot((b.minX + b.maxX) / 2 - x, (b.minY + b.maxY) / 2 + y) * 0.0254;
    assert.ok(deviation < 0.05, ref + " 1 脚位置错误 " + deviation);
    for (const part of d.parts) {
      const c = components.find((c) => c.ref === part.ref);
      assert.equal(part.face, c.layer);
      assert.equal((part.angle + 360) % 360, (c.rotation + 360) % 360);
      assert.ok(Math.hypot(c.x - part.x, c.y + part.y) * 0.0254 < 0.05);
    }
    for (const [i, row] of d.groups.entries()) {
      await page.locator("#row-" + i + " .descr").click();
      assert.deepEqual(
        await page
          .locator(".component.selected")
          .evaluateAll((nodes) => nodes.map((el) => el.dataset.ref).sort()),
        row.refs.slice().sort(),
      );
    }
    for (const part of d.parts) {
      await page
        .locator(".refs button")
        .filter({ hasText: new RegExp("^" + part.ref + "$") })
        .click();
      assert.equal(
        await page.locator(".component.selected").getAttribute("data-ref"),
        part.ref,
      );
      await page.locator('button[title^="取消选中"]').click();
      await page.locator('[data-ref="' + part.ref + '"] polygon').click();
      assert.equal(await page.locator(".refs .hit").textContent(), part.ref);
    }
    const query = page.locator(".search input");
    await query.fill("r2");
    assert.deepEqual(await page.locator(".refs button").allTextContents(), [
      "R2",
    ]);
    await query.fill("demo-");
    assert.deepEqual(await page.locator(".refs button").allTextContents(), [
      "U1",
    ]);
    await query.fill("10k");
    await page.locator(".select select").selectOption("R0603");
    assert.equal(await page.locator(".item").count(), 1);
    assert.equal(await page.locator(".refs button").count(), 2);
    if (goal.bottom.length) {
      await page.locator(".controls .seg button").last().click();
      assert.deepEqual(await page.locator(".refs button").allTextContents(), [
        "R2",
      ]);
    }
    await page.locator(".controls .reset").click();
    assert.equal(await page.locator(".refs button").count(), goal.parts);
    const i = d.groups.findIndex((g) => g.refs.includes(goal.selection[0]));
    await page.locator("#row-" + i + " .descr").click();
    if (goal.bottom.length) {
      for (const face of [1, 2, 0])
        await page.locator('[data-mode="' + face + '"]').click();
      assert.equal(await page.locator(".component.selected").count(), 2);
    }
    await page.locator(".exportBtn").click();
    const getFile = async (name, target) => {
      const download = page.waitForEvent("download", { timeout: 30000 });
      await page.getByRole("button", { name, exact: true }).click();
      await (await download).saveAs(out + "/" + target);
    };
    await page.locator('[aria-label="导出板面"]').selectOption("1");
    await getFile("保存 SVG", n + ".svg");
    const svg = readFileSync(out + "/" + n + ".svg", "utf8");
    assert.match(svg, /50 mm/);
    assert.ok(svg.includes(goal.selection[0]));
    assert.equal(
      await page.evaluate(
        (s) =>
          new DOMParser()
            .parseFromString(s, "image/svg+xml")
            .querySelectorAll("parsererror").length,
        svg,
      ),
      0,
    );
    await page.locator(".exportBtn").click();
    await page.locator('[aria-label="导出板面"]').selectOption("0");
    await getFile("保存 PDF", n + "-web.pdf");
    assert.ok(readFileSync(out + "/" + n + "-web.pdf").length > 60000);
    const refs = goal.selection.join(",");
    run(
      html,
      "--out",
      out + "/" + n + ".pdf",
      "--side",
      "both",
      "--refs",
      refs,
      "--force",
    );
    run(
      html,
      "--out",
      out + "/" + n + "-real.svg",
      "--scale",
      "actual",
      "--side",
      "both",
      "--force",
    );
    const real = readFileSync(out + "/" + n + "-real-top.svg", "utf8");
    assert.ok(real.includes("scale(0.0254)") && real.includes("1:1"));
    assert.ok(
      readFileSync(out + "/" + n + "-real-bottom.svg", "utf8").includes(
        "scale(-1 1)",
      ),
    );
    assert.throws(
      () => run(html, "--out", out + "/" + n + ".pdf"),
      /目标文件已存在/,
    );
    assert.throws(
      () => run(html, "--out", out + "/bad.svg", "--refs", "R9999"),
      /位号不存在/,
    );
    assert.throws(
      () =>
        sheet(
          { ...d, bounds: [0, 0, 20000, 20000] },
          { face: 1, paper: "A4", scale: "actual", refs: [] },
        ),
      /超出/,
    );
    await getFile("保存离线版", n + ".html");
    await page.goto(file(out + "/" + n + ".html"));
    assert.equal(await page.locator(".item").count(), d.groups.length);
    await page.screenshot({ path: out + "/" + n + ".png" });
    const fresh = await browser.newPage({ offline: true });
    fresh.on("request", (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url());
    });
    await fresh.goto(file(out + "/" + n + ".html"));
    await fresh.locator(".search input").fill("demo-");
    await fresh.locator(".item .descr").click();
    assert.equal(
      await fresh.locator(".component.selected").getAttribute("data-ref"),
      "U1",
    );
    await fresh.locator('[data-ref="U1"] polygon').click();
    assert.equal(await fresh.locator(".refs .hit").textContent(), "U1");
    await fresh.close();
    const share = await startShare(html, {
      lan: process.env.PCBLINK_TEST_LAN === "1",
    });
    try {
      const mobile = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      await mobile.goto(share.url);
      await mobile.locator("#row-" + i + " .descr").tap();
      assert.equal(await mobile.locator(".component.selected").count(), 2);
      await mobile
        .locator('[data-ref="' + goal.selection[0] + '"] polygon')
        .tap();
      assert.equal(
        await mobile.locator(".refs .hit").textContent(),
        goal.selection[0],
      );
      assert.equal(
        await mobile.evaluate(() => document.documentElement.scrollWidth),
        390,
      );
      await mobile.screenshot({ path: out + "/" + n + "-phone.png" });
      await mobile.locator(".search input").fill("r2");
      assert.deepEqual(await mobile.locator(".refs button").allTextContents(), [
        "R2",
      ]);
      await mobile.locator(".controls .reset").tap();
      const svg = mobile.locator(".pcb").first();
      const box = await svg.boundingBox();
      const before = await svg.getAttribute("viewBox");
      const cdp = await mobile.context().newCDPSession(mobile);
      const pinch = (type, radius) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: radius
            ? [-1, 1].map((dir, id) => ({
                x: box.x + box.width / 2 + dir * radius,
                y: box.y + box.height / 2,
                id,
              }))
            : [],
        });
      await pinch("touchStart", 25);
      await pinch("touchMove", 56);
      await pinch("touchEnd", 0);
      assert.ok(
        Number((await svg.getAttribute("viewBox")).split(" ")[2]) <
          Number(before.split(" ")[2]),
      );
      await mobile.close();
    } finally {
      await share.close();
    }
    report.push({
      name: n,
      positions: d.parts.length,
      pads: d.pads.length,
      maxPadErrorMM,
      firstPadErrorMM: deviation,
    });
    console.log("通过", report.at(-1));
  }
  assert.deepEqual(errors, []);
  writeFileSync(out + "/results.json", JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
