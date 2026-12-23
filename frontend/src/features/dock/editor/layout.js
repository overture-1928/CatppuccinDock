import { SaxesParser } from "saxes";

/** @typedef {{width:number,height:number,pages:string[],palette:string|null,parts:object[]}} FreeLayout */
export const id = () => crypto.randomUUID();
export const paints = [
  "shared",
  "accent",
  "text",
  "subtext",
  "blue",
  "teal",
  "green",
  "yellow",
  "peach",
  "red",
  "mauve",
  "lavender",
];
export const kinds = {
  text: "글자",
  icon: "아이콘",
  value: "지표",
  chart: "그래프",
  bar: "진행률",
  image: "이미지",
  button: "버튼",
  switch:"스위치", slider:"슬라이더",dial:"다이얼",check:"체크박스",
};
export function part(kind, x = 16, y = 12, patch = {}) {
  return {
    id: id(),
    page: 0,
    kind,
    x,
    y,
    w: kind === "icon" ? 36 : 140,
    h: 36,
    label: kind === "button" ? "다음 화면" : kind === "text" ? "제목" : "",
    symbol: "chart",
    color: "shared",
    size: 0,
    index: 0,
    maxValue: 100,
    highlight: "red",
    limit: null,
    series: [],
    action: kind === "button" ? "next" : "",
    dest: "",
    to: 0,
    group: "",
    hidden: false,
    locked: false,
    image: "",
    ...patch,
  };
}
export const fresh = () => ({ width: 480, height: 180, pages: ["요약"], palette: null, parts: [] });
export function starter() {
  return {
    ...fresh(),
    parts: [
      part("icon", 18, 15, { symbol: "energy", color: "shared", size: 23 }),
      part("text", 59, 15, { label: "시스템 현황", size: 18, color: "subtext", w: 300 }),
      part("value", 20, 59, { size: 44, w: 220, h: 60 }),
      part("chart", 250, 45, { w: 210, h: 77 }),
      part("bar", 22, 143, { w: 436, h: 15 }),
    ],
  };
}
const clip = (n, low, high) => Math.max(low, Math.min(high, Math.round(n)));
export function fit(design, p) {
  const w = clip(p.w, 12, design.width),
    h = clip(p.h, 12, design.height);
  return { ...p, w, h, x: clip(p.x, 0, design.width - w), y: clip(p.y, 0, design.height - h) };
}
export function drag(design, source, dx, dy, resizing) {
  if (source.locked) return design;
  const match = (p) =>
    p.id === source.id || (source.group && source.group === p.group && p.page === source.page && !resizing);
  const members = design.parts.filter(match);
  if (members.some((p) => p.locked)) return design;
  const x = clip(
    dx,
    -Math.min(...members.map((p) => p.x)),
    design.width - Math.max(...members.map((p) => p.x + p.w)),
  );
  const y = clip(
    dy,
    -Math.min(...members.map((p) => p.y)),
    design.height - Math.max(...members.map((p) => p.y + p.h)),
  );
  return {
    ...design,
    parts: design.parts.map((p) =>
      !match(p)
        ? p
        : resizing
          ? { ...p, w: clip(p.w + dx, 12, design.width - p.x), h: clip(p.h + dy, 12, design.height - p.y) }
          : { ...p, x: p.x + x, y: p.y + y },
    ),
  };
}
export function without(design, ids) {
  return design.parts
    .filter((p) => !ids.includes(p.id))
    .map((p) => (ids.includes(p.dest) ? { ...p, dest: "", action: "" } : p));
}
export function changePage(design, n) {
  const parts = without(
    design,
    design.parts.filter((p) => p.page === n).map((p) => p.id),
  );
  return {
    ...design,
    pages: design.pages.filter((_, i) => i !== n),
    parts: parts.map((p) => ({
      ...p,
      page: p.page - (p.page > n ? 1 : 0),
      to: p.to === n ? 0 : p.to - (p.to > n ? 1 : 0),
    })),
  };
}
export function press(design, state, button) {
  const { action, dest, to } = button;
  if (action === "page" || action === "next")
    return { ...state, page: action === "page" ? to : (state.page + 1) % design.pages.length };
  const part = design.parts.find((p) => p.id === dest);
  if (!part) return state;
  if (action === "data") return { ...state, indices: { ...state.indices, [dest]: to } };
  const before = state.hidden[dest] ?? part.hidden;
  return { ...state, hidden: { ...state.hidden, [dest]: action === "toggle" ? !before : action === "hide" } };
}
export function project(design, order) {
  return {
    ...design,
    ...(design.sizes && { sizes: Object.fromEntries(Object.entries(design.sizes).map(([key,value])=>[key,project(value,order)])) }),
    ...(design.rule && {rule:order.includes(design.rule.index)?{...design.rule,index:order.indexOf(design.rule.index)}:null}),
    ...(design.repeat!=null && {repeat:order.includes(design.repeat)?order.indexOf(design.repeat):null}),
    parts: design.parts.map((p) => {
      const i = order.indexOf(p.index),
        to = order.indexOf(p.to);
      return { ...p, index: i === -1 ? p.index : i, to: p.action === "data" && to !== -1 ? to : p.to };
    }),
  };
}
export function csv(text) {
  const rows = [];
  let quoted = false,
    value = "",
    row = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') {
        value += ch;
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (ch === "," || ch === "\n")) {
      row.push(value.trim());
      value = "";
      if (ch === "\n") {
        rows.push(row);
        row = [];
      }
    } else value += ch;
    if (row.length > 120 || rows.length > 2500) throw Error("행 또는 열을 줄여 주세요.");
  }
  if (quoted) throw Error("따옴표를 확인하세요.");
  rows.push([...row, value.trim()]);
  const names = rows.shift();
  if (names.some((k) => !k) || new Set(names).size !== names.length)
    throw Error("열 이름이 없거나 중복됩니다.");
  return rows.map((r) => Object.fromEntries(names.map((k, i) => [k, r[i] || ""])));
}
export function extract(text, mode) {
  if (!text.trim() || text.length > 280000) throw Error("입력은 28만 자 이내입니다.");
  const columns = new Map();
  let points = 0;
  function push(k, v) {
    if (!["string", "number", "boolean"].includes(typeof v)) return;
    if (++points > 50000 || columns.size > 350) throw Error("필드 수를 줄여 주세요.");
    if (!columns.has(k)) columns.set(k, []);
    columns.get(k).push(v);
  }
  function visit(v, k, depth) {
    if (depth > 18) throw Error("중첩이 너무 깊습니다.");
    if (Array.isArray(v)) v.forEach((item) => visit(item, k + "[]", depth + 1));
    else if (v && typeof v === "object")
      Object.entries(v).forEach(([key, x]) => visit(x, k + "." + key, depth + 1));
    else push(k, v);
  }
  if (mode === "XML") {
    if (/<!doctype|<!entity/i.test(text)) throw Error("외부 선언 없는 XML을 사용하세요.");
    const parser = new SaxesParser();
    const stack = [];
    parser.on("error", () => { throw Error("XML 구문을 확인하세요."); });
    parser.on("doctype", () => { throw Error("외부 선언 없는 XML을 사용하세요."); });
    parser.on("opentag", ({ name, attributes }) => {
      if (stack.length > 18) throw Error("XML이 너무 깊습니다.");
      const parent = stack.at(-1);
      if (parent) parent.leaf = false;
      const path = (parent?.path || "") + "/" + name;
      for (const [key, value] of Object.entries(attributes)) push(path + "/@" + key, value);
      stack.push({ path, leaf: true, value: "" });
    });
    function append(chunk) {
      if (stack.length) stack.at(-1).value += chunk;
    }
    parser.on("text", append);
    parser.on("cdata", append);
    parser.on("closetag", () => {
      const node = stack.pop();
      if (node.leaf) push(node.path, node.value);
    });
    parser.write(text).close();
  } else visit(mode === "CSV" ? csv(text.trim()) : JSON.parse(text), "$", 0);
  if (!columns.size) throw Error("열을 찾지 못했습니다.");
  return columns;
}
export function reduceSeries(values, method, scale) {
  const series = values
    .filter((v) => String(v).trim() !== "")
    .map((v) => Number(v) * scale)
    .filter((v) => Number.isFinite(v) && Math.abs(v) <= 1e12);
  const sum = series.reduce((a, b) => a + b, 0);
  const n = series.length;
  const value =
    method === "count"
      ? values.length
      : !n
        ? undefined
        : { sum, mean: sum / n, min: Math.min(...series), max: Math.max(...series), last: series[n - 1] }[
            method
          ];
  return { value, series: series.slice(-256), skipped: values.length - n };
}
