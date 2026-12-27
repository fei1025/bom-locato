import type { sheet } from "../src/sheet";
type Page = ReturnType<typeof sheet>;
export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Embed a print-resolution JPEG per page. The CLI uses Chromium's vector printer.
async function raster(p: Page) {
  const image = new Image(),
    url = URL.createObjectURL(
      new Blob([p.svg], { type: "image/svg+xml;charset=utf-8" }),
    );
  try {
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    const density = Math.min(
      300 / 25.4,
      Math.sqrt(12000000 / (p.width * p.height)),
    );
    canvas.width = Math.round(p.width * density);
    canvas.height = Math.round(p.height * density);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("当前浏览器无法生成打印画布");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.97),
    );
    if (!blob || blob.type !== "image/jpeg")
      throw Error("内存不足，请使用命令行导出");
    const { width, height } = canvas;
    canvas.width = canvas.height = 1;
    return { width, height, blob };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function pdf(pages: Page[]) {
  const chunks: BlobPart[] = [],
    offsets: number[] = [];
  let bytes = 0;
  function put(block: string | Blob) {
    chunks.push(block);
    // The syntax written here is ASCII; binary images are counted in bytes.
    bytes += typeof block === "string" ? block.length : block.size;
  }
  function obj(id: number, body: string) {
    offsets[id] = bytes;
    put(id + " 0 obj\n" + body);
  }
  const end = "\nendobj\n";
  put("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>" + end);
  obj(
    2,
    "<< /Type /Pages /Count " +
      pages.length +
      " /Kids [" +
      pages.map((_, i) => 3 + i * 3 + " 0 R").join(" ") +
      "] >>" +
      end,
  );
  for (const [i, p] of pages.entries()) {
    const id = 3 + i * 3,
      pic = await raster(p),
      w = ((p.width * 72) / 25.4).toFixed(4),
      h = ((p.height * 72) / 25.4).toFixed(4);
    obj(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Img ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>` +
        end,
    );
    obj(
      id + 1,
      `<< /Type /XObject /Subtype /Image /Width ${pic.width} /Height ${pic.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pic.blob.size} >>\nstream\n`,
    );
    put(pic.blob);
    put("\nendstream" + end);
    const ops = `q ${w} 0 0 ${h} 0 0 cm /Img Do Q\n`;
    obj(
      id + 2,
      "<< /Length " + ops.length + " >>\nstream\n" + ops + "endstream" + end,
    );
  }
  const xref = bytes;
  put("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
  for (const offset of offsets.slice(1))
    put(String(offset).padStart(10, "0") + " 00000 n \n");
  put(
    "trailer\n<< /Size " +
      offsets.length +
      " /Root 1 0 R >>\nstartxref\n" +
      xref +
      "\n%%EOF\n",
  );
  return new Blob(chunks, { type: "application/pdf" });
}
