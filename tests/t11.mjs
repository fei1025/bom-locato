import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const b = await chromium.launch({
  channel: process.env.PCBLINK_BROWSER || "chrome",
});
try {
  const html = readFileSync("site/double-sided.html", "utf8");
  const ctx = await b.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  let source = html;
  const requests = [];
  await ctx.route("**/*", (r) => {
    if (r.request().resourceType() === "document")
      return r.fulfill({ contentType: "text/html", body: source });
    requests.push(r.request().url());
    return r.abort();
  });
  let p = await ctx.newPage();
  p.setDefaultTimeout(3000);
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const open = async (path = "a") => {
    await p.goto("http://localhost:9876/" + path);
    await click("开始焊接");
  };
  const count = async (n) =>
    assert.ok(
      (await p.locator(".workProgress").innerText()).includes(n + " / 7"),
    );
  await open();
  await click("进入焊接");
  await p.locator('[data-ref="R1"] polygon').first().tap();
  await click("完成 R1");
  await count(1);
  await click("复查");
  const file = p.waitForEvent("download");
  await click("导出进度 JSON");
  const data = JSON.parse(readFileSync(await (await file).path(), "utf8"));

  await p.close();
  p = await ctx.newPage();
  p.setDefaultTimeout(3500);
  await p.goto("http://localhost:9877/a");
  await click("开始焊接");
  await click("进入焊接");
  await count(0);
  await open("b");
  await click("继续焊接");
  await count(1);
  await click("复查");
  await click("换板 / 导入");
  await p.getByLabel("实物板编号").fill("002");
  await click("进入焊接");
  await count(0);
  await p.reload();
  await click("开始焊接");
  await click("#001");
  const upload = async (obj) =>
    p.locator("input[type=file]").setInputFiles({
      name: "progress.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(obj)),
    });
  for (const change of [
    { board: "002" },
    { design: "other" },
    { version: "old" },
    { states: data.states.slice(1) },
    { states: data.states.map(() => data.states[0]) },
  ]) {
    await upload({ ...data, ...change });
    await p.locator("[role=alert]").waitFor();
    assert.equal(await p.evaluate(() => localStorage.length), 2);
    await p.getByLabel("实物板编号").fill("001");
  }
  await click("继续焊接");
  await count(1);

  await click("退出焊接");
  await p.setViewportSize({ width: 1366, height: 900 });
  const offline = p.waitForEvent("download");
  await p.locator('[title="另存交互式 HTML"]').click();
  const pageText = readFileSync(await (await offline).path(), "utf8");
  assert.ok(!pageText.includes(JSON.stringify(data.states)));
  await p.evaluate(() => localStorage.clear());
  await open();
  p.once("dialog", (d) => d.accept());
  await upload(data);
  await count(1);
  source = html.replace(data.version, "a".repeat(64));
  await open();
  await p.getByText(/其他版本的记录/).waitFor();
  await click("进入焊接");
  await count(0);
  await p.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw Error();
    };
  });
  await open();
  await click("继续焊接");
  await p.getByText("仅本次有效", { exact: true }).waitFor();
  await p.locator('[data-ref="R1"] polygon').first().tap();
  await click("完成 R1");
  await count(1);
  assert.deepEqual(
    requests.filter((s) => !s.endsWith("favicon.ico")),
    [],
  );
  console.log(
    "随机路径续焊、多板隔离、错误备份保护、导出恢复、改版隔离及写入失败通过",
  );
} finally {
  await b.close();
}
