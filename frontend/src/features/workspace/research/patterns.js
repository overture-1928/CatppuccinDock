const letters = "ABCDEF";
const score = (x) =>
  JSON.stringify(x, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
const equal = (a, b) => score(a) === score(b);
export const customItems = (widgets) =>
  widgets.filter((w) => w.widget_type === "custom.canvas" && Array.isArray(w.config?.blocks));
export function blueprint(w) {
  const { blocks, columns, summary = null, detail = null } = w.config;
  return {
    source: w.id,
    columns,
    summary,
    detail,
    blocks: blocks.map(({ kind, color, content, decimals, display, wide }) => ({
      kind,
      color,
      formula: kind === "formula" ? content : "",
      decimals,
      display,
      wide,
    })),
  };
}
export function applyPattern(child, parent, copy = false) {
  const base = child.config.blueprint,
    next = blueprint(parent);
  const config = { ...child.config, blueprint: next };
  const changed = [],
    saved = [],
    skip = [];
  function assign(to, prop, old, fresh, label) {
    if (equal(old, fresh) && !copy) return;
    if (!copy && !equal(to[prop] ?? null, old ?? null)) {
      if (!equal(to[prop], fresh)) saved.push(label);
      return;
    }
    if (equal(to[prop], fresh)) return;
    if (fresh == null) delete to[prop];
    else to[prop] = fresh;
    changed.push(label);
  }
  assign(config, "columns", base?.columns, next.columns, "열 수");
  for (const key of ["summary", "detail"]) {
    const a = base?.[key],
      b = next[key],
      mine = config[key];
    if (a && b && mine) {
      const part = (config[key] = { ...mine });
      for (const k of Object.keys(b))
        assign(part, k, a[k], b[k], (key === "detail" ? "상세" : "요약") + " · " + k);
    } else assign(config, key, a, b, key === "detail" ? "상세" : "요약");
  }
  config.blocks = config.blocks.map((block, i) => {
    const a = base?.blocks[i],
      b = next.blocks[i],
      item = { ...block };
    if (!b || b.kind !== item.kind || (!copy && a?.kind !== b.kind)) {
      skip.push(letters[i]);
      return item;
    }
    for (const [field, label] of [
      ["color", "색상"],
      ["display", "표시"],
      ["wide", "너비"],
      ["decimals", "소수점"],
      ["formula", "계산식"],
    ]) {
      if (field === "formula" && (b.kind !== "formula" || item.measure)) continue;
      assign(item, field === "formula" ? "content" : field, a?.[field], b[field], letters[i] + " · " + label);
    }
    return item;
  });
  return { widget: { ...child, config }, changed, saved, skip, dirty: !equal(base, next) };
}

export function definitions(widgets) {
  return customItems(widgets).flatMap((w) =>
    w.config.blocks.flatMap((b, i) =>
      b.definition
        ? [{ ...b.definition, widget: w.id, index: i, source: w, id: w.id + "." + b.definition.key }]
        : [],
    ),
  );
}
export function components(d) {
  const rows = d.source.config.blocks,
    include = new Set();
  function walk(i) {
    const b = rows[i];
    if (!b || b.measure || b.extract || b.kind === "text" || b.kind === "app")
      throw Error("참조·결합·텍스트 항목은 원본으로 쓸 수 없습니다.");
    if (include.has(i)) return;
    include.add(i);
    if (b.kind === "formula")
      for (const letter of b.content.match(/[A-F]/g) || []) {
        const pos = letters.indexOf(letter);
        if (pos >= i) throw Error("먼저 계산식을 확인하세요.");
        walk(pos);
      }
  }
  walk(d.index);
  return [...include].sort((a, b) => a - b);
}
function remap(content, indexes, places) {
  return content.replace(/[A-F]/g, (letter) => {
    const i = indexes.indexOf(letters.indexOf(letter));
    if (i < 0 || places[i] == null) throw Error("계산식의 원본이 달라졌습니다.");
    return letters[places[i]];
  });
}
export function bindDefinition(d, blocks, group, refresh = false) {
  const indexes = components(d);
  const existing = blocks
    .map((b, i) => ({ b, i }))
    .filter((v) => v.b.measure?.group === group)
    .sort((a, b) => a.b.measure.slot - b.b.measure.slot);
  const places = refresh ? existing.map((v) => v.i) : indexes.map((_, n) => blocks.length + n);
  if (
    refresh &&
    (existing.length !== indexes.length ||
      existing.some(
        ({ b, i }, j) =>
          b.measure.slot !== j ||
          b.measure.widget !== d.widget ||
          b.measure.key !== d.key ||
          (j > 0 && i <= places[j - 1]),
      ))
  )
    throw Error("참조 구성이 바뀌었습니다. 연결을 해제하고 다시 넣으세요.");
  if (!refresh && blocks.length + indexes.length > 6)
    throw Error("빈 칸 " + indexes.length + "개가 필요합니다.");
  const next = [...blocks];
  for (const [n, pos] of indexes.entries()) {
    const source = d.source.config.blocks[pos];
    const now = next[places[n]];
    const b = { ...(now || source), measure: { widget: d.widget, key: d.key, group, slot: n } };
    delete b.definition;
    if (!now)
      for (const key of [
        "action",
        "jump",
        "target",
        "extract",
        "querySource",
        "format",
        "image",
        "diagnosis",
      ])
        delete b[key];
    for (const key of ["kind", "field", "server", "content", "amount", "unit", "querySource"]) {
      if (source[key] != null) b[key] = source[key];
      else delete b[key];
    }
    if (!now) {
      delete b.page;
      if (pos !== d.index) b.visible = "detail";
      else b.label = d.name.slice(0, 40);
    }
    if (b.kind === "formula") b.content = remap(b.content, indexes, places);
    if (b.kind === "number" && b.display === "trend") b.display = "number";
    next[places[n]] = b;
  }
  return next;
}
export function usersOf(d, widgets) {
  return customItems(widgets).filter((w) =>
    w.config.blocks.some((b) => b.measure?.widget === d.widget && b.measure.key === d.key),
  );
}
export function measurePlan(d, widgets) {
  return usersOf(d, widgets).map((w) => {
    const groups = new Set(
      w.config.blocks
        .filter((b) => b.measure?.widget === d.widget && b.measure.key === d.key)
        .map((b) => b.measure.group),
    );
    let blocks = w.config.blocks;
    try {
      for (const group of groups) blocks = bindDefinition(d, blocks, group, true);
      const dirty = blocks.some((b, i) =>
        Object.keys({ ...b, ...w.config.blocks[i] }).some((k) => !equal(b[k], w.config.blocks[i][k])),
      );
      return { widget: { ...w, config: { ...w.config, blocks } }, dirty };
    } catch (e) {
      return { widget: w, issue: e.message };
    }
  });
}

const publicFields = {
  field: "항목",
  label: "이름",
  display: "표시",
  wide: "가로 확장",
  color: "색상",
  decimals: "소수점",
  maximum: "최댓값",
  unit: "단위",
  page: "페이지",
  conditional: "조건",
  comparison: "비교",
  threshold: "기준",
  warning: "경고",
  icon: "아이콘",
  title: "제목",
  columns: "열 수",
};

export function marketPlan(w, base, release, imports, choices = {}) {
  const changes = [];
  const property = (before, current, fresh, key, prefix) => {
    if (equal(fresh, before) || equal(fresh, current)) return current;
    const conflict = !equal(before, current);
    const id = prefix + "." + key;
    changes.push({ id, label: prefix + " · " + publicFields[key], conflict, mine: current, incoming: fresh });
    return (choices[id] ?? !conflict) ? fresh : current;
  };
  const config = { ...w.config, publication: { key: release.key, version: release.version } };
  const title = property(base.title, w.title, release.title, "title", "위젯");
  config.columns = property(base.columns, config.columns, release.columns, "columns", "위젯");
  const blocks = [];
  for (let i = 0; i < Math.max(base.blocks.length, release.blocks.length, config.blocks.length); i++) {
    const before = base.blocks[i],
      mine = config.blocks[i],
      fresh = release.blocks[i],
      letter = letters[i];
    // Changed kinds and removals require explicit consent. Never reuse a query on another service.
    if (
      !mine ||
      !before ||
      !fresh ||
      mine.kind !== before.kind ||
      mine.kind !== fresh.kind ||
      mine.measure ||
      mine.definition
    ) {
      const id = letter + ".row";
      if (!equal(before, fresh))
        changes.push({
          id,
          label: letter + " · 항목 구성",
          mine: mine?.label,
          incoming: fresh?.label,
          conflict: true,
          row: i,
        });
      if (!equal(before, fresh) && choices[id]) {
        if (fresh) blocks.push(imports[i]);
      } else if (mine) blocks.push(mine);
      continue;
    }
    const item = { ...mine };
    for (const k of Object.keys(publicFields)) {
      if (["title", "columns"].includes(k)) continue;
      const value = property(before[k], mine[k], fresh[k], k, letter);
      if (value == null) delete item[k];
      else item[k] = value;
    }
    blocks.push(item);
  }
  config.blocks = blocks;
  return { widget: { ...w, title, config }, changes };
}
