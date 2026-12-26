import { preview } from "../../dist/preview.js";
import { writeFileSync } from "node:fs";
const points = [
  ["R1", 0, 75, 1, "R0603"],
  ["R2", 25, 75, 1, "R0603"],
  ["U1", 50, 44, 1, "QFN-32"],
  ["LED1", 100, 75, 1, "LED0603"],
  ["USB1", 0, 12, 1, "USB-C"],
  ["C2", 92, 12, 1, "C0402"],
  ["R3", 15, 26, 2, "R0402"],
  ["C1", 75, 60, 2, "C0603"],
].map(([ref, x, y, layer, name]) => ({
  ref,
  x,
  y,
  layer,
  footprint: { name },
}));
writeFileSync(
  new URL("index.html", import.meta.url),
  preview(points, "双面定位示例 · 模拟数据"),
);
