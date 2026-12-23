import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { available, useGrids, Mini } from "../../dock/activity/Layout";
import { api } from "../../../shared/lib/api";
import { downloadText } from "../collections";
import { Sources, blankChoice } from "../../widgets/templates/Collection";
import { defaults, scripts, options } from "../../workspace/research/readability";
import { apps } from "../../apps/catalog";

const labels = { desktop: "PC", mobile: "모바일", tablet: "태블릿" };
const keys = Object.keys(defaults);
const choices = {
  hand: ["left", "right", "off"],
  screen: ["auto", "mobile", "desktop", "wall"],
  readChart: ["line", "text", "table"],
};
function inputs(source = {}) {
  const out = {};
  for (const id of keys) {
    const value = source[id] ?? defaults[id];
    const [min, max] =
      { press: [260, 1200], drag: [4, 36], guard: [0, 800] }[id] ||
      (id.endsWith("Base") ? [-12, 12] : [80, 175]);
    const valid =
      typeof value === typeof defaults[id] &&
      (typeof value === "number"
        ? Number.isFinite(value) && value >= min && value <= max
        : typeof value === "boolean" ||
          (
            choices[id] || (Object.hasOwn(scripts, id) ? ["", ...options(id)] : ["system", "off", "light"])
          ).includes(value));
    out[id] = valid ? value : defaults[id];
  }
  return out;
}
export function placement(before, items, device, imported) {
  const result = before.slice(),
    seen = new Set(before.map((t) => t.i));
  const diff = [];
  const occupied = (t) =>
    result.some((b) => t.x < b.x + b.w && t.x + t.w > b.x && t.y < b.y + b.h && t.y + t.h > b.y);
  for (const tile of imported.slice(0, 200)) {
    const { i, x, y, w, h } = tile;
    if (seen.has(i)) {
      diff.push((items.get(i)?.name || i) + " · 기존 위치 유지");
      continue;
    }
    if (
      !items.has(i) ||
      ![x, y, w, h].every(Number.isInteger) ||
      w < 3 ||
      h < 3 ||
      h > 16 ||
      x < 0 ||
      x + w > 12 ||
      y < 0 ||
      y > 118000
    ) {
      diff.push(String(i) + " · 제외");
      continue;
    }
    const next = { i, x, y, w, h };
    if (["keep", "summary", "page"].includes(tile.priority)) next.priority = tile.priority;
    if (typeof tile.deck === "string" && /^[\w-]{1,48}$/.test(tile.deck)) next.deck = tile.deck;
    if (device === "mobile") {
      next.w = 12;
      next.x = 0;
    }
    if (device === "tablet" && w < 6) {
      next.w = 6;
      next.x = x > 5 ? 6 : 0;
    }
    if (occupied(next)) next.y = Math.max(0, ...result.map((b) => b.y + b.h));
    diff.push(
      items.get(i).name +
        " · " +
        (next.w === w && next.y === y ? "추가" : "너비 " + next.w + "/12 · " + (next.y + 1) + "행으로 조정"),
    );
    seen.add(i);
    result.push(next);
  }
  return { result, diff };
}
const deviceSource = (h) => (h.size === "desktop" ? 0 : h.size === "tablet" ? 1 : 2);
export function Move() {
  const h = useCenter(),
    grids = useGrids(h),
    grid = grids[deviceSource(h)].data,
    client = useQueryClient();
  const [flags, mark] = useState({ layout: true, input: true, offline: true }),
    [data, load] = useState(null),
    [list, pick] = useState(h.local.value.take || blankChoice),
    [done, show] = useState(false);
  const current = available(h);
  if (!grid) return <small>배치 정보 확인 중…</small>;
  function exportFile() {
    const tile = grid.tiles.map(({ i, x, y, w, h, priority, deck }) => ({ i, x, y, w, h, priority, deck }));
    const bundle = {
      format: "dock-device-1",
      screen: h.size,
      layout: flags.layout ? tile : undefined,
      input: flags.input ? inputs(h.local.value) : undefined,
      offline: flags.offline ? list : undefined,
    };
    downloadText(JSON.stringify(bundle), "application/json", "dock-device.json");
  }
  function read(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    h.perform(async () => {
      if (f.size > 180000) throw Error("기기 설정 파일 크기를 확인하세요.");
      const source = JSON.parse(await f.text());
      if (
        source?.format !== "dock-device-1" ||
        !Object.hasOwn(labels, source.screen) ||
        (source.layout && !Array.isArray(source.layout)) ||
        source.layout?.some((r) => !r || typeof r.i !== "string")
      )
        throw Error("독 기기 설정 파일이 아닙니다.");
      const safe = { screen: source.screen };
      if (source.layout) safe.layout = source.layout;
      if (source.input) safe.input = inputs(source.input);
      if (source.offline) {
        const matches = (a, valid) => (Array.isArray(a) ? valid.filter((v) => a.includes(v)) : []);
        safe.offline = {
          ...blankChoice,
          apps: matches(
            source.offline.apps,
            apps.filter((v) => !v.local).map((v) => v.id),
          ),
          projects: matches(
            source.offline.projects,
            (h.extra.projects || []).map((v) => v.name),
          ),
          custom: matches(source.offline.custom, h.forge.desk?.apps.map((v) => v.id) || []),
        };
        pick(safe.offline);
      }
      load(safe);
      show(false);
    }, "");
  }
  const { result, diff } = placement(grid.tiles, current, h.size, data?.layout || []);
  async function apply() {
    if (flags.layout && data.layout && result.length !== grid.tiles.length) {
      const saved = await api("dashboard/bookmarks?device=" + h.size, {
        method: "PUT",
        body: JSON.stringify({ revision: grid.revision, base_revision: grid.base_revision, tiles: result }),
      });
      client.setQueryData(["bookmark-grid", h.owner, h.size], saved);
    }
    const patch = flags.input && data.input ? { ...data.input, screen: "auto" } : {};
    if (flags.offline && data.offline) patch.take = list;
    h.local.change(patch);
    show(true);
  }
  return (
    <div className="dk-body">
      <strong>
        {data ? labels[data.screen] + " → " : ""}
        {labels[h.size]} · {innerWidth} px
      </strong>
      <small>
        같은 계정에서 옮길 항목을 고르세요. 파일에는 설정과 선택한 프로젝트 이름, 앱 ID만 들어갑니다. 새
        기기에서는 기존 카드와 잠금 상태를 유지합니다.
      </small>
      {Object.entries({ layout: "독 배치", input: "입력·가독성", offline: "오프라인 목록" }).map(
        ([k, label]) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={flags[k]}
              disabled={!!data && !data[k]}
              onChange={() => mark({ ...flags, [k]: !flags[k] })}
            />
            {label}
            {data && !data[k] ? " · 파일에 없음" : ""}
          </label>
        ),
      )}
      {flags.offline && (!data || data.offline) && <Sources value={list} set={pick} />}
      {!data && <button onClick={exportFile}>기기 설정 내보내기</button>}
      <label>
        다른 기기 설정 가져오기
        <input type="file" accept=".json" onChange={read} />
      </label>
      {data && (
        <>
          {flags.layout && data.layout && (
            <>
              <Mini device={h.size} tiles={result} items={current} />
              {diff.map((v, i) => (
                <small key={i}>{v}</small>
              ))}
              {!h.settings.devices && <small>기기별 보기를 켜면 이 배치를 사용합니다.</small>}
            </>
          )}
          {flags.input && data.input && (
            <small>
              길게 누르기 {data.input.press} ms · 드래그 {data.input.drag} px · 화면 종류는 자동 감지
            </small>
          )}
          <button disabled={done || h.busy} onClick={() => h.perform(apply, "기기 설정을 반영했습니다.")}>
            선택 설정 적용
          </button>
          <button
            onClick={() => {
              load(null);
              show(false);
            }}
          >
            처음으로
          </button>
          {done && flags.offline && data.offline && (
            <button onClick={() => h.setPanel("전송")}>오프라인 북마크와 메모에서 암호화 사본 만들기</button>
          )}
        </>
      )}
    </div>
  );
}
