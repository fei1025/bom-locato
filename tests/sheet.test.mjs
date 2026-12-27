import { test } from "node:test";
import assert from "node:assert/strict";
import { sheet } from "../dist/sheet.js";
import { chooseBoard, detect } from "../dist/eda.js";
import { generate } from "../dist/assembly.js";
import { exportBoard } from "../dist/export.js";
import { resolve } from "node:path";
import { readFileSync, mkdirSync } from "node:fs";
const layer = { body: "", silk: "", tracks: "", fill: "", vias: "", pads: "" };
const data = {
  bounds: [0, 0, 1000, 500],
  parts: [
    {
      x: 1000,
      y: 100,
      ref: "U1",
      face: 2,
      poly: [
        [950, 50],
        [1050, 150],
      ],
    },
  ],
  name: "A&B",
  title: "<test>",
  pads: [],
  shape: "M0 0H1000V500H0Z",
  sides: [layer, layer],
  outline: "",
  holes: "",
};
const options = { face: 2, paper: "A3", scale: "actual", refs: ["U1"] };
test("原尺寸、板外元件镜像轴、位号与校准尺", () => {
  const { width, height, svg } = sheet(data, options);
  assert.deepEqual([width, height], [420, 297]);
  assert.match(svg, /scale\(0\.0254\) translate\(1000 0\) scale\(-1 1\)/);
  assert.match(svg, /M358 282h50/);
  assert.match(svg, /A&amp;B.*&lt;test&gt;/);
  assert.match(svg, /高亮 1 件/);
  assert.match(sheet(data, { ...options, face: 1 }).svg, /选中元件位于另一面/);
  assert.throws(() => sheet(data, { ...options, paper: "A2" }), /纸张/);
});
test("快照板号与 CLI 路径验证", async () => {
  const p = process.env.PCBLINK_EDA;
  try {
    process.env.PCBLINK_EDA = resolve("test-results/nonexistent-lceda");
    assert.throws(detect, /未找到 EDA/);
  } finally {
    if (p === undefined) delete process.env.PCBLINK_EDA;
    else process.env.PCBLINK_EDA = p;
  }
  await assert.rejects(
    generate("examples/power-board/reference", "PCB2"),
    /快照不属于/,
  );
});
test("导出完整离线网页，禁止只导出隐藏选区和空的错误板面", async () => {
  const outDir = resolve("test-results/sheet");
  mkdirSync(outDir, { recursive: true });
  const input = await generate(
    "examples/double-sided/reference",
    "PCB1",
    "examples/double-sided",
    outDir,
  );
  const out = outDir + "/standalone.html";
  await exportBoard(input, { out, force: true });
  assert.deepEqual(readFileSync(out), readFileSync(input));
  await assert.rejects(
    exportBoard(input, { out, force: true, refs: "U1" }),
    /所有位号/,
  );
  await assert.rejects(
    exportBoard(input, {
      out: outDir + "/top.svg",
      force: true,
      refs: "U2",
      side: "top",
    }),
    /不在该板面/,
  );
});
test("缺板、同名和多板时不选错目标，UUID 能消除歧义", () => {
  const boards = [
    { name: "PCB1", uuid: "a" },
    { name: "PCB1", uuid: "b" },
  ];
  assert.throws(() => chooseBoard([]), /未读到 PCB/);
  assert.throws(() => chooseBoard(boards), /--board/);
  assert.throws(() => chooseBoard(boards, "PCB1"), /--board/);
  assert.equal(chooseBoard(boards, "b"), boards[1]);
  assert.equal(chooseBoard(boards.slice(0, 1)), boards[0]);
});
