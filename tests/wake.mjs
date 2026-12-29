// Only receives the opt-in installation test credential via stdin.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bridge, connect, random } from "../apps/scan/bridge.js";
import { setTimeout as sleep } from "node:timers/promises";
const key = readFileSync(0, "utf8").trim();
const api = {
  sys_ClientUrl: {
    request: (url, method, body) =>
      fetch(url, { method, body, signal: AbortSignal.timeout(3000) }),
  },
};
const call = bridge(api, key, random());
const mode = process.argv[2];
assert.ok(["verify", "stop", "lease"].includes(mode));
if (mode === "verify") {
  assert.equal((await connect(call, "verify")).url, "");
} else {
  const state = await connect(call);
  assert.equal(state.url, "");
  assert.ok(state.ips[0], "缺少可用的局域网地址");
  const { url } = await call(
    "publish",
    state.ips[0],
    0,
    JSON.stringify({ test: "wake-only" }),
  );
  const other = bridge(api, key, random());
  await other("stop");
  await other("verify");
  assert.equal((await fetch(url)).status, 200);
  if (mode === "lease") await sleep(77500);
  else assert.equal((await call("stop")).url, "");
  await assert.rejects(fetch(url, { signal: AbortSignal.timeout(4500) }));
}
console.log("按需助手验证通过", mode);
