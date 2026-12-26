import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { parse, compileScript } from "@vue/compiler-sfc";
await build({
  entryPoints: ["engine/scene.ts"],
  platform: "node",
  bundle: true,
  format: "esm",
  alias: { "leafer-ui": "./engine/shapes.ts" },
  outfile: "dist/engine.js",
});
const filename = "web/Board.vue";
const { descriptor, errors } = parse(readFileSync(filename, "utf8"), {
  filename,
});
if (errors.length) throw errors[0];
const component = compileScript(descriptor, {
  id: "board",
  inlineTemplate: true,
});
await build({
  stdin: {
    contents:
      component.content +
      `\nimport {createApp} from 'vue'; export {createApp};`,
    loader: "ts",
    resolveDir: "web",
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  globalName: "BoardModule",
  outfile: "dist/app.js",
  minify: true,
  legalComments: "inline",
  define: {
    "process.env.NODE_ENV": '"production"',
    __VUE_OPTIONS_API__: "false",
    __VUE_PROD_DEVTOOLS__: "false",
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
  },
  footer: { js: 'BoardModule.createApp(BoardModule.default).mount("#app")' },
});
