import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useCenter } from "../center/useHub";
import { Pick } from "../panels/Shared";
import { api } from "../../../shared/lib/api";
import { apps } from "../../apps/catalog";
import { displayWhen, explain } from "../insights/display";
import { useReadings } from "../insights/Display";
import { useVisible } from "../../widgets/designer/Grid";
const devices = { desktop: "PC", tablet: "태블릿", mobile: "모바일" };
const keys = Object.keys(devices);
const url = (id) => "dashboard/bookmarks?device=" + id;
export function useGrids(h) {
  return useQueries({
    queries: keys.map((id) => ({
      queryKey: ["bookmark-grid", h.owner, id],
      queryFn: ({ signal }) => api(url(id), { signal }),
    })),
  });
}
export function available(h) {
  return new Map(
    [
      ...apps,
      ...(h.board.dashboard.data?.widgets || []).map((item) => ({
        id: "widget-" + item.id,
        name: item.title || h.board.catalog.data?.[item.widget_type]?.name || item.widget_type,
        item,
      })),
    ].map((r) => [r.id, r]),
  );
}
export function Mini({ device, tiles, items, select, selected }) {
  const compact = device === "mobile";
  return (
    <div className="pu-mini" data-device={device}>
      <div className="pu-rail" />
      <div className="pu-grid">
        <span className="pu-links">
          <i />
          <i />
          <i />
        </span>
        {tiles
          .toSorted((a, b) => a.y - b.y || a.x - b.x)
          .map((t) => (
            <button
              type="button"
              key={t.i}
              disabled={!select}
              title={items.get(t.i)?.name || t.i}
              style={
                compact
                  ? { gridColumn: "span 12" }
                  : { gridColumn: t.x + 1 + " / span " + t.w, gridRow: t.y + 5 + " / span " + t.h }
              }
              aria-pressed={selected === t.i}
              onClick={() => select?.(t.i)}
            >
              {items.get(t.i)?.name || t.i}
            </button>
          ))}
      </div>
    </div>
  );
}
export function Preview() {
  const h = useCenter(),
    grids = useGrids(h),
    items = available(h),
    ops = useReadings(h, true);
  const [device, pick] = useState("desktop"),
    [date, set] = useState(h.date),
    [clock, tick] = useState(h.clockTime.slice(0, 5)),
    [state, mode] = useState("live"),
    [music, play] = useState(!!h.music?.playing);
  const online = state === "live" ? navigator.onLine : state !== "offline",
    live = state === "live" || state === "offline",
    bad = state === "down";
  const sim = {
    ...h,
    date: date || h.date,
    clockTime: clock || h.clockTime,
    music: { playing: music },
    ...(!live
      ? {
          services: h.services.map((s) => ({ ...s, error: bad, at: 1 })),
          probes: [],
          monitors: bad ? [{ state: "down" }] : [],
        }
      : {}),
  };
  const rules = h.desk.prefs.displays,
    show = (id) => displayWhen(rules[id], sim, ops.data, online, "home");
  const q = grids[keys.indexOf(device)],
    tiles = q.data?.tiles || [],
    visible = useVisible(tiles, items, false, { context: sim, show });
  return (
    <>
      <div className="or-pair">
        <Pick label="기기" items={keys.map((id) => ({ id, name: devices[id] }))} value={device} set={pick} />
        <Pick
          label="상황"
          value={state}
          set={mode}
          items={[
            { id: "live", name: "현재 상태" },
            { id: "healthy", name: "정상" },
            { id: "down", name: "서비스 장애" },
            { id: "offline", name: "오프라인" },
          ]}
        />
        <label>
          {tr("날짜")}
          <DateField type="date" value={date} onChange={(e) => set(e.target.value)} />
        </label>
        <label>
          시각
          <DateField type="time" value={clock} onChange={(e) => tick(e.target.value)} />
        </label>
      </div>
      <label>
        <input type="checkbox" checked={music} onChange={(e) => play(e.target.checked)} />
        음악 재생 중
      </label>
      <small>저장한 배치 기준 · 수치 조건은 실제 측정값을 씁니다. 미리보기는 설정을 바꾸지 않습니다.</small>
      {q.error ? <small>{q.error.message}</small> : <Mini device={device} items={items} tiles={visible} />}
      <strong>
        {tr("표시")} {visible.length}개 · 숨김 {tiles.length - visible.length}{tr("개")}
      </strong>
      {tiles.map((t) => {
        const w = items.get(t.i)?.item,
          r = rules[w?.id],
          ok = visible.includes(t),
          rule = h.plus.prefs.tiles?.[t.i];
        return (
          <div className="pu-row" key={t.i}>
            <span>
              {items.get(t.i)?.name || t.i}
              <small>
                {!ok && show(w?.id)
                  ? "카드 조건 미충족 · " +
                    (rule?.condition || "사용할 수 없음") +
                    (rule?.field ? " " + rule.field + " " + rule.threshold : "")
                  : explain(r, sim, ops.data, online, "home")}
              </small>
            </span>
            <small>{ok ? (w && !w.enabled ? "비활성 카드" : "표시") : "숨김"}</small>
          </div>
        );
      })}
      {h.widgets
        .filter((w) => !tiles.some((t) => t.i === "widget-" + w.id))
        .map((w) => (
          <small key={w.id}>{items.get("widget-" + w.id).name} · 북마크에 배치하지 않음</small>
        ))}
    </>
  );
}
export function Devices() {
  const h = useCenter(),
    items = available(h),
    grids = useGrids(h),
    [device, pick] = useState("desktop"),
    [draft, edit] = useState(null),
    [selected, select] = useState(""),
    [add, choose] = useState(""),
    [busy, lock] = useState(false),
    [msg, warn] = useState(""),
    cache = useQueryClient();
  const query = grids[keys.indexOf(device)],
    grid = draft || query.data,
    tiles = grid?.tiles || [],
    t = tiles.find((r) => r.i === selected) || tiles[0];
  const change = (tiles) => {
    warn("");
    edit({ ...grid, tiles });
  };
  const invalid = tiles.some(
    (a) =>
      !Number.isInteger(a.x + a.y + a.w + a.h) ||
      a.w < 3 ||
      a.h < 3 ||
      a.h > 16 ||
      a.x < 0 ||
      a.y < 0 ||
      a.y > 120000 ||
      a.x + a.w > 12 ||
      tiles.some((b) => b !== a && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y),
  );
  async function save() {
    lock(true);
    try {
      const result = await api(url(device), {
        method: "PUT",
        body: JSON.stringify({ revision: grid.revision, base_revision: grid.base_revision, tiles }),
      });
      cache.setQueryData(["bookmark-grid", h.owner, device], result);
      edit(null);
      warn(devices[device] + " 배치 저장 완료");
    } catch (e) {
      warn(e.message);
      query.refetch();
    } finally {
      lock(false);
    }
  }
  function switchTo(k, i) {
    if (device !== k && draft) return;
    pick(k);
    select(i || "");
    choose("");
    warn("");
  }
  return (
    <>
      <small>
        공통 배치를 편집하면 해당 기기에만 별도 배치가 생성됩니다. 모바일에서는 세로 순서로 표시합니다.
      </small>
      <div className="pu-devices">
        {keys.map((k, i) => (
          <div className="pu-card" key={k}>
            <button
              aria-pressed={k === device}
              onClick={() => switchTo(k)}
              disabled={!!draft && k !== device}
            >
              {devices[k]} · {grids[i].data?.revision ? "개별" : "공통"}
            </button>
            <Mini
              items={items}
              device={k}
              tiles={k === device && !invalid ? tiles : grids[i].data?.tiles || []}
              selected={k === device ? t?.i : null}
              select={draft && k !== device ? null : (v) => switchTo(k, v)}
            />
          </div>
        ))}
      </div>
      {grid && (
        <>
          <div className="pu-row">
            <Pick
              label="추가할 카드"
              empty="선택"
              value={add}
              set={choose}
              items={Array.from(items.values()).filter((v) => !tiles.some((r) => r.i === v.id))}
            />
            <button
              disabled={!add || busy}
              onClick={() => {
                change([
                  ...tiles,
                  { i: add, x: 0, y: Math.max(0, ...tiles.map((v) => v.y + v.h)), w: 6, h: 4 },
                ]);
                select(add);
                choose("");
              }}
            >
              배치에 추가
            </button>
          </div>
          {t && (
            <>
              <Pick
                label="편집할 카드"
                value={t.i}
                set={select}
                items={tiles.map((r) => ({ id: r.i, name: items.get(r.i)?.name || r.i }))}
              />
              <div className="or-pair">
                {Object.entries({ x: "가로 위치", y: "세로 위치", w: "너비", h: "높이" }).map(
                  ([key, label]) => (
                    <label key={key}>
                      {label}
                      <input
                        type="number"
                        disabled={busy || t.locked}
                        min={key === "x" || key === "y" ? 0 : 3}
                        max={{ x: 9, y: 120000, w: 12, h: 16 }[key]}
                        value={t[key]}
                        onChange={(e) =>
                          change(tiles.map((v) => (v === t ? { ...v, [key]: +e.target.value } : v)))
                        }
                      />
                    </label>
                  ),
                )}
              </div>
              <button disabled={busy || t.locked} onClick={() => change(tiles.filter((v) => v !== t))}>
                {t.locked ? "위치 잠김" : "이 배치에서 빼기"}
              </button>
            </>
          )}
          {invalid && (
            <small role="alert">
              위치가 겹치거나 범위를 벗어납니다. 너비와 높이는 3칸 이상, 가로는 전체 12칸입니다.
            </small>
          )}
          <div className="dk-row">
            <button disabled={!draft || busy || invalid} onClick={save}>
              {devices[device]} 배치 저장
            </button>
            <button
              disabled={!draft || busy}
              onClick={() => {
                edit(null);
                warn("");
              }}
            >
              수정 취소
            </button>
          </div>
        </>
      )}
      <small role="status">{msg || query.error?.message}</small>
    </>
  );
}
