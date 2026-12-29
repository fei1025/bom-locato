<script setup lang="ts">
import { computed, h, ref, shallowRef, nextTick, onMounted } from "vue";
import { sheet } from "../src/sheet";
import { download, pdf } from "./download";
import { reactive } from "vue";
import { progress } from "./progress";
import { solder } from "./solder";
import { Icon } from "./icons";
const data = JSON.parse(document.querySelector("#payload")!.textContent!);
const { parts, groups, sides, bounds, shape, outline, holes, warnings } = data;
document.title = data.name + " · " + data.title + " | PCBLink";
const byRef = new Map(parts.map((p) => [p.ref, p]));
const [x0, y0, x1, y1] = bounds,
  W = x1 - x0,
  H = y1 - y0,
  cx = (x0 + x1) / 2,
  cy = (y0 + y1) / 2;
const both = parts.some((p) => p.face === 2) && parts.some((p) => p.face === 1);
const mode = ref(both && W / H > 1.55 ? 0 : parts[0].face);
const faces = computed(() => (mode.value ? [mode.value] : [1, 2]));
const faceName = (f) => (f === 1 ? "正面" : "背面");
const layers = ref({
  copper: true,
  pads: true,
  silk: true,
  body: true,
  tags: true,
  pins: false,
});
const options = {
  copper: "走线与覆铜",
  pads: "焊盘与过孔",
  silk: "丝印",
  body: "封装轮廓",
  tags: "位号",
  pins: "焊盘编号",
};
const menu = ref(""),
  search = ref(""),
  side = ref(0),
  pkg = ref(""),
  selected = shallowRef([]),
  hover = ref(""),
  query = ref();
const padLabels = [1, 2].map((f) =>
  data.pads
    .filter((p) => (p.layer === f || p.layer === 12) && p.box && p.num != null)
    .map(({ box: b, num }) => ({
      num,
      x: (b.minX + b.maxX) / 2,
      y: (b.minY + b.maxY) / 2,
      size: Math.min(b.maxX - b.minX, b.maxY - b.minY) * 0.67,
    })),
);
const projectCount = groups.filter((g) => !g.excluded).length;
const packages = [...new Set(groups.map((g) => g.pkg).filter(Boolean))].sort();
const active = ref(-1);
const current = computed(() => groups[active.value]);
const single = computed(() =>
  selected.value.length === 1 ? byRef.get(selected.value[0]) : null,
);
const list = computed(() => {
  const q = search.value.trim().toLowerCase();
  // An exact designator wins over a substring in a model or footprint (R2 vs PWR2).
  const exact = q && parts.some((p) => p.ref.toLowerCase() === q);
  return groups
    .map((g, i) => {
      const all =
        !q ||
        [g.value, g.pkg, g.code, g.model, g.maker].some((x) =>
          x.toLowerCase().includes(q),
        );
      const refs = g.refs.filter(
        (r) =>
          (!side.value || byRef.get(r)?.face === side.value) &&
          (exact ? r.toLowerCase() === q : all || r.toLowerCase().includes(q)),
      );
      return { ...g, i, refs };
    })
    .filter((g) => g.refs.length && (!pkg.value || pkg.value === g.pkg));
});
const matching = computed(() => new Set(list.value.flatMap((g) => g.refs)));
const masked = computed(() =>
  selected.value.some((r) => !matching.value.has(r)),
);
const filterOn = computed(() =>
  Boolean(search.value.trim() || side.value || pkg.value),
);
const facesParts = [1, 2].map((f) =>
  parts
    .filter((p) => p.face === f)
    .map((p) => {
      const xs = p.poly.map((a) => a[0]),
        ys = p.poly.map((a) => a[1]);
      const w = Math.max(...xs) - Math.min(...xs),
        h = Math.max(...ys) - Math.min(...ys);
      return {
        ...p,
        area: w * h,
        points: p.poly.map((x) => x.join(",")).join(" "),
        labelY: p.y - Math.min(h / 2, 48) - 7,
      };
    })
    .sort((a, b) => b.area - a.area),
);
const zoom = ref(1),
  dx = ref(0),
  dy = ref(0);
const wide = W / H > 1.35;
const view = computed(() => {
  const w = (W * 1.12) / zoom.value,
    h = (H * 1.18) / zoom.value;
  return [cx + dx.value - w / 2, cy + dy.value - h / 2, w, h].join(" ");
});
function fit() {
  zoom.value = 1;
  dx.value = 0;
  dy.value = 0;
}
function magnify(factor, pt = { x: cx + dx.value, y: cy + dy.value }) {
  const prev = zoom.value;
  zoom.value = Math.max(0.55, Math.min(30, prev * factor));
  const k = 1 - prev / zoom.value;
  dx.value += (pt.x - cx - dx.value) * k;
  dy.value += (pt.y - cy - dy.value) * k;
}
function world(svg, x, y) {
  return new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse());
}
function wheel(e) {
  magnify(
    Math.exp(-e.deltaY * 0.0017),
    world(e.currentTarget, e.clientX, e.clientY),
  );
}
function changeMode(f) {
  mode.value = f;
  hover.value = "";
  fit();
}
function resetFilters() {
  search.value = "";
  side.value = 0;
  pkg.value = "";
}
function deselect() {
  candidates.value = [];
  selected.value = [];
  active.value = -1;
  hover.value = "";
  menu.value = "";
}
function locate() {
  const ps = selected.value.map((r) => byRef.get(r)).filter(Boolean);
  if (!ps.length) return;
  const f = ps[0].face;
  if (ps.some((p) => p.face !== f)) {
    changeMode(0);
    return;
  }
  changeMode(f);
  const pts = ps.flatMap((p) => p.poly);
  const xs = pts.map((a) => a[0]),
    ys = pts.map((a) => a[1]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  zoom.value = Math.max(
    1,
    Math.min(
      6,
      (W * 0.56) / Math.max(1, maxX - minX),
      (H * 0.6) / Math.max(1, maxY - minY),
    ),
  );
  dx.value = ((minX + maxX) / 2 - cx) * (f === 1 ? 1 : -1);
  dy.value = (minY + maxY) / 2 - cy;
}
function select(i, refs, fromBoard = false) {
  active.value = i;
  selected.value = refs;
  menu.value = "";
  hover.value = "";
  if (!fromBoard) locate();
  if (!job.running && fromBoard && !masked.value)
    nextTick(() =>
      document.getElementById("row-" + i)?.scrollIntoView({ block: "nearest" }),
    );
}
const job = solder(
  parts,
  groups,
  (face, i, refs, focus, saved) => {
    changeMode(face);
    select(i, refs, true);
    if (saved) {
      zoom.value = saved.zoom;
      dx.value = saved.x;
      dy.value = saved.y;
    } else if (focus) locate();
  },
  () => ({ zoom: zoom.value, x: dx.value, y: dy.value }),
);
const store = reactive(progress(job, data.design, data.versionHash));
let priorMode = mode.value;
function enter() {
  priorMode = mode.value;
  deselect();
  if (job.started && !job.dialog) job.resume();
  else store.load();
}
function leave() {
  job.exit();
  if (document.fullscreenElement) document.exitFullscreen();
  deselect();
  changeMode(priorMode);
}
function pick(p) {
  if (job.running) {
    job.pick(p.ref);
    return;
  }
  select(p.group, [p.ref], true);
}
function chooseFace(f) {
  side.value = f;
  changeMode(f || (both && wide ? 0 : parts[0].face));
}
function reveal() {
  resetFilters();
  nextTick(() =>
    document
      .getElementById("row-" + active.value)
      ?.scrollIntoView({ block: "nearest" }),
  );
}
function toggle(k) {
  menu.value = menu.value === k ? "" : k;
}
const candidates = ref([]);
const pointers = new Map();
let moved = false,
  origin = null,
  down = null;
function begin(e) {
  if (e.button !== 0) return;
  const svg = e.currentTarget;
  svg.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  moved = pointers.size > 1;
  origin = [e.clientX, e.clientY];
  down = e.target.closest("[data-ref]")?.getAttribute("data-ref");
}
function drag(e) {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const svg = e.currentTarget,
    now = { x: e.clientX, y: e.clientY };
  if (!moved && Math.hypot(now.x - origin[0], now.y - origin[1]) < 4) return;
  moved = true;
  hover.value = "";
  const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const dist = (a) => Math.hypot(a.x - other.x, a.y - other.y);
    magnify(dist(now) / Math.max(dist(prev), 1), world(svg, other.x, other.y));
  } else {
    const a = world(svg, prev.x, prev.y),
      b = world(svg, now.x, now.y);
    dx.value += a.x - b.x;
    dy.value += a.y - b.y;
  }
  pointers.set(e.pointerId, now);
}
function end(e) {
  if (!pointers.delete(e.pointerId)) return;
  if (e.type === "pointerup" && !moved) {
    if (down) {
      pick(byRef.get(down));
      candidates.value = [
        ...new Set(
          document
            .elementsFromPoint(...origin)
            .map((node) => node.closest("[data-ref]")?.getAttribute("data-ref"))
            .filter(Boolean),
        ),
      ];
    } else if (!job.running) deselect();
  }
}
function key(e) {
  if (job.running || job.dialog) {
    if (e.key === "Escape") job.dialog = "";
    if (e.key === "0" && e.target.tagName !== "INPUT") fit();
    return;
  }
  if (e.key === "Escape") {
    deselect();
    fit();
  }
  if (e.target.tagName === "INPUT") return;
  if (e.key === "/") {
    e.preventDefault();
    query.value.focus();
  }
  if (e.key === "0") fit();
}
const tip = ref(null);
function tooltip(e, p) {
  if (e.pointerType === "touch" || pointers.size) return;
  hover.value = p.ref;
  tip.value = {
    left: Math.min(e.clientX + 14, window.innerWidth - 214) + "px",
    top: Math.min(e.clientY + 16, window.innerHeight - 84) + "px",
  };
}
function expand() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
function save() {
  const doc = "<!doctype html>\n" + initial;
  const url = URL.createObjectURL(
    new Blob([doc], { type: "text/html;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = data.name + "-" + data.title + "-PCBLink.html";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const paper = ref("A4"),
  scale = ref("fit"),
  printFace = ref(0),
  printing = ref(false),
  printError = ref(""),
  scope = ref("all");
function showExport() {
  printFace.value = mode.value;
  scope.value = selected.value.length
    ? "selected"
    : filterOn.value
      ? "filtered"
      : "all";
  printError.value = "";
  toggle("export");
}
async function drawFile(kind: string) {
  printing.value = true;
  printError.value = "";
  try {
    const ids = printFace.value ? [printFace.value] : [1, 2];
    const refs =
      scope.value === "selected"
        ? selected.value
        : scope.value === "filtered"
          ? [...matching.value]
          : [];
    if (scope.value !== "all" && !refs.length) throw Error("没有可高亮的元件");
    if (
      refs.length &&
      !parts.some((p) => ids.includes(p.face) && refs.includes(p.ref))
    )
      throw Error("选中的位号不在该板面，请切换导出面");
    const pages = ids.map((face) =>
      sheet(data, {
        face,
        paper: paper.value,
        scale: scale.value,
        refs,
        layers: layers.value,
      }),
    );
    const filename = [
      data.name,
      data.title,
      printFace.value ? faceName(printFace.value) : "双面",
    ].join("-");
    if (kind === "pdf") download(await pdf(pages), filename + ".pdf");
    else
      download(
        new Blob([pages[0].svg], { type: "image/svg+xml;charset=utf-8" }),
        filename + ".svg",
      );
    menu.value = "";
  } catch (e) {
    printError.value = e.message;
  } finally {
    printing.value = false;
  }
}
const canExpand = document.fullscreenEnabled;
const initial = document.documentElement.outerHTML;
onMounted(() => {
  window.addEventListener("keydown", key);
});
</script>

<template>
  <div
    class="shell"
    :class="{ soldering: job.running }"
    @pointerdown="!$event.target.closest('.candidates') && (candidates = [])"
    @click="menu = ''"
  >
    <header :inert="!!job.dialog" v-if="job.running" class="workHead">
      <button @click="leave" aria-label="退出焊接">退出</button>
      <button class="saveState" @click="job.dialog = 'review'">
        #{{ job.board
        }}<small :class="{ failed: !store.saved }">{{
          store.saved ? "已保存到本机" : "仅本次有效"
        }}</small>
      </button>
      <button
        class="faceSwitch"
        @click="job.flipBoard"
        :disabled="!job.hasFace(job.other)"
      >
        {{ faceName(mode) }}{{ mode === 2 ? " · 镜像" : "" }}
        <Icon v-if="both" name="layers" />
      </button>
      <span class="workProgress" role="status"
        ><small>已焊</small>{{ job.done }} / {{ job.total }}</span
      >
      <button @click="job.dialog = 'review'">复查</button>
      <i
        :style="{ width: (job.total ? (100 * job.done) / job.total : 0) + '%' }"
      ></i>
    </header>
    <header :inert="!!job.dialog" v-else class="top">
      <div class="brand">
        <svg width="34" height="34" viewBox="0 0 36 36" fill="none">
          <rect width="36" height="36" rx="10" fill="#125b52" />
          <path
            d="M9 26V10H21A5 5 0 1 1 21 20H15V26M21 26H27"
            stroke="white"
            stroke-width="2.4"
            stroke-linecap="round"
          />
          <g fill="#72f5b7">
            <circle cx="9" cy="26" r="2.4" />
            <circle cx="15" cy="26" r="2.4" />
            <circle cx="27" cy="26" r="2.4" />
          </g></svg
        >PCBLink
      </div>
      <div class="crumb">
        <Icon name="board" /><strong>{{ data.name }}</strong
        ><span>/</span>{{ data.title }}
        <small class="revision">{{ data.revision }}</small>
      </div>
      <div class="actions">
        <button class="startJob" @click="job.started ? enter() : store.open()">
          {{ job.started ? "继续焊接" : "开始焊接" }}
        </button>
        <button
          v-if="warnings.length"
          class="warn"
          @click.stop="toggle('errors')"
        >
          <Icon name="alert" />{{ warnings.length }} 条提示
        </button>
        <aside class="popover notes" v-if="menu === 'errors'">
          <p v-for="w in warnings">{{ w }}</p>
        </aside>
        <button class="light" @click="expand" title="切换全屏">
          <Icon name="expand" />
        </button>
        <button class="exportBtn" title="导出装配图" @click.stop="showExport">
          <Icon name="print" /><span>装配图</span>
        </button>
        <aside class="popover exportBox" v-if="menu === 'export'" @click.stop>
          <div class="rowTitle">
            <h2>导出装配定位图</h2>
            <button @click="menu = ''" aria-label="关闭导出">
              <Icon name="close" />
            </button>
          </div>
          <label
            >板面<select v-model.number="printFace" aria-label="导出板面">
              <option :value="1">正面</option>
              <option :value="2">背面 · 水平镜像</option>
              <option :value="0">双面 · 分页</option>
            </select></label
          >
          <label
            >高亮<select v-model="scope" aria-label="高亮范围">
              <option value="all">不高亮</option>
              <option value="selected" :disabled="!selected.length">
                当前选中（{{ selected.length }}）
              </option>
              <option value="filtered">筛选结果（{{ matching.size }}）</option>
            </select></label
          >
          <label
            >纸张<select v-model="paper" aria-label="纸张">
              <option>A4</option>
              <option>A3</option>
            </select></label
          >
          <label
            >比例<select v-model="scale" aria-label="比例">
              <option value="fit">适应纸张</option>
              <option value="actual">原尺寸 1:1</option>
            </select></label
          >
          <p>
            按当前图层输出完整板框。双面 PDF 每面一页，SVG
            请逐面保存。打印时选择 100% 并核对 50 mm 校准尺。
          </p>
          <p v-if="printError" role="alert">{{ printError }}</p>
          <div class="fileActions">
            <button :disabled="printing || !printFace" @click="drawFile('svg')">
              保存 SVG</button
            ><button :disabled="printing" @click="drawFile('pdf')">
              {{ printing ? "正在生成…" : "保存 PDF" }}
            </button>
          </div>
        </aside>
        <button class="primary" @click="save" title="另存交互式 HTML">
          <Icon name="download" /><span>保存离线版</span>
        </button>
      </div>
    </header>
    <div class="workspace" :inert="!!job.dialog">
      <section v-if="!job.running" class="bom">
        <div class="filters">
          <div class="rowTitle">
            <h2>
              物料清单 <span>{{ projectCount }}</span>
            </h2>
            <span class="summary">{{ parts.length }} 个元件</span>
          </div>
          <label class="search"
            ><Icon name="search" /><input
              ref="query"
              v-model="search"
              aria-label="搜索"
              placeholder="搜索位号、型号、参数、封装…"
              @keyup.enter="list.length && select(list[0].i, list[0].refs)"
            /><button v-if="search" @click="search = ''" title="清除搜索">
              <Icon name="close" /></button
            ><kbd v-else>/</kbd></label
          >
          <div class="controls">
            <div class="seg">
              <button
                v-for="f in [0, 1, 2]"
                :class="{ on: side === f }"
                @click="chooseFace(f)"
              >
                {{ f ? faceName(f) : "全部" }}
              </button>
            </div>
            <label class="select"
              ><select aria-label="封装" v-model="pkg">
                <option value="">全部封装</option>
                <option v-for="s in packages">{{ s }}</option></select
              ><Icon name="down"
            /></label>
            <button
              v-if="filterOn"
              @click="resetFilters"
              title="清空筛选"
              class="reset"
            >
              <Icon name="reset" />
            </button>
          </div>
        </div>
        <div class="columns">
          <span>位号</span><span>参数 / 封装</span><span>数量</span>
        </div>
        <div class="scroll">
          <div
            v-for="g in list"
            :id="'row-' + g.i"
            :key="g.i"
            :class="['item', { chosen: active === g.i }]"
            tabindex="0"
            role="button"
            @click="select(g.i, g.refs)"
            @keydown.enter.self="select(g.i, g.refs)"
          >
            <div class="refs">
              <button
                v-for="r in g.refs"
                :class="{
                  bottom: byRef.get(r)?.face === 2,
                  hit: selected.includes(r),
                }"
                :title="
                  r +
                  (byRef.get(r)?.dnp ? ' · DNP 不贴装' : '') +
                  ' · ' +
                  (byRef.has(r) ? faceName(byRef.get(r).face) : '无位置')
                "
                @click.stop="select(g.i, [r])"
              >
                {{ r }}
              </button>
            </div>
            <div class="descr">
              <b :title="[g.value, g.model].filter(Boolean).join(' · ')">{{
                [g.value, g.model].filter(Boolean).join(" · ") || "—"
              }}</b><small :title="g.pkg">{{ g.pkg || "—" }}</small>
            </div>
            <strong class="qty">{{
              g.excluded
                ? "—"
                : g.refs.length === g.quantity
                  ? g.quantity
                  : g.refs.length + "/" + g.quantity
            }}</strong>
          </div>
          <div v-if="!list.length" class="empty">
            没有匹配的物料<button @click="resetFilters">清空筛选</button>
          </div>
        </div>
        <footer class="legend">
          <i />正面<i />背面<span
            >匹配 {{ matching.size }} / {{ parts.length }} 个位号</span
          >
        </footer>
      </section>
      <section class="drawing">
        <nav v-if="!job.running">
          <div class="seg">
            <button
              v-for="f in [1, 2, 0]"
              :data-mode="f"
              :class="{ on: mode === f }"
              @click="changeMode(f)"
            >
              <Icon :name="f === 0 ? 'layers' : f === 1 ? 'front' : 'back'" />{{
                f ? faceName(f) : "双面"
              }}
            </button>
          </div>
          <div class="spacer" />
          <div class="navZoom">
            <button title="缩小" @click="magnify(0.8)">
              <Icon name="minus" /></button
            ><button class="percent" title="适应窗口" @click="fit">
              {{ Math.round(zoom * 100) }}%</button
            ><button title="放大" @click="magnify(1.25)">
              <Icon name="plus" /></button
            ><button title="适应板框 (0)" @click="fit">
              <Icon name="fit" />
            </button>
          </div>
          <button class="layerBtn" @click.stop="toggle('layers')">
            <Icon name="sliders" />图层<Icon name="down" />
          </button>
          <aside class="popover" v-if="menu === 'layers'" @click.stop>
            <label v-for="(text, k) in options"
              ><input type="checkbox" v-model="layers[k]" />{{ text }}</label
            >
          </aside>
        </nav>
        <div class="panel" :class="{ stack: wide }">
          <div v-if="job.running" class="floatTools">
            <button @click="fit" aria-label="适应板框">
              <Icon name="fit" />
            </button>
            <button v-if="canExpand" @click="expand" aria-label="全屏开关">
              <Icon name="expand" />
            </button>
          </div>
          <div class="frame" v-for="f in faces" :key="f">
            <label class="badge"
              ><i :class="{ reverse: f === 2 }" />{{ faceName(f)
              }}<span>{{ facesParts[f - 1].length }}</span
              ><small v-if="f === 2">镜像</small></label
            >
            <svg
              :data-face="f"
              :viewBox="view"
              class="pcb"
              @pointerdown="begin"
              @pointermove="drag"
              @pointerup="end"
              @pointercancel="end"
              @lostpointercapture="end"
              @wheel.prevent="wheel"
              @pointerleave="hover = ''"
            >
              <g
                :transform="
                  f === 2 ? 'translate(' + 2 * cx + ' 0) scale(-1 1)' : ''
                "
              >
                <g class="art">
                  <path :d="shape" fill="#104b41" fill-rule="evenodd" />
                  <g v-show="layers.copper" v-html="sides[f - 1].fill"></g>
                  <g v-show="layers.copper" v-html="sides[f - 1].tracks"></g>
                  <g v-show="layers.pads" v-html="sides[f - 1].vias"></g>
                  <g v-show="layers.body" v-html="sides[f - 1].body"></g>
                  <g v-show="layers.pads" v-html="sides[f - 1].pads"></g>
                  <g v-html="holes"></g>
                  <g v-show="layers.silk" v-html="sides[f - 1].silk"></g>
                  <g v-html="outline"></g>
                </g>
                <g
                  v-for="p in facesParts[f - 1]"
                  :key="p.ref"
                  :data-ref="p.ref"
                  :class="[
                    'component',
                    {
                      selected: selected.includes(p.ref),
                      matched: !job.running && filterOn && matching.has(p.ref),
                      soldered: job.running && job.status.get(p.ref) === 'done',
                      shortage:
                        job.running && job.status.get(p.ref) === 'short',
                      hot: hover === p.ref,
                    },
                  ]"
                  @pointermove="tooltip($event, p)"
                  @pointerleave="hover = ''"
                  @keydown.enter="pick(p)"
                  tabindex="0"
                  role="button"
                  :aria-label="'定位 ' + p.ref"
                >
                  <polygon
                    :points="p.points"
                    vector-effect="non-scaling-stroke"
                  />
                </g>
                <g pointer-events="none">
                  <template v-if="layers.pads && layers.pins">
                    <text
                      v-for="pad in padLabels[f - 1]"
                      class="pin"
                      :transform="
                        'translate(' +
                        pad.x +
                        ' ' +
                        pad.y +
                        ') scale(' +
                        (f === 2 ? -1 : 1) +
                        ' 1)'
                      "
                      text-anchor="middle"
                      dominant-baseline="central"
                      :font-size="pad.size"
                    >
                      {{ pad.num }}
                    </text>
                  </template>
                  <template v-for="p in facesParts[f - 1]">
                    <text
                      v-if="
                        (job.running &&
                          ['short', 'done', 'skip'].includes(
                            job.status.get(p.ref),
                          )) ||
                        (layers.tags && (!p.nativeLabel || !layers.silk)) ||
                        selected.includes(p.ref)
                      "
                      :class="[
                        'label',
                        {
                          emph: selected.includes(p.ref),
                          completed:
                            job.running && job.status.get(p.ref) === 'done',
                          missing:
                            job.running && job.status.get(p.ref) === 'short',
                        },
                      ]"
                      :transform="
                        'translate(' +
                        p.x +
                        ' ' +
                        p.labelY +
                        ') scale(' +
                        (f === 2 ? -1 : 1) +
                        ' 1)'
                      "
                      text-anchor="middle"
                      :font-size="
                        Math.min(W / 51, Math.max(13, W / 58)) /
                        Math.pow(zoom, 0.58)
                      "
                    >
                      {{
                        job.running
                          ? { done: "✓ ", short: "! ", skip: "↷ " }[
                              job.status.get(p.ref)
                            ] || ""
                          : ""
                      }}{{ p.dnp ? p.ref + " DNP" : p.ref }}
                    </text>
                  </template>
                </g>
              </g>
            </svg>
          </div>
        </div>
        <div class="inspector" v-if="!job.running && current">
          <div class="infoIcon"><Icon name="chip" /></div>
          <div class="details">
            <b
              >{{ selected.join("、") }} <span>·</span>
              {{ current.value || current.model }}</b
            >
            <small v-if="masked"
              >此元件已被筛选隐藏
              <button @click="reveal">显示对应物料</button></small
            >
            <small v-else>{{
              [
                current.pkg,
                current.model,
                current.code,
                single
                  ? faceName(single.face) + " " + single.angle + "°"
                  : selected.length + " 个位置",
              ]
                .filter(Boolean)
                .join("  ·  ")
            }}</small>
          </div>
          <button class="locate" @click="locate" title="定位选中元件">
            <Icon name="focus" />定位
          </button>
          <button @click="deselect" title="取消选中 (Esc)">
            <Icon name="close" />
          </button>
        </div>
        <div class="inspector" v-else-if="!job.running">
          <div class="infoIcon"><Icon name="pointer" /></div>
          <div class="details">
            <b>点选元件或物料，查看对应位置</b
            ><small>滚轮缩放 · 拖动平移 · 按 Esc 复位</small>
          </div>
          <span class="counter">{{ data.pads.length }} 个焊盘</span>
        </div>
      </section>
      <section v-if="job.running" class="workCard">
        <div class="workNav">
          <button @click="job.dialog = 'queue'">
            <Icon name="layers" />本面队列 · {{ job.left }} 件
          </button>
          <button v-if="job.query" @click="job.filter('')">清除筛选</button>
          <button
            v-if="job.prior"
            @click="job.choose(job.prior.i, job.prior.pin)"
          >
            上一组
          </button>
        </div>
        <div class="workBody" :key="job.target.group">
          <template v-if="job.row">
            <div class="partTitle">
              <strong>{{
                job.row.value || job.row.model || job.chosen
              }}</strong><b>{{ job.row.pkg || "封装待核对" }}</b>
            </div>
            <p>
              {{
                [job.row.model, job.row.code].filter(Boolean).join(" · ") ||
                "未提供型号"
              }}
              · 本面待装 {{ job.pending.length }} ·
              {{ faceName(job.other) }}同料 {{ job.opposite.length }}
            </p>
            <div class="pinStrip">
              <button
                v-for="r in job.pending"
                :key="r"
                @click="job.pick(r)"
                :aria-pressed="r === job.pin"
              >
                {{ r }}
              </button>
              <b v-if="job.pin && job.state !== 'pending'"
                >{{ job.pin }} · {{ job.labels[job.state] }}</b
              >
              <button v-if="job.pin" @click="locate" title="定位">
                <Icon name="focus" />
              </button>
            </div>
          </template>
          <template v-else>
            <strong>{{
              job.finished
                ? "全部完成"
                : !job.total
                  ? "无待装元件"
                  : job.query
                    ? "当前筛选没有待装件"
                    : "本面队列已结束"
            }}</strong>
            <p v-if="job.review.length">
              另有 {{ job.review.length }} 个位号待核对
            </p>
            <p v-else>
              全板剩余 {{ job.total - job.done }} 件 · 进度仅依据人工标记
            </p>
          </template>
        </div>
        <div class="workActions">
          <template v-if="job.chosen && job.state === 'pending'">
            <div class="workPrimary">
              <button
                class="go"
                :disabled="job.locked"
                @click="job.change('done')"
              >
                完成 {{ job.chosen }}
              </button>
              <button
                v-if="job.pending.length > 1"
                :disabled="job.locked"
                @click="job.askBatch"
              >
                完成本面本组（{{ job.pending.length }} 件）
              </button>
            </div>
          </template>
          <div v-else-if="job.chosen" class="workPrimary">
            <button
              class="go"
              :disabled="job.locked"
              @click="job.change('pending')"
            >
              {{ job.state === "review" ? "确认应装" : "恢复待装" }}
              {{ job.chosen }}
            </button>
            <button
              v-if="job.state === 'review'"
              :disabled="job.locked"
              @click="job.change('omit')"
            >
              确认不装
            </button>
          </div>
          <button v-else-if="job.query" class="go" @click="job.filter('')">
            清除筛选并继续
          </button>
          <button v-else-if="job.otherCount" class="go" @click="job.flipBoard">
            翻到{{ faceName(job.other) }} · {{ job.otherCount }} 件
          </button>
          <button v-else class="go" @click="job.dialog = 'review'">
            查看全板复查清单
          </button>
          <div class="workSecondary">
            <button
              :disabled="job.locked || job.state !== 'pending'"
              @click="job.change('skip')"
            >
              跳过
            </button>
            <button
              :disabled="job.locked || job.state !== 'pending'"
              @click="job.change('short')"
            >
              缺料
            </button>
            <button :disabled="!job.history.length" @click="job.undo()">
              <Icon name="reset" />撤销
            </button>
          </div>
        </div>
      </section>
    </div>
    <div v-if="job.dialog" class="workShade" @click.self="job.dialog = ''">
      <section
        class="workDialog"
        role="dialog"
        aria-modal="true"
        :aria-label="job.dialog"
      >
        <div class="dialogTop">
          <strong>{{
            {
              start: "开始焊接",
              queue: "本面物料队列",
              review: "全板复查",
              flip: "确认翻板",
              undoFlip: "翻板并撤销",
              batch: "确认整组完成",
            }[job.dialog]
          }}</strong>
          <button aria-label="关闭对话框" @click="job.dialog = ''">
            <Icon name="close" />
          </button>
        </div>
        <template v-if="job.dialog === 'start'">
          <p>{{ data.name }} / {{ data.title }} · {{ data.revision }}</p>
          <label
            >实物板编号<input
              v-model="store.draft"
              maxlength="20"
              @input="store.message = ''"
          /></label>
          <div class="records">
            <button
              v-for="n in store.records"
              :aria-pressed="store.id === n"
              @click="
                store.draft = n;
                store.message = '';
              "
            >
              #{{ n }}
            </button>
            <button
              @click="
                store.draft = '';
                store.message = '';
              "
            >
              新建实物板
            </button>
          </div>
          <p v-if="store.older">其他版本的记录已保留，本版独立计数。</p>
          <p v-if="store.message" role="alert">{{ store.message }}</p>
          <p v-if="store.records.includes(store.id)">
            继续时恢复已保存的板面和位置。
          </p>
          <div class="workPrimary">
            <button
              v-for="f in [1, 2]"
              :aria-pressed="store.face === f"
              :disabled="!job.hasFace(f) || store.records.includes(store.id)"
              @click="store.face = f"
            >
              {{ faceName(f) }}{{ f === 2 ? " · 镜像" : "" }}
            </button>
          </div>
          <p>更换浏览器、地址或端口前请导出备份。</p>
          <button class="go" @click="enter" :disabled="!store.id">
            {{ store.records.includes(store.id) ? "继续焊接" : "进入焊接" }}
          </button>
          <label
            >导入进度 JSON（先填写相同编号）<input
              type="file"
              accept=".json"
              @change="
                priorMode = mode;
                store.restore($event.target);
              "
          /></label>
        </template>
        <template v-if="job.dialog === 'batch'">
          <p>{{ faceName(mode) }} · {{ job.row.value }} · {{ job.row.pkg }}</p>
          <strong>{{ job.batch.join("、") }}</strong>
          <button class="go" @click="job.change('done', true)">
            确认完成 {{ job.batch.length }} 件
          </button>
        </template>
        <template v-if="job.dialog === 'flip' || job.dialog === 'undoFlip'">
          <p>
            请将实物板 #{{ job.board }} 翻到{{ job.flip }}。{{
              job.flipTo.face === 2 ? "背面按镜像显示。" : ""
            }}{{
              job.dialog === "undoFlip"
                ? "确认后撤销上一次操作。"
                : "本次操作不会改变进度。"
            }}
          </p>
          <button class="go" @click="job.confirmFlip">
            已翻到{{ job.flip }}
          </button>
        </template>
        <template v-if="job.dialog === 'queue'">
          <input
            :value="job.query"
            placeholder="搜索位号、封装、型号或参数"
            @input="
              job.filter($event.target.value);
              job.dialog = 'queue';
            "
          />
          <div class="workList">
            <button v-for="g in job.queue" :key="g.i" @click="job.choose(g.i)">
              <b>{{ groups[g.i].value }} · {{ groups[g.i].pkg }}</b
              ><span>{{ g.refs.join("、") }}</span>
            </button>
            <p v-if="!job.queue.length">没有符合条件的待装件</p>
          </div>
          <button
            v-if="job.query"
            @click="
              job.filter('');
              job.dialog = 'queue';
            "
          >
            清除筛选
          </button>
        </template>
        <template v-if="job.dialog === 'review'">
          <p>
            全板已焊 {{ job.done }} / {{ job.total }} · 待核对
            {{ job.review.length }} · 仅依据人工标记
          </p>
          <div class="records">
            <button @click="store.backup">导出进度 JSON</button
            ><button
              @click="
                leave();
                store.open();
              "
            >
              换板 / 导入
            </button>
          </div>
          <div class="workList">
            <button v-for="r in job.attention" :key="r" @click="job.pick(r)">
              <b>{{ r }} · {{ faceName(byRef.get(r).face) }}</b
              ><span>{{ job.labels[job.status.get(r)] }}</span>
            </button>
            <p v-if="!job.attention.length">没有待复查项</p>
          </div>
        </template>
      </section>
    </div>
    <div class="candidates" v-if="candidates.length > 1">
      重叠元件
      <button
        v-for="r in candidates"
        @click="
          pick(byRef.get(r));
          candidates = [];
        "
      >
        {{ r }}
      </button>
    </div>
    <div class="tip" v-if="hover && tip" :style="tip">
      <b>{{ hover }}</b> {{ groups[byRef.get(hover).group].value
      }}<small>{{ groups[byRef.get(hover).group].pkg }}</small>
    </div>
  </div>
</template>
