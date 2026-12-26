import { chromium } from "playwright";
import { resolve, join, relative } from "node:path";
import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const [html, root, ref = "R1"] = process.argv.slice(2);
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.(eprj3|esch2|epcb2|epan2)$/i.test(f.name))
  .map((f) => {
    const p = join(f.parentPath, f.name);
    return [
      relative(root, p).replaceAll("\\", "/"),
      readFileSync(p).toString("base64"),
    ];
  });
const browser = await chromium.launch({
  channel: process.env.PCBLINK_BROWSER || "chrome",
});
try {
  const page = await browser.newPage();
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(resolve(html)).href);
  await page.waitForFunction(() => window.easyedaViewer);
  const report = await page.evaluate(
    async ({ files, ref }) => {
      const api = window.easyedaViewer;
      const input = files.map(([path, content]) => {
        const f = new File(
          [Uint8Array.from(atob(content), (c) => c.charCodeAt(0))],
          path.split("/").pop(),
        );
        Object.defineProperty(f, "webkitRelativePath", {
          value: "demo/" + path,
        });
        return f;
      });
      await api.loadProject(input, {
        projectId: "pcblink-demo",
        docTypes: ["PCB"],
      });
      const docs = await api.listDocuments();
      const pcb =
        docs.find((d) => d.docType === "PCB" && d.title === "PCB1") ??
        docs.find((d) => d.docType === "PCB");
      if (!pcb)
        throw Error("没有 PCB " + JSON.stringify(docs.map((d) => d.docType)));
      await api.open(pcb.nodeId);
      const svg = async () =>
        (await api.exportImage({ format: "svg" })).blob.text();
      const before = await svg();
      const match = await api.selectByDesignators([ref]);
      const after = await svg();
      await api.clearSelection();
      const empty = await api.selectByDesignators(["NO_SUCH_PART_000"]);
      return {
        version: api.version,
        title: pcb.title,
        boards: docs.filter((d) => d.docType === "PCB").length,
        match,
        empty,
        bytes: after.length,
        identicalSVG: before === after,
        selectionAPIs: Object.keys(api).filter((k) =>
          /select|pick|click/i.test(k),
        ),
      };
    },
    { files, ref },
  );
  console.log(report);
  assert.ok(report.match && !report.empty && report.bytes > 0);
} finally {
  await browser.close();
}
