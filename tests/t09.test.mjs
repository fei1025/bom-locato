import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { once } from "node:events";
import { nativeCommand } from "../dist/assistant.js";
import { addresses } from "../dist/share.js";
import { startPanel, validateEndpoint } from "../dist/panel.js";
import { generate } from "../dist/assembly.js";
import { mkdirSync } from "node:fs";

test("原生按钮只接受布尔信号，由 EDA 自行读取当前板，忽略外部数据", async () => {
  const invoke = new Function(
    "eda",
    "__CLI__",
    `return (async()=>{${nativeCommand}})()`,
  );
  let trigger,
    closed = 0;
  const eda = {
    sys_MessageBus: {
      subscribeOncePublic: (t, cb) => {
        trigger = cb;
        return { cancel() {} };
      },
    },
    sys_Message: {
      closeToastMessage: () => closed++,
      showToastMessage: (_msg, _type, _time, _panel, title, callback) => {
        assert.match(title, /启动局域网共享/);
        assert.ok(callback.includes("fresh-test"));
      },
    },
    dmt_SelectControl: {
      getCurrentDocumentInfo: async () => ({
        documentType: 3,
        uuid: "PCB",
        parentProjectUuid: "project",
        tabId: "tab",
      }),
    },
    dmt_Pcb: {
      getCurrentPcbInfo: async () => ({ uuid: "PCB", name: "双面板" }),
    },
  };
  const listen = () => invoke(eda, { args: { topic: "fresh-test" } });
  let p = listen();
  await trigger({ path: "arbitrary", boardId: "other" });
  assert.equal(await p, null);
  p = listen();
  await trigger(true);
  const result = await p;
  assert.equal(result.boardId, "PCB");
  assert.equal(result.projectId, "project");
  assert.equal(closed, 2);
});
test("禁止回环、公网、未配置的网卡和越界端口", () => {
  for (const ip of ["127.0.0.1", "0.0.0.0", "203.0.113.5"])
    assert.throws(() => validateEndpoint({ ip, port: 0 }), /网卡/);
  const ip = addresses()[0]?.address;
  if (ip)
    for (const port of [-1, NaN, 1.2, 65536])
      assert.throws(() => validateEndpoint({ ip, port }), /端口/);
});
test(
  "面板仅本机可管理，旧版保留、固定端口替换、停止取消在途发布",
  { skip: !process.env.PCBLINK_TEST_LAN },
  async (t) => {
    const ip = addresses()[0].address;
    const panel = await startPanel({ ip, port: 0 });
    t.after(() => panel.close());
    const post = (path, body, origin = new URL(panel.url).origin) =>
      fetch(panel.url + path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-pcblink": "host",
          origin,
        },
        body: JSON.stringify(body),
      });
    const out = "test-results/desk";
    mkdirSync(out, { recursive: true });
    const file = await generate(
      "examples/power-board/reference",
      "PCB1",
      "examples/power-board",
      out,
    );
    const url = await panel.publish(panel.begin("PCB1"), file);
    assert.equal(
      panel.state().current.pending,
      panel.state().current.total - 1,
    );
    assert.equal((await post("stop", {}, "https://example.org")).status, 403);
    assert.equal(
      (await fetch(panel.url + "stop", { method: "POST" })).status,
      403,
    );
    assert.equal((await fetch(new URL("/state", panel.url))).status, 404);
    assert.equal((await fetch(new URL("/state", url))).status, 404);
    assert.equal(
      (await post("network", { ip: "127.0.0.1", port: 0 })).status,
      400,
    );
    const busy = createServer();
    busy.listen(0, ip);
    await once(busy, "listening");
    try {
      const fail = await post("network", { ip, port: busy.address().port });
      assert.equal(fail.status, 400);
      assert.match((await fail.json()).error, /端口/);
    } finally {
      busy.close();
    }
    const ticket = panel.begin("失败样例");
    assert.throws(() => panel.begin("重复"), /正在处理/);
    assert.equal((await post("network", { ip, port: 0 })).status, 409);
    await assert.rejects(
      panel.publish(ticket, "examples/quick/index.html"),
      /装配页/,
    );
    assert.equal(panel.state().current.url, url);
    assert.match(panel.state().notice, /未发布/);
    assert.equal((await fetch(url)).status, 200);
    const port = +new URL(url).port;
    const moved = await post("network", { ip, port });
    assert.equal(moved.status, 200);
    const next = (await moved.json()).current.url;
    assert.equal(new URL(next).port, String(port));
    const next2 = await panel.publish(panel.begin("重新发布"), file);
    assert.notEqual(next, next2);
    assert.equal(new URL(next2).port, String(port));
    assert.equal((await fetch(next)).status, 404);
    assert.equal((await fetch(next2)).status, 200);
    const stale = panel.begin("取消");
    await panel.stop();
    assert.equal(await panel.publish(stale, file), undefined);
    assert.equal(panel.state().current, undefined);
    await assert.rejects(fetch(next2));
  },
);
