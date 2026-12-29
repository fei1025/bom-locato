import { computed, ref, watch } from "vue";
import { download } from "./download";
import type { solder } from "./solder";

export function progress(
  job: ReturnType<typeof solder>,
  design: string,
  version: string,
) {
  const initial = new Map(job.status);
  const prefix = "PCBLink/1/" + design + "/";
  const scope = prefix + version + "/";
  const records = ref<string[]>([]),
    draft = ref("001"),
    face = ref(job.target.face);
  const message = ref(""),
    older = ref(false),
    saved = ref(false);
  const id = computed(() => draft.value.trim());
  const valid = (s: string) =>
    typeof s === "string" &&
    !!s &&
    s === s.trim() &&
    s.length <= 20 &&
    !/[\x00-\x1f]/.test(s);
  function snapshot() {
    return {
      format: "PCBLink/1",
      design,
      version,
      board: job.board,
      face: job.target.face,
      current: job.chosen || "",
      pinned: !!job.pin,
      states: [...job.status],
    };
  }
  type RecordData = ReturnType<typeof snapshot>;
  function parse(raw: string): RecordData {
    const d = JSON.parse(raw);
    if (
      d?.format !== "PCBLink/1" ||
      d.design !== design ||
      d.version !== version ||
      !valid(d.board) ||
      d.board !== id.value ||
      ![1, 2].includes(d.face) ||
      !job.hasFace(d.face) ||
      !Array.isArray(d.states) ||
      d.states.length !== initial.size
    )
      throw Error();
    const seen = new Set();
    for (const pair of d.states) {
      if (!Array.isArray(pair) || pair.length !== 2) throw Error();
      const [r, s] = pair;
      if (
        !initial.has(r) ||
        seen.has(r) ||
        typeof s !== "string" ||
        !Object.hasOwn(job.labels, s) ||
        (["review", "omit"].includes(s) && initial.get(r) !== "review")
      )
        throw Error();
      seen.add(r);
    }
    if (typeof d.pinned !== "boolean") throw Error();
    if (
      d.current !== "" &&
      (!seen.has(d.current) || job.faceOf(d.current) !== d.face)
    )
      throw Error();
    return d;
  }
  function open() {
    records.value = [];
    older.value = false;
    message.value = "";
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)!;
        if (k.startsWith(scope)) records.value.push(k.slice(scope.length));
        else if (k.startsWith(prefix)) older.value = true;
      }
      records.value.sort();
    } catch {
      message.value = "存储不可用，仅本次有效";
    }
    draft.value = job.started ? job.board : records.value[0] || "001";
    face.value = job.target.face;
    job.dialog = "start";
  }
  function save() {
    if (!job.started) return;
    try {
      localStorage.setItem(scope + job.board, JSON.stringify(snapshot()));
      saved.value = true;
    } catch {
      saved.value = false;
    }
  }
  watch(() => [job.target, Array.from(job.status)], save);
  function begin(d?: RecordData) {
    job.board = id.value;
    job.history.splice(0);
    for (const [r, s] of d?.states ?? initial) job.status.set(r, s);
    job.target = { face: d?.face ?? face.value, group: -1, pin: "" };
    job.start();
    if (d?.current) {
      job.pick(d.current);
      if (!d.pinned && job.pending.includes(d.current))
        job.choose(job.target.group);
    }
  }
  function discardAllowed() {
    return (
      !job.started ||
      saved.value ||
      confirm("当前板未保存。换板会丢失进度，确定已导出备份并继续？")
    );
  }
  function load() {
    if (!valid(id.value)) return;
    if (job.started && id.value === job.board) {
      job.resume();
      return;
    }
    let raw;
    try {
      raw = localStorage.getItem(scope + id.value);
    } catch {
      if (job.started) {
        message.value = "存储不可用，请先备份当前板";
        return;
      }
    }
    try {
      const next = raw == null ? undefined : parse(raw);
      if (discardAllowed()) begin(next);
    } catch {
      message.value = "记录损坏，已保留原记录。请换编号或导入备份。";
    }
  }
  function backup() {
    download(
      new Blob([JSON.stringify(snapshot())], { type: "application/json" }),
      "PCBLink-" + job.board.replace(/[^\w一-龥-]/g, "_") + ".json",
    );
  }
  async function restore(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      if (file.size > 8000000) throw Error();
      const d = parse(await file.text());
      if (job.dialog !== "start" || !discardAllowed()) return;
      const count = d.states.filter(([, s]) => s === "done").length;
      if (
        confirm(
          "导入 #" +
            d.board +
            " · " +
            (d.face === 1 ? "正面" : "背面") +
            " · 已焊 " +
            count +
            " 件？将替换该编号的现有进度。",
        )
      )
        begin(d);
    } catch {
      message.value = "备份格式、工程、板、版本、编号或位号不匹配，未导入。";
    }
  }
  return {
    open,
    load,
    backup,
    restore,
    draft,
    face,
    records,
    message,
    older,
    saved,
    id,
  };
}
