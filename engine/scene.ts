import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { scene as fromFiles, project as render } from "./render";
function readFiles(dir: string) {
  const files = new Map<string, Uint8Array>();
  for (const path of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (/\.(eprj3|epcb2)$/i.test(path))
      files.set(path.replaceAll("\\", "/"), readFileSync(join(dir, path)));
  }
  return files;
}

export function scene(dir: string, board: string) {
  return fromFiles(readFiles(dir), board);
}
export function project(dir: string, board: string) {
  return render(readFiles(dir), board);
}
