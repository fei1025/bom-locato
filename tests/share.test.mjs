import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { snapshot, startShare, addresses } from "../dist/share.js";
import { preview } from "../dist/preview.js";
const sample = "examples/quick/index.html";

test("只开放指定文件，快照保持不变，端口冲突可识别，停止后断开", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pcblink-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const input = join(dir, "装配图.html");
  const html =
    '<script src="app.js"></script><img src="a.png"><link href="https://example.net/test.css">';
  await writeFile(input, html);
  await writeFile(join(dir, "app.js"), "ok");
  await writeFile(join(dir, "other.js"), "private");
  const s = await startShare(input, { asset: ["app.js"] });
  try {
    assert.equal(s.warnings.length, 2);
    assert.equal(s.count, 2);
    await writeFile(input, "modified");
    assert.equal(await (await fetch(s.url)).text(), html);
    assert.equal(await (await fetch(s.url + "app.js")).text(), "ok");
    for (const name of [
      "other.js",
      "../",
      "%2e%2e/other.js",
      "/",
      "/status",
      "/api",
      "%2e%2e%2Fother.js",
    ])
      assert.equal((await fetch(new URL(name, s.url))).status, 404);
    assert.equal((await fetch(s.url, { method: "POST" })).status, 404);
    await assert.rejects(startShare(sample, { port: +new URL(s.url).port }), {
      code: "EADDRINUSE",
    });
  } finally {
    await s.close();
  }
  await assert.rejects(fetch(s.url));
});
test("拒绝越界、私有类型和非 HTML", async () => {
  for (const asset of [
    "../a.js",
    "a.eprj3",
    "C:/a.js",
    "/a.js",
    "c/.hidden/a.js",
  ])
    await assert.rejects(snapshot(sample, [asset]));
  await assert.rejects(snapshot("package.json"));
});
test("未显式开启时不允许指定网卡", async () => {
  await assert.rejects(startShare(sample, { ip: "192.168.0.1" }));
});
test(
  "公开模拟页经本机 LAN 地址回读，结束即关闭",
  { skip: !process.env.PCBLINK_TEST_LAN },
  async () => {
    const share = await startShare(sample, { lan: true });
    try {
      assert.equal(new URL(share.url).hostname, addresses()[0].address);
      assert.match(await (await fetch(share.url)).text(), /PCBLink/);
    } finally {
      await share.close();
    }
  },
);
test("物料文本转义，拒绝缺失坐标", () => {
  const component = {
    x: 1,
    y: 0,
    layer: 2,
    ref: "</text><script>bad()</script>",
  };
  assert.ok(!preview([component], "test").includes(component.ref));
  assert.throws(() => preview([{ ...component, x: null }], "test"));
});
