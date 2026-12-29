import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { startShare } from "../dist/share.js";

const out = "test-results/t12";
mkdirSync(out, { recursive: true });
const record = process.argv.includes("--record");
const size = { width: 1280, height: 648 };
const browser = await chromium.launch({
  channel: process.env.PCBLINK_BROWSER || "chrome",
});
const share = await startShare("site/double-sided.html");

// Compare the same export settings in a clean profile and a profile with progress.
async function exportHashes(page) {
  const download = async (button) => {
    const event = page.waitForEvent("download", { timeout: 15000 });
    await button.click();
    const bytes = readFileSync(await (await event).path());
    assert.ok(bytes.length > 1024);
    return createHash("sha256").update(bytes).digest("hex");
  };
  const hashes = [await download(page.locator('[title="另存交互式 HTML"]'))];
  for (const type of ["SVG", "PDF"]) {
    await page.locator(".exportBtn").click();
    await page
      .locator('[aria-label="导出板面"]')
      .selectOption(type === "PDF" ? "0" : "1");
    hashes.push(
      await download(page.getByRole("button", { name: "保存 " + type })),
    );
  }
  return hashes;
}
let stopped = false;
const cues = [];
const time = (ms) => new Date(ms).toISOString().slice(11, 23).replace(".", ",");
try {
  const ctx = await browser.newContext({
    viewport: size,
    hasTouch: true,
    ...(record ? { recordVideo: { dir: out, size } } : {}),
  });
  const p = await ctx.newPage();
  const requests = [];
  ctx.on("request", (r) => {
    if (r.url().startsWith("http"))
      requests.push([r.method(), r.url(), r.resourceType()]);
  });
  const video = p.video();
  const start = Date.now();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(5000);
  const el = (s) => p.locator(s);
  const tap = async (name) =>
    p.getByRole("button", { name, exact: true }).tap();
  const count = async (n) =>
    assert.ok((await el(".workProgress").innerText()).includes(n + " / 7"));
  async function caption(text, ms = 2850) {
    if (!record) return;
    cues.push({ start: Date.now() - start, text });
    await p.waitForTimeout(ms);
  }
  const review = async () => {
    await tap("复查");
    await tap("换板 / 导入");
  };
  const resume = async () => el(".workDialog .go").tap();
  const open = async () => {
    const r = await p.goto(share.url);
    assert.equal(r.status(), 200);
    await el(".startJob").waitFor();
  };
  await open();
  await caption(
    "PCBLink  0.9.0    /    双面板续焊演示    ·    Chrome 触控模拟",
    3200,
  );
  await el('[data-ref="U2"] polygon').tap();
  assert.equal((await el(".refs .hit").innerText()).trim(), "U2");
  await caption("点背面的 U2，物料表同步选中对应位号。");
  await tap("开始焊接");
  assert.equal(await p.getByLabel("实物板编号").inputValue(), "001");
  await caption("给第一块实物板编号 001，从正面开始。");
  await tap("进入焊接");
  await count(0);
  await el('[data-ref="R1"] polygon').tap();
  await caption("R1 和 R2 同料。先只选正面的 R1，已焊数仍为 0。");
  await tap("完成 R1");
  await count(1);
  await caption("点「完成 R1」，进度变成 1 / 7。顶部显示本机保存状态。");
  await p.reload();
  await tap("开始焊接");
  await caption("刷新后选择原编号 001，点「继续焊接」。");
  await resume();
  await count(1);
  assert.equal(await el('[data-ref="R1"].soldered').count(), 1);
  await el(".faceSwitch").tap();
  await caption("先翻转实物，再确认切换到背面。");
  await tap("已翻到背面");
  await el('[data-ref="R2"] polygon').tap();
  await count(1);
  await el(".workPrimary .go").filter({ hasText: "完成 R2" }).waitFor();
  await caption("背面按镜像显示。R2 仍待装，与正面的 R1 独立。");
  await tap("缺料");
  await tap("复查");
  const missing = el(".workList button").filter({ hasText: "缺料" });
  assert.match(await missing.innerText(), /R2/);
  await count(1);
  await caption("把 R2 标为缺料。它仍在复查清单里，不计入已焊。");
  await missing.tap();
  await caption("补料后，从复查清单定位到 R2，点「恢复待装」。");
  await tap("恢复待装 R2");
  await tap("完成 R2");
  await count(2);
  await caption("确认补焊 R2，已焊数变成 2。");
  await tap("撤销");
  await count(1);
  await caption("误点完成时可以撤销。现在 R2 又回到了待装队列。");
  await review();
  await tap("新建实物板");
  await p.getByLabel("实物板编号").fill("002");
  await caption("同一设计的第二块实物板，使用新编号 002。");
  await tap("进入焊接");
  await count(0);
  await caption("002 从 0 / 7 开始。换板前先核对编号和板面。");
  await review();
  await tap("#001");
  await caption("回到 001，选择「继续焊接」。");
  await resume();
  await count(1);
  assert.equal(await el(".pcb").getAttribute("data-face"), "2");
  await caption("001 恢复到背面，进度仍是 1 / 7。");
  await tap("复查");
  const download = p.waitForEvent("download");
  await tap("导出进度 JSON");
  await (await download).saveAs(out + "/demo-001.json");
  await caption("换手机或端口前，先从复查窗口导出 JSON 备份。", 3400);
  await tap("关闭对话框");
  if (!record) {
    const independent = await browser.newPage({ viewport: size });
    await independent.goto(share.url);
    assert.equal(await independent.evaluate(() => localStorage.length), 0);
    const expected = await exportHashes(independent);
    await independent.close();
    const second = await ctx.newPage();
    await second.goto(share.url);
    assert.ok(await second.evaluate(() => localStorage.length > 0));
    assert.deepEqual(await exportHashes(second), expected);
    await second.close();
    console.log("独立浏览器上下文无自动同步，HTML、SVG 和 PDF 的文件摘要一致");
  }
  assert.ok(requests.length >= 2);
  for (const req of requests)
    assert.deepEqual(req, ["GET", share.url, "document"]);
  await share.close();
  stopped = true;
  await assert.rejects(
    fetch(share.url, { signal: AbortSignal.timeout(3000) }),
    (e) => e.cause?.code === "ECONNREFUSED",
  );
  await tap("完成 R2");
  await count(2);
  await caption("停止共享后，旧链接已失效。已打开的页面仍可操作。", 3500);
  await caption(
    "PCBLink    /    #嘉立创EDA AI生态热身赛    ·    示例数据，非真机录像",
    2800,
  );
  assert.deepEqual(errors, []);
  const end = Date.now() - start;
  await ctx.close();
  if (record) {
    await video.saveAs(out + "/demo.webm");
    writeFileSync(
      out + "/demo.srt",
      cues
        .map((c, i) =>
          [
            i + 1,
            time(c.start) + " --> " + time(cues[i + 1]?.start ?? end),
            c.text,
            "",
          ].join("\n"),
        )
        .join("\n"),
    );
  }
  console.log(
    "D · 001 正面 R1、刷新续焊、背面 R2 缺料与补料、撤销、002 隔离、返回 001、备份和停止后继续通过",
  );
} finally {
  if (!stopped) await share.close();
  await browser.close();
}
