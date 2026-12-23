import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, LocateFixed, RotateCcw, Search, X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import { language, tr } from "../../shared/lib/locale.js";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { apps } from "../apps/catalog";
import type { Definition, Instance } from "./contracts";
import { arrangeWidgets, moveWidget } from "./widgetOrder.js";
import { revealWidget } from "./widgetNavigation";
import "./widget-guide.css";

type Props = {
  title: string;
  rows: Instance[];
  catalog: Record<string, Definition>;
  initialId: string;
  editing: boolean;
  narrow: boolean;
  revision: string;
  busy: boolean;
  saving: boolean;
  error?: string;
  clearError: () => void;
  close: () => void;
  save: (positions: Map<string, Instance["layout"]>, id: string) => void;
};

const sizes = Array.from({length: 10}, (_, i) => i + 3);

export function WidgetGuide({ title, rows, catalog, initialId, editing, narrow, revision, busy, saving, error, clearError, close, save }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const [query, search] = useState("");
  const [selected, choose] = useState(initialId);
  // Freeze a draft only after the first change. Never submit it against a newer revision.
  const [draft, stage] = useState<{ revision: string; rows: Instance[] }>();
  const stale = draft && draft.revision !== revision;
  const cards = draft?.rows ?? rows;
  const changed = !!draft && cards.some(({ id, layout }, i) => {
    const original = rows[i];
    return original?.id !== id || original?.layout.w !== layout.w || original?.layout.h !== layout.h;
  });
  const preview = changed ? arrangeWidgets(cards) : cards;
  const match = textMatcher(query);
  const results = cards.map((item, index) => {
    const spec = catalog[item.widget_type];
    const app = item.widget_type === "personal.app" && apps.find(a => a.id === item.config.target_app);
    const name = item.title || (app && app.name) || spec?.name || item.widget_type;
    const server = spec?.connections?.[item.integration_id ?? ""] || spec?.sources?.[item.source_id ?? ""];
    const missing = !spec || item.schema_version !== spec.schema_version ||
      ((spec.connections || spec.sources) && !server);
    const status = !item.enabled ? tr("사용 중지됨") : missing ? tr("설정 확인") : "";
    const detail = [spec?.module_name, spec?.name, server].filter(v => v && v !== name).join(" · ");
    return { id: item.id!, index, name, detail, status };
  });
  const filtered = results.filter(row => match([row.name, row.detail, row.status].join(" "), undefined));
  const current = filtered.find(row => row.id === selected) ?? filtered[0];
  const active = current?.id;
  const index = current?.index;
  const position = filtered.indexOf(current);

  useLayoutEffect(() => {
    const el = modal.current!;
    el.showModal();
    if (matchMedia("(pointer: fine)").matches) el.querySelector("input")?.focus({ preventScroll: true });
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    for (const area of [list.current, map.current]) {
      const el = area?.querySelector<HTMLElement>('[data-active="true"]');
      if (!area || !el) continue;
      const rect = el.getBoundingClientRect(), viewport = area.getBoundingClientRect();
      if (rect.top < viewport.top) area.scrollTop += rect.top - viewport.top;
      else if (rect.bottom > viewport.bottom) area.scrollTop += rect.bottom - viewport.bottom;
    }
  }, [active, index, position, draft, query, narrow]);

  function select(id: string) {
    if (editing) choose(id);
    else { close(); revealWidget(id); }
  }
  function change(next: Instance[]) {
    if (error) clearError();
    choose(active);
    stage({ revision, rows: next });
  }
  function reset() {
    if (error) clearError();
    stage(undefined);
    search("");
    choose(rows.some(row => row.id === selected) ? selected : rows[0].id!);
  }
  const moves = [
    { label: "맨 앞으로", to: 0, Icon: ArrowUpToLine },
    { label: "한 칸 앞으로", to: index - 1, Icon: ArrowUp },
    { label: "한 칸 뒤로", to: index + 1, Icon: ArrowDown },
    { label: "맨 뒤로", to: cards.length - 1, Icon: ArrowDownToLine },
  ];
  return <Dialog ref={modal} className="editor-dialog widget-guide" data-edit={editing}
    aria-label={title} blocked={saving} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="card-heading">
      <h2>{title} <small aria-live="polite">{filtered.length}{query && " / " + cards.length}{tr("개")}</small></h2>
      <button className="icon-button" disabled={saving} aria-label={tr("위젯 목록 닫기")} onClick={close}><X size={16}/></button>
    </div>
    <div className="guide-body">
      <div className="guide-picker">
        <label className="guide-search">
          <Search size={16}/>
          <input type="search" aria-label={tr("위젯 목록 검색")} placeholder={tr("이름, 서비스, 서버 검색")} autoComplete="off"
            value={query} onChange={e => search(e.target.value)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || !current) return;
              if (event.key === "Enter") {
                event.preventDefault();
                select(active);
                if (editing) search("");
              } else if (["ArrowUp", "ArrowDown"].includes(event.key)) {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                choose(filtered[(position + step + filtered.length) % filtered.length].id);
              }
            }}/>
        </label>
        <div className="guide-list" ref={list} style={{height: Math.min(cards.length, 8) * 61}}>
          {!editing && current && <span className="guide-announcement" role="status">{current.name}</span>}
          {!current && <p role="status">{tr("일치하는 위젯이 없습니다.")}</p>}
          {filtered.map(row => <button key={row.id} title={row.name} data-active={row.id === active}
            aria-pressed={editing ? row.id === active : undefined}
            aria-label={row.name + " " + tr(editing ? "선택" : "위치 보기")} onClick={() => select(row.id)}>
            <span className="guide-number">{row.index + 1}</span>
            <span><strong>{row.name}</strong><small>{row.status || row.detail || row.name}</small></span>
            {editing ? <small>{cards[row.index].layout.w} × {cards[row.index].layout.h}</small> : <LocateFixed size={15}/>}
          </button>)}
        </div>
      </div>
      {editing && <div className="guide-editor">
        <div className="guide-presets">
          <small>{tr("넓은 화면 미리보기")}</small>
          <select aria-label={tr("전체 위젯 너비 맞추기")} value="" disabled={busy || stale || !current}
            onChange={event => {
              const width = 12 / Number(event.target.value);
              if (!Number.isFinite(width)) return;
              search("");
              change(cards.map(card => ({...card, layout: {...card.layout, w: width}})));
            }}>
            <option value="" disabled>{tr("전체 너비 맞추기")}</option>
            {[1,2,3,4].map(cols => <option key={cols} value={cols}>{language() === "en" ? (cols === 1 ? "1 column" : cols + " columns") : cols + "열 · " + (12 / cols) + "칸씩"}</option>)}
          </select>
        </div>
        <div className="guide-map" ref={map} aria-label={tr("넓은 화면 배치 미리보기")}>
          {preview.map(({ id, layout: {x,y,w,h} }, i) => <button key={id} data-active={id === active}
            tabIndex={-1} title={results[i].name} aria-label={results[i].name+" "+tr("미리보기")}
            style={{ gridColumn: (x+1)+" / span "+w, gridRow: (y+1)+" / span "+h }}
            onClick={() => { search(""); choose(id!); }}>{i+1}</button>)}
        </div>
        {current ? <>
          <div className="guide-selected" aria-live="polite">
            <strong>{current.name}</strong><small>{index+1} / {cards.length}</small>
          </div>
          <div className="guide-moves">
            {moves.map(({label, to, Icon}) => <button key={label} aria-label={tr(label)} title={tr(label)}
              disabled={busy || stale || to < 0 || to === index || to >= cards.length}
              onClick={() => change(moveWidget(cards, index, to))}><Icon size={17}/></button>)}
          </div>
          <div className="guide-size">
            {(["w","h"] as const).map(axis => <label key={axis}>{tr(axis === "w" ? "너비" : "높이")}
              <select aria-label={tr(axis === "w" ? "위젯 너비" : "위젯 높이")} value={cards[index].layout[axis]}
                disabled={busy || stale} onChange={e => change(cards.map((card, i) => i !== index ? card :
                  { ...card, layout: { ...card.layout, [axis]: Number(e.target.value) } }))}>
                {sizes.map(size => <option key={size} value={size}>{size}{tr("칸")}</option>)}
              </select>
            </label>)}
          </div>
        </> : <div className="guide-no-selection" aria-hidden/>}
      </div>}
    </div>
    {editing && <>
      <small className="guide-note">{tr(narrow ? "좁은 화면은 한 열로 표시합니다. 너비는 넓은 화면에 적용됩니다." : "위젯 탭만 다시 정렬합니다. 내용에 따라 높이가 늘어날 수 있습니다.")}</small>
      {stale ? <p role="alert">{tr("다른 곳에서 위젯이 변경됐습니다. 최신 배치를 불러오면 현재 편집 내용이 사라집니다.")}</p>
        : error && <p role="alert">{error}</p>}
      <div className="guide-footer">
        <button className="secondary-button" disabled={busy || (!changed && !stale)} onClick={reset}>
          <RotateCcw size={15}/>{tr(stale ? "최신 배치 불러오기" : "원래대로")}
        </button>
        <button className="primary-button" disabled={!changed || busy || stale}
          onClick={() => save(new Map(preview.map(item => [item.id!, item.layout])), active || selected)}>{tr("배치 적용")}</button>
      </div>
    </>}
  </Dialog>;
}
