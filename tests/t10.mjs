import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const b = await chromium.launch({
  channel: process.env.PCBLINK_BROWSER || "chrome",
});
const out = "test-results/t10";
mkdirSync(out, { recursive: true });
try {
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    offline: true,
  });
  const errors = [];

  p.on("pageerror", (e) => {
    console.log(e.message.slice(0, 240));
    errors.push(e.message);
  });
  p.setDefaultTimeout(4000);
  const el = (s) => p.locator(s);
  const tap = async (s) => el(s).tap();
  const button = async (text) =>
    p.getByRole("button", { name: text, exact: true }).tap();
  const count = async (value) =>
    assert.ok(
      (await el(".workProgress").textContent()).includes(value),
      await el(".workProgress").textContent(),
    );
  const file = (n) => pathToFileURL(resolve("site/" + n + ".html")).href;
  async function start(name) {
    if (name) await p.goto(file(name));
    await tap(".startJob");
    assert.equal(await el(".workDialog input").inputValue(), "001");
    await button("进入焊接");
  }
  async function openQueue(q = "") {
    await tap(".workNav button:first-child");
    await el(".workDialog input").fill(q);
  }
  async function layout(width, height) {
    await p.setViewportSize({ width, height });
    const failures = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          ".workActions button,.workNav button,.workHead button,.pinStrip button",
        ),
      ]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return (
            r.bottom > innerHeight + 1 ||
            r.right > innerWidth + 1 ||
            r.width < 43.9 ||
            r.height < 43.9
          );
        })
        .map((e) => e.outerHTML.slice(0, 100)),
    );
    assert.deepEqual(failures, []);
  }
  await start("double-sided");
  await count("0 / 7");
  await tap('[data-ref="R1"] polygon');
  await count("0 / 7");
  assert.match(await el(".workBody").innerText(), /背面同料 1/);
  const view = await el(".pcb").getAttribute("viewBox");
  const cdp = await p.context().newCDPSession(p);
  const touch = (type, pts) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: pts.map(([x, y], id) => ({ id, x, y })),
    });
  await touch("touchStart", [
    [160, 260],
    [220, 260],
  ]);
  await touch("touchMove", [
    [120, 260],
    [260, 260],
  ]);
  // Allow Chrome to process the gesture before lifting the simulated fingers.
  await p.waitForTimeout(160);
  await touch("touchEnd", []);
  await p.waitForTimeout(160);
  assert.notEqual(await el(".pcb").getAttribute("viewBox"), view);
  await touch("touchStart", [[125, 250]]);
  await touch("touchMove", [[160, 270]]);
  // Allow Chrome to process the gesture before lifting the simulated fingers.
  await p.waitForTimeout(160);
  await touch("touchEnd", []);
  await p.waitForTimeout(160);
  const position = await el(".pcb").getAttribute("viewBox");
  await layout(844, 390);
  await count("0 / 7");
  await button("完成 R1");
  await count("1 / 7");
  assert.equal(await el('[data-ref="R1"].soldered').count(), 1);
  await tap(".faceSwitch");
  await button("关闭对话框");
  assert.equal(await el(".pcb").getAttribute("data-face"), "1");
  await tap(".faceSwitch");
  await button("已翻到背面");
  await layout(390, 844);
  await count("1 / 7");
  assert.equal(await el('[data-ref="R2"].soldered').count(), 0);
  await tap('[data-ref="R2"] polygon');
  await p.screenshot({ path: out + "/back.png" });
  await button("撤销");
  await button("已翻到正面");
  await count("0 / 7");
  assert.equal(await el(".selected").getAttribute("data-ref"), "R1");
  assert.equal(await el(".pcb").getAttribute("viewBox"), position);
  await button("退出焊接");
  await button("继续焊接");
  assert.equal(await el(".pcb").getAttribute("viewBox"), position);
  await count("0 / 7");
  assert.equal(await el(".selected").getAttribute("data-ref"), "R1");
  console.log("双面板 · 缩放、拖动、旋转、跨面隔离、确认翻面、撤销和继续通过");

  await start("mixed-board");
  for (const [w, h] of [
    [320, 568],
    [568, 320],
    [390, 844],
    [844, 390],
    [1280, 800],
  ])
    await layout(w, h);
  await layout(390, 844);
  await openQueue("10k");
  assert.equal(await el(".workList button").count(), 2);
  await el(".workList button").filter({ hasText: "R0603" }).tap();
  assert.equal(await el(".selected").count(), 2);
  await p.screenshot({ path: out + "/group.png" });
  await tap(".workPrimary button:nth-child(2)");
  assert.equal(await el(".workDialog strong").last().innerText(), "R1、R2");
  await button("关闭对话框");
  await count("0 / 9");
  await tap(".workPrimary button:nth-child(2)");
  await button("确认完成 2 件");
  await count("2 / 9");
  assert.equal(await el(".partTitle b").innerText(), "R0402");
  await button("撤销");
  await count("0 / 9");
  await button("R1");
  assert.equal(await el(".selected").count(), 1);
  await button("缺料");
  assert.equal(await el(".workPrimary button").count(), 1);
  await button("完成 R2");
  await count("1 / 9");
  await button("跳过");
  await count("1 / 9");
  await button("复查");
  assert.equal(await el(".workList button").count(), 8);
  await el(".workList button").filter({ hasText: "缺料" }).tap();
  await button("恢复待装 R1");
  await count("1 / 9");
  await openQueue("C2");
  await tap(".workList button");
  assert.equal(await el(".workPrimary button").count(), 1);
  await button("完成 C2");
  await count("2 / 9");
  await button("清除筛选并继续");
  assert.equal(await el(".soldered").count(), 2);
  await layout(844, 390);
  await el(".workPrimary .go:enabled").waitFor();
  await p.screenshot({ path: out + "/landscape.png" });
  await tap('[data-ref="R2"] polygon');
  await button("恢复待装 R2");
  await count("1 / 9");
  await button("撤销");
  await count("2 / 9");
  await button("上一组");
  await count("2 / 9");
  console.log(
    "混装板 · 独立封装、整组确认、缺料、跳过、恢复、筛选、横竖屏布局通过",
  );

  await start("power-board");
  await count("0 / 6");
  await openQueue("C2");
  assert.equal(await el(".workList button").count(), 0);
  await el(".workDialog").getByRole("button", { name: "清除筛选" }).tap();
  await button("关闭对话框");
  await el(".workPrimary .go").evaluate((e) => {
    e.click();
    e.click();
  });
  await count("1 / 6");
  for (let i = 2; i <= 6; i++) {
    await tap(".workPrimary .go");
    await count(i + " / 6");
  }
  assert.match(await el(".workBody").innerText(), /全部完成/);
  await button("撤销");
  await count("5 / 6");
  console.log("电源板 · DNP 排除、双击防误记、逐件前进及完工撤销通过");

  // One physical part with an ambiguous BOM flag, all other parts explicitly DNP.
  const html = readFileSync("site/power-board.html", "utf8");
  const page = html.replace(/(id="payload">)([^<]+)/, (_, head, payload) => {
    const data = JSON.parse(payload);
    for (const item of data.parts) item.dnp = item.ref !== "C2";
    return head + JSON.stringify(data).replaceAll("<", "\\u003c");
  });
  await p.goto("about:blank");
  await p.setContent(page);
  await start();
  await count("0 / 0");
  assert.match(await el(".workBody").innerText(), /无待装元件/);
  await button("复查");
  await tap(".workList button");
  await button("确认不装");
  await count("0 / 0");
  await button("撤销");
  await button("确认应装 C2");
  await count("0 / 1");
  await button("完成 C2");
  await count("1 / 1");
  assert.deepEqual(errors, []);
  console.log("零分母、待核对件手工确认及计数通过");
} finally {
  await b.close();
}
