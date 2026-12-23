import {tr} from "../../../shared/lib/locale.js";
import {readingOrder} from "../templates/placements"
import {Plans,ProofText,CanvasControls} from "../templates/Placements"
import { useState, useRef, useEffect } from "react";
import {useDisplay} from "../../dock/insights/Display"
import { Recovery } from "../Recovery";
import { Dialog } from "../../../shared/core/forms";
import { createPortal } from "react-dom";
import { useQueries } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { findServer, cardFields, cardOptions } from "./Chart";

import "./next.css";

export function useVisible(rows, available, editing, preview) {
  const center = useCenter(), h=preview?.context||center;
  const show=useDisplay(editing,"home")
  const entries = rows
    .filter((t) => available.has(t.i)&&(preview?.show||show)(available.get(t.i).item?.id))
    .map((t) => {
      const rule = h.plus.prefs.tiles?.[t.i] || {};
      const widget = available.get(t.i).item;
      const server = findServer(h, widget);
      return { t, rule, server, widget, watch: server?.provider === "prometheus" ? t.i : server?.id };
    });
  const watches = [
    ...new Map(
      entries
        .filter((v) => !editing && v.server && v.rule.condition?.startsWith("기준"))
        .map((v) => [v.watch, v]),
    ).values(),
  ];
  const data = useQueries({ queries: watches.map((v) => cardOptions(h, v.server, v.widget)) });
  return entries
    .filter(({ rule: r, server: s, watch, widget }) => {
      if (editing || !r.condition || r.condition === "항상") return true;
      if (r.condition === "재생 중") return h.music?.playing;
      if (r.condition === "장애")
        return s
          ? !!s.error || h.probes.some((v) => v.state.active && v.config.server === s.id)
          : h.probes.some((v) => v.state.active) ||
              h.monitors.some((v) => v.state === "down") ||
              h.services.some((v) => v.error);
      const q = data[watches.findIndex((v) => v.watch === watch)];
      const fields = cardFields(s, widget);
      const v = q?.data?.metrics?.[fields.find(([k]) => k === r.field)?.[0] || fields[0]?.[0]];
      return (
        !q?.error && Number.isFinite(v) && (r.condition === "기준 이상" ? v >= r.threshold : v <= r.threshold)
      );
    })
    .map((v) => v.t);
}
export function useArrangement(saved, persist, editing, revision) {
  const { query, update, dismiss } = useCenter().board.bookmarks;
  const [draft, edit] = useState(null);
  const rows = draft?.rows ?? saved;
  const lost = draft && revision !== draft.revision;
  function save(next) {
    if (preview) edit({ ...draft, rows: next, revision: draft?.revision ?? revision });
    else persist(next);
  }
  function view(open) {
    edit(null);
    setPreview(open);
  }
  function apply() {
    if (draft && !lost) {
      const meta = draft.resolution;
      if (meta) {
        const unseen = (query.data.tiles || []).filter((t) => !saved.some((v) => v.i === t.i));
        const request = meta.follow
          ? { follow_common: true, base_revision: meta.baseRevision, tiles: [] }
          : { tiles: [...rows, ...unseen] };
        update.mutate(
          { revision: query.data.revision, ...request },
          {
            onSuccess: () => {
              if (meta.resolve) dismiss();
            },
          },
        );
      } else persist(rows);
      view(false);
    }
  }
  const [ids, mark] = useState([]),
    [preview, setPreview] = useState(false),
    [snap, magnet] = useState(true),
    [guides, show] = useState(false);
  const chosen = rows.filter((t) => !t.locked && ids.includes(t.i));
  useEffect(() => {
    if (!editing) {
      mark([]);
      view(false);
      show(false);
    }
  }, [editing]);
  function toggle(i) {
    mark((a) => (a.includes(i) ? a.filter((k) => k !== i) : [...a, i]));
  }
  function group(dx, dy) {
    const left = Math.min(...chosen.map((t) => t.x)),
      right = Math.max(...chosen.map((t) => t.x + t.w)),
      top = Math.min(...chosen.map((t) => t.y));
    const x = Math.max(-left, Math.min(12 - right, dx)),
      y = Math.max(-top, dy);
    if (x || y) save(rows.map((t) => (chosen.includes(t) ? { ...t, x: t.x + x, y: t.y + y } : t)));
  }
  function stop(row, resize) {
    show(false);
    const t = chosen.find((t) => t.i === row?.i);
    if (!t || resize || chosen.length < 2) return false;
    group(row.x - t.x, row.y - t.y);
    return true;
  }
  function distribute(two) {
    const first = Math.min(...chosen.map((t) => t.y)),
      ordered = [...chosen].sort((a, b) => a.y - b.y || a.x - b.x);
    let y = first;
    const coords = new Map();
    for (let i = 0; i < ordered.length; i += two ? 2 : 1) {
      const pair = ordered.slice(i, i + (two ? 2 : 1)),
        height = Math.max(...pair.map((t) => t.h));
      pair.forEach((t, k) => coords.set(t.i, { x: k * 6, y, w: two ? 6 : 12, h: height }));
      y += height;
    }
    save(rows.map((r) => ({ ...r, ...coords.get(r.i) })));
  }
  return {
    toggle,
    recover: (rows, resolution) => {
      mark([]);
      edit({ rows, revision, resolution });
    },
    chosen,
    ids,
    group,
    distribute,
    snap,
    magnet,
    show,
    guides,
    stop,
    view,
    preview,
    mark,
    draft,
    lost,
    apply,
  };
}
export function GridTools({ g, rows, available }) {
  const h = useCenter();
  const { conflict } = h.board.bookmarks;
  const [width, set] = useState(1200),
    dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    if (!g.preview || !el) return;
    el.showModal();
    return () => el.close();
  }, [g.preview]);
  const small = width === 360;
  const usable = width * 0.69 - 34;
  return (
    <>
      <button className="statusbar-widget" onClick={() => g.view(true)}>
        {conflict && (
          <span className="nx-unsaved" aria-hidden>
            변경 충돌
          </span>
        )}
        배치 미리보기
      </button>
      {g.preview &&
        createPortal(
          <Dialog
            blocked={false}
            className="editor-dialog nx-layout"
            ref={dialog}
            onCancel={() => g.view(false)}
            onClick={(e) => {
              if (e.target === dialog.current) g.view(false);
            }}
          >
            <section className="pd-stack">
              <header className="card-heading">
                <b>독 배치 미리보기</b>
                <button onClick={() => g.view(false)}>{tr("닫기")}</button>
              </header>
              {h.ready&&<div className="pd-row">{["상황별 독 미리보기","기기별 배치 편집","데이터 출처와 변경 영향"].map(section=><button key={section} onClick={()=>{g.view(false);h.forge.setJump({panel:"배치",section});h.setPanel("배치")}}>{section}</button>)}</div>}
              {h.ready&&!g.draft?.resolution&&<CanvasControls g={g} rows={rows} available={available}/>}
              {h.ready&&!g.draft?.resolution&&<Plans g={g} rows={rows} available={available}/>}
              {h.ready && <Recovery g={g} rows={rows} available={available} />}
              <div className="pd-row">
                {[
                  [1200, "PC"],
                  [800, "태블릿"],
                  [360, "모바일"],
                ].map(([w, l]) => (
                  <button key={w} aria-pressed={width === w} onClick={() => set(w)}>
                    {l}
                  </button>
                ))}
                <span>{width}px · 배치 예상도</span>
              </div>
              <div className="nx-drawing" style={{ width: width * 0.65 }}>
                <aside>DOCK</aside>
                <div style={{ gridTemplateColumns: small ? "1fr" : "repeat(12,minmax(0,1fr))" }}>
                  {[...(g.draft?.rows || rows)]
                    .sort(small?readingOrder:(a, b) => a.y - b.y || a.x - b.x)
                    .map((r) => {
                      const entry = available.get(r.i);
                      if (!entry) return null;
                      return (
                        <button
                          key={r.i}
                          disabled={r.locked || g.draft?.resolution?.follow}
                          aria-pressed={g.ids.includes(r.i)}
                          onClick={() => g.toggle(r.i)}
                          style={{
                            zIndex:small?undefined:r.layer||undefined,
                            gridColumn: small ? 1 : r.x + 1 + " / span " + r.w,
                            gridRow: (small ? "" : r.y + 1 + " / ") + "span " + r.h,
                          }}
                        >
                          <entry.icon size={16} />
                          {entry.name}
                          <ProofText id={r.i}/>
                          <small>
                            {r.locked ? "잠금" : Math.round(usable * (small ? 1 : r.w / 12)) + "px"}
                          </small>
                        </button>
                      );
                    })}
                  <span style={{ gridColumn: "1/-1" }}>{tr("북마크")}</span>
                </div>
              </div>
              <small>카드를 선택해 이동하거나 정렬하세요. 적용하기 전에는 저장되지 않습니다.</small>
              <div className="pd-row">
                <button onClick={() => g.mark(rows.filter((t) => !t.locked).map((t) => t.i))}>
                  모두 선택
                </button>
                <button onClick={() => g.mark([])}>{tr("선택 해제")}</button>
                <label>
                  <input type="checkbox" checked={g.snap} onChange={(e) => g.magnet(e.target.checked)} />
                  가장자리 맞춤
                </label>
              </div>
              <fieldset disabled={!g.chosen.length || g.draft?.resolution?.follow} className="pd-row">
                {[
                  [0, -1, "위"],
                  [0, 1, "아래"],
                  [-1, 0, "왼쪽"],
                  [1, 0, "오른쪽"],
                ].map(([x, y, d]) => (
                  <button key={d} onClick={() => g.group(x, y)}>
                    {d} {tr("이동")}
                  </button>
                ))}
                <button onClick={() => g.distribute(true)}>2열 균등 배치</button>
                <button onClick={() => g.distribute(false)}>한 줄씩 정렬</button>
              </fieldset>
              {g.lost && <small role="alert">다른 기기에서 배치를 변경했습니다. 닫고 새로고침하세요.</small>}
              <div className="pd-row">
                <button onClick={() => g.view(false)}>{tr("취소")}</button>
                <button
                  disabled={
                    !g.draft ||
                    g.lost ||
                    h.board.bookmarks.query.isFetching ||
                    h.board.bookmarks.update.isPending
                  }
                  onClick={g.apply}
                >
                  배치 적용
                </button>
              </div>
            </section>
          </Dialog>,
          document.body,
        )}
    </>
  );
}
export function Title({ entry, rule, full, activate, config, openMenu, children }) {
  const h = useCenter(),
    timers = useRef({}),
    [peek, show] = useState(null);
  function clear() {
    clearTimeout(timers.current.peek);
    show(null);
  }
  useEffect(() => {
    const t = timers.current;
    return () => {
      clearTimeout(t.peek);
      clearTimeout(t.click);
    };
  }, []);
  const act = (what, e) => {
    clear();
    if (what === "설정") return config();
    if (what === "새로고침") return h.board.refresh();
    if (what === "기본" && e?.type === "contextmenu") return openMenu(e);
    if (what === "기본" && entry.item?.widget_type === "hub.view") {
      h.forge.inspectWidget(entry.item.id);
      return h.setPanel("위젯 상세");
    }
    activate(["진단", "추이"].includes(what) ? what : "내용");
  };
  const key = rule.click || "기본";
  return (
    <button
      className="wb-title"
      title={entry.item ? "상세 정보 · 다른 위젯으로 끌어 연결" : entry.name}
      aria-label={entry.name + (entry.item ? " 위젯 상세" : " 독 상세")}
      draggable={!!entry.item}
      onDragStart={(e) => {
        clear();
        e.dataTransfer.setData("application/x-dock-widget", entry.item.id);
        e.dataTransfer.effectAllowed = "link";
      }}
      onPointerEnter={(e) => {
        if (!rule.hover || full || e.pointerType !== "mouse") return;
        const rect = e.currentTarget.getBoundingClientRect();
        timers.current.peek = setTimeout(() => show(rect), 470);
      }}
      onPointerLeave={clear}
      onBlur={clear}
      onContextMenu={(e) => {
        e.stopPropagation();
        e.preventDefault();
        act(rule.menu || "기본", e);
      }}
      onClick={(e) => {
        if (!rule.double || rule.double === "기본" || !e.detail) return act(key);
        clearTimeout(timers.current.click);
        if (e.detail === 1) timers.current.click = setTimeout(() => act(key), 240);
        else act(rule.double);
      }}
    >
      {entry.id==="music" && <entry.icon className="music-label-icon" size={14} hidden/>}
      <strong>{entry.name}</strong>
      {peek &&
        createPortal(
          <div
            className="nx-peek"
            role="tooltip"
            style={{
              top: Math.max(
                6,
                Math.min(innerHeight - 300, peek.top > 300 ? peek.top - 286 : peek.bottom + 5),
              ),
              left: Math.max(6, Math.min(innerWidth - 404, peek.left - 42)),
            }}
            inert
          >
            <b>{entry.name}</b>
            {children}
          </div>,
          document.body,
        )}
    </button>
  );
}
