import { computed, reactive, ref, shallowRef } from "vue";

type Part = { ref: string; group: number; face: number; dnp?: boolean };
type Row = {
  refs: string[];
  value: string;
  pkg: string;
  code: string;
  model: string;
  maker: string;
  excluded?: boolean;
};
type State = "pending" | "done" | "skip" | "short" | "review" | "omit";
type Target = { face: number; group: number; pin: string };
type View = { zoom: number; x: number; y: number };
type Step = {
  target: Target;
  previous: [string, State][];
  query: string;
  view: View;
};
export function solder(
  parts: Part[],
  groups: Row[],
  navigate: (
    face: number,
    group: number,
    refs: string[],
    focus: boolean,
    view?: View,
  ) => void,
  viewport: () => View,
) {
  const byRef = new Map(parts.map((p) => [p.ref, p]));
  const natural = new Intl.Collator("zh-CN", { numeric: true });
  const ordered = groups.map((g) =>
    g.refs
      .filter((r) => byRef.has(r) && !byRef.get(r)?.dnp)
      .sort(natural.compare),
  );
  const refs = ordered.flat();
  const status = reactive(
    new Map<string, State>(
      refs.map((r) => [
        r,
        groups[byRef.get(r)!.group].excluded ? "review" : "pending",
      ]),
    ),
  );
  const labels = {
    pending: "待装",
    done: "已焊",
    skip: "跳过",
    short: "缺料",
    review: "待核对",
    omit: "不装",
  };
  const board = ref("001"),
    running = ref(false),
    started = ref(false),
    dialog = ref(""),
    query = ref("");
  const target = ref<Target>({
    face: parts.some((p) => p.face === 1 && !p.dnp && !groups[p.group].excluded)
      ? 1
      : 2,
    group: -1,
    pin: "",
  });
  if (
    !parts.some(
      (p) =>
        p.face === target.value.face && !p.dnp && !groups[p.group].excluded,
    )
  )
    target.value.face = parts[0].face;
  const history = reactive<Step[]>([]);
  const resumeView = shallowRef<View>();
  const flipTo = shallowRef<Target>();
  const batch = shallowRef<string[]>([]);
  const locked = ref(false);
  const total = computed(
    () =>
      refs.filter((r) => !["omit", "review"].includes(status.get(r)!)).length,
  );
  const done = computed(
    () => refs.filter((r) => status.get(r) === "done").length,
  );
  const review = computed(() => refs.filter((r) => status.get(r) === "review"));
  const finished = computed(
    () => total.value > 0 && done.value === total.value && !review.value.length,
  );
  const visible = computed(() => {
    const q = query.value.trim().toLowerCase();
    const exact = q && refs.some((r) => r.toLowerCase() === q);
    return new Set(
      refs.filter((r) => {
        const g = groups[byRef.get(r)!.group];
        return exact
          ? r.toLowerCase() === q
          : !q ||
              [r, g.value, g.pkg, g.code, g.model, g.maker].some((v) =>
                v?.toLowerCase().includes(q),
              );
      }),
    );
  });
  function onFace(r: string, face: number) {
    return byRef.get(r)?.face === face;
  }
  function available(r: string, face: number) {
    return (
      onFace(r, face) && status.get(r) === "pending" && visible.value.has(r)
    );
  }
  function queueFor(face: number) {
    return ordered
      .map((rs, i) => ({ i, refs: rs.filter((r) => available(r, face)) }))
      .filter((g) => g.refs.length);
  }
  const queue = computed(() => queueFor(target.value.face));
  const other = computed(() => 3 - target.value.face);
  const otherCount = computed(() =>
    queueFor(other.value).reduce((n, g) => n + g.refs.length, 0),
  );
  const left = computed(() =>
    queue.value.reduce((n, g) => n + g.refs.length, 0),
  );
  const row = computed(() => groups[target.value.group]);
  const groupRefs = computed(() => ordered[target.value.group] || []);
  const pending = computed(() =>
    groupRefs.value.filter((r) => available(r, target.value.face)),
  );
  const opposite = computed(() =>
    groupRefs.value.filter(
      (r) => onFace(r, other.value) && status.get(r) === "pending",
    ),
  );
  const pin = computed(() => target.value.pin);
  const chosen = computed(() => pin.value || pending.value[0]);
  const state = computed(() => status.get(chosen.value));
  const attention = computed(() =>
    refs.filter((r) => !["done", "omit"].includes(status.get(r)!)),
  );
  const prior = computed(() => {
    const i = target.value.group < 0 ? ordered.length : target.value.group;
    for (let j = i - 1; j >= 0; j--) {
      const r = ordered[j].find(
        (r) => onFace(r, target.value.face) && visible.value.has(r),
      );
      if (r)
        return {
          i: j,
          pin: ordered[j].some((r) => available(r, target.value.face)) ? "" : r,
        };
    }
  });
  const flip = computed(() => (flipTo.value?.face === 1 ? "正面" : "背面"));
  function move(t: Target, view?: View) {
    dialog.value = "";
    if (t.pin && !visible.value.has(t.pin)) query.value = "";
    target.value = t;
    const selection = t.pin ? [t.pin] : pending.value;
    navigate(t.face, t.group, selection, !!t.pin, view);
  }
  function choose(i: number, pin = "", face = target.value.face) {
    const t = { group: i, pin, face };
    if (face !== target.value.face) {
      flipTo.value = t;
      dialog.value = "flip";
    } else move(t);
  }
  function flipBoard() {
    choose(queueFor(other.value)[0]?.i ?? -1, "", other.value);
  }
  function confirmFlip() {
    if (dialog.value === "undoFlip") {
      undo(true);
      return;
    }
    if (flipTo.value) move(flipTo.value);
  }
  function pick(r: string) {
    const p = byRef.get(r);
    if (!p || !status.has(r)) return;
    choose(p.group, pin.value === r && pending.value.length ? "" : r, p.face);
  }
  function filter(value: string) {
    query.value = value;
    const first = queue.value[0];
    choose(first?.i ?? -1);
  }
  function start() {
    if (!board.value.trim()) return;
    board.value = board.value.trim();
    started.value = running.value = true;
    filter("");
  }
  function exit() {
    resumeView.value = viewport();
    running.value = false;
    dialog.value = "";
  }
  function resume() {
    running.value = true;
    move(target.value, resumeView.value);
  }
  function remember(changed: string[]) {
    history.push({
      previous: changed.map((r) => [r, status.get(r)!]),
      target: { ...target.value },
      query: query.value,
      view: viewport(),
    });
    if (history.length > 100) history.shift();
  }
  function undo(confirmed = false) {
    const previous = history.at(-1);
    if (
      previous &&
      previous.target.face !== target.value.face &&
      confirmed !== true
    ) {
      flipTo.value = previous.target;
      dialog.value = "undoFlip";
      return;
    }
    const last = history.pop();
    if (!last) return;
    for (const [r, state] of last.previous) status.set(r, state);
    query.value = last.query;
    move(last.target, last.view);
  }
  function change(next: State, many = false) {
    if (locked.value) return;
    const eligible = new Set(pending.value);
    const changed = many
      ? batch.value.filter((r) => eligible.has(r))
      : [chosen.value];
    if (
      !changed.length ||
      changed.some((r) => !status.has(r) || status.get(r) === next)
    )
      return;
    if (
      next !== "pending" &&
      next !== "omit" &&
      changed.some((r) => !eligible.has(r))
    )
      return;
    if (
      many &&
      (dialog.value !== "batch" || changed.length !== batch.value.length)
    )
      return;
    if (next === "omit" && state.value !== "review") return;
    remember(changed);
    for (const r of changed) status.set(r, next);
    // The next component can appear underneath the same finger.
    locked.value = true;
    setTimeout(() => (locked.value = false), 350);
    if (next === "pending") {
      choose(target.value.group, changed[0]);
      return;
    }
    const same = pending.value;
    if (same.length) {
      const index = groupRefs.value.indexOf(changed[0]);
      choose(
        target.value.group,
        same.find((r) => groupRefs.value.indexOf(r) > index) || same[0],
      );
      return;
    }
    const following =
      queue.value.find((g) => g.i > target.value.group) ?? queue.value[0];
    choose(following?.i ?? -1);
  }
  function askBatch() {
    if (!pending.value.length || locked.value) return;
    batch.value = [...pending.value];
    dialog.value = "batch";
  }
  return reactive({
    board,
    running,
    started,
    dialog,
    query,
    target,
    status,
    labels,
    total,
    done,
    review,
    finished,
    queue,
    left,
    other,
    otherCount,
    row,
    pending,
    opposite,
    pin,
    chosen,
    state,
    attention,
    prior,
    flip,
    batch,
    locked,
    history,
    choose,
    flipBoard,
    confirmFlip,
    pick,
    filter,
    start,
    exit,
    resume,
    undo,
    change,
    askBatch,
    faceOf: (r:string)=>byRef.get(r)?.face,
    hasFace: (f: number) => parts.some((p) => p.face === f),
    flipTo,
  });
}
