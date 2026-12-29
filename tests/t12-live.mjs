import { convert, inputIndex } from "../dist/assembly.js";
import { diskStamp } from "../dist/connect.js";
import { startShare } from "../dist/share.js";
import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

// Only use the three redistributable examples. Never open the active user project.
function payload(body) {
  return JSON.parse(body.match(/id="payload">([^<]+)<\/script>/)[1]);
}
for (const name of ["power-board", "mixed-board", "double-sided"]) {
  const root = resolve("examples", name);
  const index = inputIndex(root);
  const before = diskStamp(index);
  const ref = payload(readFileSync("site/" + name + ".html", "utf8"));
  const file = await convert(root);
  const body = readFileSync(file, "utf8");
  const data = payload(body);
  assert.equal(data.versionHash, ref.versionHash);
  assert.equal(data.title, ref.title);
  assert.ok(
    !body.includes(JSON.stringify(realpathSync.native(index)).slice(1, -1)),
  );
  if (name === "power-board") {
    const next = payload(readFileSync(await convert(index), "utf8"));
    assert.equal(next.design, data.design, "重新导入同一文件应保留工程标识");
    assert.equal(next.versionHash, data.versionHash);
  }
  assert.equal(diskStamp(index), before);
  const share = await startShare(file, {
    lan: process.env.PCBLINK_TEST_LAN === "1",
  });
  try {
    const response = await fetch(share.url, {
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), body);
  } finally {
    await share.close();
  }
  console.log(
    name,
    data.revision,
    data.parts.length,
    data.pads.length,
    "工程复核和分享回读通过",
  );
}
