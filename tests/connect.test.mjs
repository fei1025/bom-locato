import { test } from "node:test";
import assert from "node:assert/strict";
import { realpathSync, readFileSync } from "node:fs";
import {
  bindSession,
  assertCurrent,
  verifySaved,
  diskStamp,
  waitForClick,
  acknowledge,
} from "../dist/connect.js";
import { generateLocal } from "../apps/extension/index.js";

const path = realpathSync.native("examples/double-sided/double-sided.eprj3");
const visible = {
  sessionId: "selected",
  headless: false,
  status: "alive",
  path,
};
test("仅单个匹配的可见会话可自动连接，不回退到第一个窗口", () => {
  const sessions = [
    { ...visible, sessionId: "hidden", headless: true },
    { ...visible, sessionId: "closed", status: "closed" },
    visible,
  ];
  assert.equal(bindSession(sessions, path), "selected");
  const manual = [
    { ...visible, path: null },
    { ...visible, path: null, sessionId: "other" },
  ];
  assert.equal(
    bindSession(manual, path, undefined, (id) => id === "selected"),
    "selected",
  );
  assert.throws(
    () => bindSession(manual, path, undefined, () => true),
    /session/,
  );
  assert.throws(() => bindSession(sessions, path, "hidden"), /session/);
  assert.throws(() => bindSession([...sessions, visible], path), /session/);
  assert.throws(
    () => bindSession([{ ...visible, path: null }], path),
    /session/,
  );
  assert.equal(
    bindSession([{ ...visible, path: null }], path, "selected"),
    "selected",
  );
});
test("读取期间禁止按同名工程或板面替代原始 UUID", () => {
  const click = {
    projectId: "project",
    boardId: "board",
    boardName: "PCB1",
    tabId: "tab",
  };
  for (const key of Object.keys(click))
    assert.throws(
      () => assertCurrent(click, { ...click, [key]: "other" }),
      /切换/,
    );
  assert.doesNotThrow(() => assertCurrent(click, { ...click }));
  assert.notEqual(
    diskStamp(path),
    diskStamp("examples/mixed-board/mixed-board.eprj3"),
  );
});
test("磁盘版与画布比对不依赖遍历顺序，阻止未保存的移动、翻面、改值与物料状态变化", () => {
  const { components } = JSON.parse(
    readFileSync("examples/double-sided/reference/geometry.json"),
  );
  const bom = readFileSync("examples/double-sided/reference/BOM.csv");
  const live = { components, bytes: [...bom] };
  verifySaved(live, components.slice().reverse(), bom);
  for (const change of [
    { x: 0 },
    { rotation: 180 },
    { layer: 2 },
    { include: false },
    { dnp: true },
    { footprint: { name: "other" } },
  ]) {
    const copy = structuredClone(components);
    Object.assign(copy[0], change);
    assert.throws(() => verifySaved(live, copy, bom), /保存/);
  }
  assert.throws(
    () => verifySaved(live, components, Buffer.from("other")),
    /保存/,
  );
});
test("菜单回调不接受工程路径，拒绝原理图、跨板、重复与未连接请求", async (t) => {
  let doc = { documentType: 1, uuid: "u", parentProjectUuid: "p", tabId: "t" },
    pcb = { name: "PCB1", uuid: "u", parentProjectUuid: "p" },
    timeout;
  const handlers = new Map();
  const errors = [];
  globalThis.eda = {
    sys_MessageBus: {
      subscribeOncePublic(topic, fn) {
        handlers.set(topic, fn);
        return { cancel: () => handlers.delete(topic) };
      },
      publishPublic(topic, payload) {
        const fn = handlers.get(topic);
        handlers.delete(topic);
        fn?.(payload);
      },
    },
    dmt_SelectControl: { getCurrentDocumentInfo: async () => doc },
    dmt_EditorControl: { waitForDocumentReady: async () => true },
    dmt_Project: { getCurrentProjectInfo: async () => ({ uuid: "p" }) },
    dmt_Pcb: { getCurrentPcbInfo: async () => pcb },
    sys_Message: { showToastMessage: (text, type) => errors.push(type) },
    sys_Timer: { setTimeoutTimer: (_id, _ms, f) => (timeout = f) },
  };
  t.after(() => {
    delete globalThis.eda;
  });
  await generateLocal();
  assert.equal(handlers.size, 0);
  doc.documentType = 3;
  pcb.uuid = "other";
  await generateLocal();
  assert.equal(handlers.size, 0);
  pcb.uuid = "u";
  const receive = new Function("eda", `return (async()=>{${waitForClick}})()`)(
    eda,
  );
  const first = generateLocal();
  await generateLocal();
  const request = await receive;
  new Function("eda", "__CLI__", acknowledge)(eda, { args: request });
  await first;
  assert.deepEqual(Object.keys(request).sort(), [
    "at",
    "boardId",
    "boardName",
    "projectId",
    "tabId",
  ]);
  assert.equal(request.boardId, "u");
  assert.equal(handlers.size, 0);
  assert.deepEqual(errors, ["error", "error", "warn", "info"]);
  timeout = undefined;
  const dropped = generateLocal();
  await new Promise((r) => setImmediate(r));
  for (let i = 0; i < 6; i++) timeout();
  await dropped;
  assert.equal(errors.at(-1), "warn");
  assert.equal(handlers.size, 0);
});
