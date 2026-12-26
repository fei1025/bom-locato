import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBOM, match } from "../dist/assembly.js";
const utf16 = Buffer.from(
  '\ufeffQuantity\tDesignator\tComment\tFootprint\tManufacturer Part\r\n2\t"C1,C2"\t10nF\t0603\tAB\r\n',
  "utf16le",
);
const parts = [
  { ref: "C1", face: 1 },
  { ref: "C2", face: 2 },
  { ref: "H1", face: 1 },
];
const components = parts.map((p) => ({
  ref: p.ref,
  layer: p.face,
  include: p.ref !== "H1",
}));
test("UTF-16LE 制表符与双面同料聚合，排除项可追溯", () => {
  const r = match({ parts, warnings: [] }, components, parseBOM(utf16));
  assert.deepEqual(
    r.parts.map((p) => p.group),
    [0, 0, 1],
  );
  assert.equal(r.groups[0].model, "AB");
  assert.equal(r.groups[1].excluded, true);
  assert.deepEqual(r.warnings, []);
});
test("中文列名与带引号的位号，未知位号保留提示", () => {
  const rows = parseBOM(
    Buffer.from('位号,数量,封装,参数\n"C1,C2,C3",3,0603,5V'),
  );
  assert.equal(rows[0].pkg, "0603");
  assert.match(
    match({ parts, warnings: [] }, components, rows).warnings[0],
    /C3/,
  );
});
test("重复位号和层冲突拒绝自动关联", () => {
  const g = parseBOM(utf16);
  assert.throws(
    () => match({ parts, warnings: [] }, components, [...g, ...g]),
    /重复/,
  );
  assert.throws(
    () => match({ parts, warnings: [] }, [...components, components[0]], g),
    /重复/,
  );
  assert.throws(
    () =>
      match(
        { parts, warnings: [] },
        components.map((c) => ({ ...c, layer: 1 })),
        g,
      ),
    /板面/,
  );
});
