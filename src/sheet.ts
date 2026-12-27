// Standalone drawing shared by the offline viewer and the CLI. Coordinates inside
// the sheet are millimetres. Project geometry remains in EDA mil (0.0254 mm).
export interface SheetOptions {
  face: number;
  scale: "fit" | "actual";
  paper: "A4" | "A3";
  refs: string[];
  layers?: Record<string, boolean>;
}
const xml = (s: unknown) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const short = (s: string, n: number) =>
  xml(s.length <= n ? s : s.slice(0, n - 1) + "…");
export function sheet(data: any, o: SheetOptions) {
  const { face, paper, scale, refs } = o;
  if (
    ![1, 2].includes(face) ||
    !["A4", "A3"].includes(paper) ||
    !["actual", "fit"].includes(scale)
  )
    throw Error("纸张、板面或比例无效");
  const [x0, y0, x1, y1] = data.bounds;
  const positions = data.parts.filter((p: any) => p.face === face);
  const vertices = data.parts.flatMap((p: any) => p.poly);
  const xs = vertices.map((p: number[]) => p[0]),
    ys = vertices.map((p: number[]) => p[1]);

  const edge = Math.max(0, x0 - Math.min(...xs), Math.max(...xs) - x1);
  const left = x0 - edge,
    right = x1 + edge,
    top = Math.min(y0, ...ys),
    bottom = Math.max(y1, ...ys);
  const w = right - left,
    h = bottom - top;
  const [long, small] = paper === "A4" ? [297, 210] : [420, 297];
  const [width, height] = w >= h ? [long, small] : [small, long];
  const mw = width - 36,
    mh = height - 86;
  const fit = Math.min(mw / w, mh / h);
  const unit = scale === "actual" ? 0.0254 : fit;
  if (unit > fit + 1e-8)
    throw Error("原尺寸超出可印范围，请改用适应纸张或更大的纸型");
  const px = width / 2 - ((left + right) / 2) * unit;
  const py = height / 2 - 4 - ((top + bottom) / 2) * unit;
  const flip = face === 2;
  // Reflect around the same physical board axis as the viewer even if a part overhangs.
  const mirror = x0 + x1;
  const layer = data.sides[face - 1];
  const on = (key: string) => o.layers?.[key] !== false;
  const selected = positions.filter((p: any) => refs.includes(p.ref));
  const text = (
    x: number,
    y: number,
    s: string,
    size = 3.6,
    bold = false,
    anchor = "start",
    fill = "#183b3a",
  ) =>
    `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" font-weight="${bold ? 700 : 400}" fill="${fill}">${s}</text>`;
  const hi = selected
    .map(
      (p: any) =>
        `<polygon points="${p.poly.map((pt: number[]) => pt.join(",")).join(" ")}" fill="#ffbd24" fill-opacity=".52" stroke="#ff6718" stroke-width="${0.65 / unit}"/>`,
    )
    .join("");
  const labels = positions
    .map((p: any) => {
      const hit = refs.includes(p.ref);
      if (!hit && (!on("tags") || (p.nativeLabel && on("silk")))) return "";
      const size = Math.min(4, Math.max(1.45, (unit * w) / 55));
      const y =
        p.y -
        Math.min(
          140,
          Math.max(...p.poly.map((t: number[]) => Math.abs(t[1] - p.y))),
        ) -
        (size * 0.5) / unit;
      return `<g transform="translate(${p.x} ${y}) scale(${(flip ? -1 : 1) / unit} ${1 / unit})" stroke="white" stroke-width=".7" paint-order="stroke" stroke-linejoin="round">${text(0, 0, xml(p.ref) + (p.dnp ? " DNP" : ""), size, true, "middle", hit ? "#a53600" : "#183b3a")}</g>`;
    })
    .join("");
  const pins =
    on("pads") && o.layers?.pins
      ? data.pads
          .filter(
            (p: any) => p.box && [face, 12].includes(p.layer) && p.num != null,
          )
          .map((p: any) => {
            const b = p.box;
            return `<g transform="translate(${(b.minX + b.maxX) / 2} ${(b.minY + b.maxY) / 2}) scale(${flip ? -1 : 1} 1)" dominant-baseline="central" stroke="#fff3cd" stroke-width="1.6" paint-order="stroke">${text(0, 0, xml(p.num), Math.min(b.maxX - b.minX, b.maxY - b.minY) * 0.65, true, "middle")}</g>`;
          })
          .join("")
      : "";
  const label = selected.length
    ? "高亮 " +
      selected.length +
      " 件　" +
      selected.map((p: any) => p.ref).join("、")
    : refs.length
      ? "选中元件位于另一面"
      : "全板定位";
  const actual = scale === "actual";
  const contents = [
    `<rect width="${width}" height="${height}" fill="white"/>`,
    text(12, 16, "PCBLink", 6, true, "start", "#07634e"),
    text(
      45,
      16,
      short(data.name + "  /  " + data.title, Math.floor((width - 104) / 5)),
      4.8,
      true,
    ),
    text(
      width - 12,
      16,
      flip ? "背面 · 水平镜像" : "正面 · 顶视图",
      4.6,
      true,
      "end",
    ),
    text(
      12,
      25,
      "装配定位图　/　" +
        paper +
        "　/　" +
        (actual
          ? "1:1 原尺寸"
          : "适应纸张　" + (unit / 0.0254).toFixed(2) + ":1") +
        "　/　" +
        positions.length +
        " 个元件",
      3.4,
    ),
    text(
      width - 12,
      25,
      xml(data.revision || "") +
        "  ·  " +
        new Date().toISOString().slice(0, 10),
      3.1,
      false,
      "end",
    ),
    `<path d="M12 31H${width - 12} M12 ${height - 40}H${width - 12}" stroke="#9eafa9" stroke-width=".32"/>`,
    `<g transform="translate(${px} ${py}) scale(${unit}) ${flip ? "translate(" + mirror + " 0) scale(-1 1)" : ""}">`,
    `<path d="${xml(data.shape)}" fill="#104b41" fill-rule="evenodd"/>`,
    on("copper") ? layer.fill + layer.tracks : "",
    on("pads") ? layer.vias : "",
    on("body") ? layer.body : "",
    on("pads") ? layer.pads : "",
    data.holes,
    on("silk") ? layer.silk : "",
    data.outline,
    hi,
    pins,
    labels,
    "</g>",
    `<rect x="12" y="${height - 34}" width="4" height="4" rx=".6" fill="${selected.length ? "#ffb430" : "#11634e"}"/>`,
    text(
      19,
      height - 30.5,
      short(label, Math.floor((width - 35) / 3.6)),
      3.6,
      true,
    ),
    text(
      12,
      height - 21,
      "定位图按完整板框输出　·　打印时选择实际大小 / 100%",
      3.2,
    ),
    text(12, height - 13, "打印后请核对右侧校准尺，确认观察方向。", 3.2),
    `<path d="M${width - 62} ${height - 15}h50 ${Array.from({ length: 11 }, (_, i) => "M" + (width - 62 + 5 * i) + " " + (height - 15) + "v-" + (i % 2 ? 2 : 4)).join(" ")}" stroke="#163c37" stroke-width=".32"/>`,
    text(width - 37, height - 22, "50 mm", 3.2, true, "middle"),
  ]
    .join("")
    .replace(
      /#(?:104b41|16614f|32876b|64997c|70b59a|f4c579|e9fbec|0a1621|7cddbc)\b/gi,
      (color) =>
        ({
          "#104b41": "#fafcfb",
          "#16614f": "#f1f5f2",
          "#32876b": "#c0d6cf",
          "#64997c": "#77918a",
          "#70b59a": "#428873",
          "#f4c579": "#577776",
          "#e9fbec": "#244f4a",
          "#0a1621": "#ffffff",
          "#7cddbc": "#175749",
        })[color.toLowerCase()] ?? color,
    );
  return {
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}" font-family="Microsoft YaHei, Noto Sans CJK SC, Arial, sans-serif">${contents}</svg>`,
  };
}
