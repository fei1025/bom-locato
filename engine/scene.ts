import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { buildEprj3 } from "../vendor/easyeda/parse/eprj3";
import { clearSegCache } from "../vendor/easyeda/parse/records";
import { openDoc } from "../vendor/easyeda/model";
import { renderPcb } from "../vendor/easyeda/render/pcb";
import { Group } from "./shapes";
export function scene(dir: string, board: string) {
  clearSegCache();
  const files = new Map<string, Uint8Array>();
  for (const path of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (/\.(eprj3|epcb2)$/i.test(path))
      files.set(path.replaceAll("\\", "/"), readFileSync(join(dir, path)));
  }
  const model = buildEprj3(files);
  const targets = [...model.openables.values()].filter(
    (n) => n.kind === "pcb" && (n.uuid === board || n.title === board),
  );
  if (targets.length !== 1) throw Error("无法唯一定位 PCB：" + board);
  const doc = openDoc(model, targets[0]);
  const layers = new Map(),
    objects: any[] = [],
    warnings: string[] = [];
  renderPcb(doc, {
    bgColor: "#101f2a",
    reportDiagnostics: warnings,
    layer(id) {
      const key = String(id);
      if (!layers.has(key)) layers.set(key, new Group());
      return layers.get(key);
    },
    addObject(o) {
      objects.push(o);
    },
    addConstantStroke() {},
    addConstantText() {},
    addGroup() {},
  });
  return {
    layers,
    objects,
    warnings,
    name: model.name,
    title: targets[0].title,
  };
}
import { sceneToSvg } from "../vendor/easyeda/render/svg";

function markup(nodes: any[], color: string, edge = false) {
  // Keep only fixed paint strings and inline bitmap images. The output is embedded as SVG.
  function clean(node: any) {
    if (
      node.tag === "Image" &&
      !/^data:image\/(png|jpe?g|webp);base64,/i.test(node.url || "")
    )
      node.visible = false;
    if (node.fill) node.fill = color;
    if (node.stroke) node.stroke = color;
    if (node.tag === "Text") node.fontFamily = "Arial, sans-serif";
    if (edge && node.stroke)
      node.strokeWidth = Math.min(node.strokeWidth || 3, 3);
    if (node.path)
      node.path = node.path.replace(/-?\d+\.\d{4,}/g, (v: string) =>
        String(+Number(v).toFixed(3)),
      );
    if (node.opacity === 0.5) node.opacity = 1;
    for (const c of node.children) clean(c);
  }
  nodes.forEach(clean);
  const xml = sceneToSvg(
    { children: nodes },
    { width: 1, height: 1, viewBox: { x: 0, y: 0, width: 1, height: 1 } },
  );
  return xml.slice(xml.indexOf(">", xml.indexOf("<svg")) + 1, -6);
}

function outlinePath(nodes: any[], outlines: any[]) {
  const closed: string[] = [],
    segments: number[][] = [];
  function walk(n: any) {
    if (
      n.tag === "Path" &&
      /^[MmLlHhVvZzAaCcQqSsTt0-9eE., +\-]+$/.test(n.path)
    ) {
      if (/z/i.test(n.path)) closed.push(n.path);
      else {
        const pts =
          n.path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)?.map(Number) ?? [];
        if (pts.length >= 4 && !/[AaCcQqHhVv]/.test(n.path)) segments.push(pts);
        else closed.push(n.path);
      }
    }
    if (n.tag === "Line" && n.points?.length >= 4) segments.push([...n.points]);
    if (n.tag === "Rect")
      closed.push(
        `M${n.x || 0} ${n.y || 0}h${n.width}v${n.height}h${-n.width}Z`,
      );
    if (n.tag === "Ellipse")
      closed.push(
        `M${n.x || 0} ${(n.y || 0) + n.height / 2}a${n.width / 2} ${n.height / 2} 0 1 0 ${n.width} 0a${n.width / 2} ${n.height / 2} 0 1 0 ${-n.width} 0Z`,
      );
    n.children.forEach(walk);
  }
  const arcs = new Map(
    outlines
      .filter((o) => o.rec.type === "ARC" && o.pathPts?.length)
      .map((o) => [o.node, o.pathPts]),
  );
  for (const n of nodes) {
    const points = arcs.get(n);
    if (points) segments.push(points.flat());
    else walk(n);
  }
  while (segments.length) {
    let a = segments.pop()!;
    while (segments.length) {
      const near = (x: number, y: number) =>
        Math.hypot(x - a[a.length - 2], y - a[a.length - 1]) < 0.05;
      if (near(a[0], a[1])) break;
      const i = segments.findIndex(
        (p) => near(p[0], p[1]) || near(p[p.length - 2], p[p.length - 1]),
      );
      if (i < 0) break;
      const [p] = segments.splice(i, 1);
      if (near(p[0], p[1])) a.push(...p.slice(2));
      else for (let j = p.length - 4; j >= 0; j -= 2) a.push(p[j], p[j + 1]);
    }
    if (a.length >= 6) closed.push("M" + a.join(" ") + "Z");
  }
  return closed.join(" ");
}

export function project(dir: string, board: string) {
  const { layers, objects, warnings, name, title } = scene(dir, board);
  const layer = (k: string | number): any[] =>
    layers.get(String(k))?.children || [];
  const prim = (n: any, t: string) => n.__evPrim?.includes(t);
  const outlines = objects.filter((o) => o.layerKey === "11" && o.bbox);
  const entries = objects.filter((o) => o.kind === "component");
  if (!entries.length) throw Error("PCB 缺少可定位的元件");
  if (!outlines.length) warnings.push("板框缺失，按元件范围显示");
  const boxes = (outlines.length ? outlines : entries)
    .map((o) => o.bbox)
    .filter(Boolean);
  if (!boxes.length) throw Error("无法确定板框范围");
  const bounds = [
    Math.min(...boxes.map((b) => b.minX)),
    Math.min(...boxes.map((b) => b.minY)),
    Math.max(...boxes.map((b) => b.maxX)),
    Math.max(...boxes.map((b) => b.maxY)),
  ];
  // Render readable, upright reference labels in the viewer and on paper.
  // Do not repeat EDA's raw label primitives over their own pads.
  const nativeLabels = new Set(
    objects
      .filter((o) => o.rec.type === "ATTR" && o.rec.data.key === "Designator")
      .map((o) => o.node),
  );
  const parts = entries.map((o) => {
    const x = o.node.x,
      y = o.node.y;
    const {
      minX: l,
      minY: t,
      maxX: r,
      maxY: b,
    } = o.bbox ?? { minX: x - 10, maxX: x + 10, minY: y - 10, maxY: y + 10 };
    return {
      ref: o.title,
      nativeLabel: false,
      face: Number(o.layerKey),
      x,
      y,
      poly:
        o.selPoly?.length >= 3
          ? o.selPoly
          : [
              [l, t],
              [r, t],
              [r, b],
              [l, b],
            ],
      angle: o.rec.data.angle ?? 0,
    };
  });
  const groups = new Map<string, any[]>();
  function add(key: string, n: any) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(n);
  }
  const owner = new Map(entries.map((o, i) => [o.id, i]));
  for (const side of [1, 2]) {
    const boardLayers = [...layer(side), ...layer(12)];
    for (const n of boardLayers) {
      if (prim(n, "component") || prim(n, "pad")) add("pads" + side, n);
      else if (prim(n, "via")) add("vias" + side, n);
      else if (!prim(n, "pour")) add("tracks" + side, n);
    }
    for (const n of layer(48)) {
      const idx = owner.get(n.name?.slice(5).split("#")[0]);
      if (idx !== undefined && parts[idx].face === side) add("body" + side, n);
    }
  }
  const draw = (key: string, c: string) => markup(groups.get(key) || [], c);
  // Viewer 0.7 flattens R paths into sharp corners. Restore the source radius.
  for (const o of outlines) {
    const p = o.rec.data.path;
    if (p?.[0] !== "R" || p[5] || !(p[6] > 0)) continue;
    const child = o.node.children.find((n) => n.tag === "Path");
    const start = child?.path.match(/^M ([-.\d]+) ([-.\d]+)/);
    if (!start) continue;
    const w = +p[3],
      h = +p[4],
      r = Math.min(+p[6], w / 2, h / 2),
      a = "a" + r + " " + r + " 0 0 1 ";
    child.path = `M ${+start[1] + r} ${+start[2]} h ${w - 2 * r} ${a}${r} ${r} v ${h - 2 * r} ${a}${-r} ${r} h ${2 * r - w} ${a}${-r} ${-r} v ${2 * r - h} ${a}${r} ${-r} Z`;
  }
  // A bottom graphic mirrored through its centre can land off the physical board.
  // Switch to its right anchor only if that resolves the overflow.
  for (const o of objects) {
    if (o.layerKey !== "4" || o.node.scaleX !== -1 || o.rec.data.angle % 360)
      continue;
    const b = o.bbox;
    if (o.rec.type === "STRING" && b && o.rec.data.origin?.startsWith("LEFT_"))
      o.node.x -= b.maxX - b.minX;
    if (o.rec.type !== "IMAGE") continue;
    if (
      b &&
      b.maxX > bounds[2] &&
      b.minX <= bounds[2] &&
      b.minX - o.rec.data.width >= bounds[0]
    )
      o.node.x -= o.rec.data.width;
  }
  const shape = outlinePath(layer(11), outlines);
  if (!shape) warnings.push("未得到闭合填充路径，请核对外框");
  const outline = markup(layer(11), "#7cddbc", true);
  const holes = markup(layer(47), "#0a1621");
  const sides = [1, 2].map((s) => ({
    fill: markup(layer("pour:" + s), "#16614f"),
    tracks: draw("tracks" + s, "#32876b"),
    vias: draw("vias" + s, "#64997c"),
    body: draw("body" + s, "#70b59a"),
    pads: draw("pads" + s, "#f4c579"),
    silk: markup(
      layer(s + 2).filter((n) => !nativeLabels.has(n)),
      "#e9fbec",
    ),
  }));
  const pads = objects
    .filter((o) => o.rec.type === "PAD")
    .map((o) => ({
      ref: parts[owner.get(o.id.split("::pad:")[0]) as number]?.ref,
      num: o.rec.data.num,
      layer: Number(o.layerKey),
      box: o.bbox,
    }));
  return {
    name,
    title,
    parts,
    pads,
    bounds,
    sides,
    shape,
    outline,
    holes,
    warnings,
  };
}
