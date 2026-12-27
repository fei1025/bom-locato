import { build } from "esbuild";
import { zipSync } from "fflate";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
const manifest = readFileSync("apps/extension/extension.json");
const compiled = await build({
  entryPoints: ["apps/extension/index.js"],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  globalName: "edaEsbuildExportName",
});
const file = "output/M3/pcblink-local.eext";
mkdirSync("output/M3", { recursive: true });
writeFileSync(
  file,
  zipSync({
    "extension.json": manifest,
    "dist/index.js": compiled.outputFiles[0].contents,
    LICENSE: readFileSync("LICENSE"),
  }),
);
console.log("EDA 扩展", file, JSON.parse(manifest).version);
