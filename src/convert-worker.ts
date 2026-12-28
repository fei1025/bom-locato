import { parentPort, workerData } from "node:worker_threads";
import { editor, buildCurrent } from "./connect.js";

// Synchronous EDA calls must never block a mobile page or the host's Stop button.
const { index, session, click } = workerData;
try {
  const client = editor(index, session);
  const { path } = await buildCurrent(client, click);
  parentPort!.postMessage({ path });
} catch (e) {
  parentPort!.postMessage({
    error: e instanceof Error ? e.message : "请检查当前 PCB 和磁盘工程",
  });
}
