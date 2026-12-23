import {tr} from "../../shared/lib/locale.js";
import {Sample} from "../../features/widgets/templates/Sample"
import {Dictionary} from "../../features/workspace/research/Dictionary"
import { BlockExtras } from "./Extras";
import { arrangeBlocks, calculate, references } from "./formula";
import { FormulaInput } from "./FormulaInput";
import { PageControls } from "./PageControls";
import { clearRemovedPage, pageOf } from "./pages";
import { historyStep, initialHistory, recordEdit } from "./history";
import { Calculator } from "lucide-react";
import { FreeStudio } from "../../features/widgets/designer/FreeStudio"
import { project } from "../../features/dock/editor/layout"
import { useMemo, useState, useEffect, useRef, type FormEvent } from "react";
import {
  Activity,
  CalendarDays,
  ChartNoAxesCombined,
  CloudSun,
  Globe2,
  Network,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Hash,
  LayoutGrid,
  PanelsTopLeft,
  Plus,
  RefreshCw,
  Redo2,
  Undo2,
  Trash2,
  Type,
} from "lucide-react";
import type { DesignerProps, Instance } from "../../features/widgets/contracts";
import { ConnectionForm } from "../../features/integrations/ConnectionForm";
import { services } from "../../features/integrations/providers";
import { useCenter } from "../../features/dock/center/useHub";
import { customizable, template } from "./templates";
import { Option } from "../../features/widgets/Options";
import { RowBuilder,rowProblem } from "./Rows"
import { Studio } from "./Studio"
import { Card } from "./Card";
import {
  appViews,
  blank,
  supported,
  native,
  numericBlock,
  remote,
  colors,
  connections,
  fields,
  load,
  metric,
  names,
  blockKey,
  tools,
  type Canvas,
  type Block,
  type Catalog,
  type Values,
} from "./model";

function issue(b: Block, catalog: Catalog, index = 0, blocks?: Block[]) {
  if (b.kind === "formula" && calculate(b.content, Array(index).fill(1), true) == null)
    return "앞쪽 숫자 칸(A~E)과 사칙연산, 괄호만 사용하세요.";
  if (b.kind === "formula" && blocks) {
    for (const letter of references(b.content)) {
      const input = blocks[letter.charCodeAt(0) - 65];
      if (input && !numericBlock(input))
        return letter + " 항목 ‘" + input.label + "’ 대신 숫자를 선택하세요.";
    }
  }
  if (!b.label.trim()) return "표시 이름을 입력하세요.";
  if (!supported(catalog, b.kind)) return "사용할 수 없는 항목입니다. 삭제하거나 설정을 확인하세요.";
  const sources = connections(catalog, b.kind);
  if (sources && !Object.hasOwn(sources, b.server))
    return native[b.kind] ? "데이터 소스를 선택하세요." : "연동 서버를 선택하세요.";
  if (b.kind === "countdown" && !b.content) return "목표 날짜를 선택하세요.";
  if (b.kind === "prometheus" && !b.content.trim()) return "PromQL을 입력하세요.";
  if (b.kind === "text" && !b.content.trim()) return "텍스트를 입력하세요.";
  if (b.kind === "number" && (!Number.isFinite(b.amount) || Math.abs(b.amount) > 1e12))
    return "숫자 범위를 확인하세요.";
  if (b.display === "bar" && (!(b.maximum > 0) || b.maximum > 1e12))
    return "막대 최댓값은 0보다 커야 합니다.";
  return "";
}

export function Designer({
  item,
  seed,
  widgets,
  catalog,
  saving,
  bookmark,
  error,
  save,
  back,
  remove,
}: DesignerProps) {
  const [title, setTitle] = useState(item?.title || seed?.title || "");
  const [enabled, setEnabled] = useState(item?.enabled ?? true);
  const [card, setCard] = useState<Canvas>(() =>
    item
      ? (item.config as Canvas)
      : seed
        ? template(seed, catalog)
        : { blocks: [], columns: 2, window: "1h", refresh_interval: 60 },
  );
  const [selected, select] = useState(0);
  const [history, updateHistory] = useState(initialHistory);
  const [notice, inform] = useState<{ text: string; index?: number } | null>(null);
  const [connecting, connect] = useState(false);
  const [loading, busy] = useState(false);
  const [preview, show] = useState(new Map<string, Values[number]>());
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const { blocks } = card;
  const current = blocks[selected];
  const hasService = blocks.some((b) => remote(b.kind));
  const hasProm = blocks.some((b) => b.kind === "prometheus");
  const full = blocks.length >= 6;
  const saved = useCenter()?.settings.templates as { name: string; config: Canvas }[] | undefined;
  const copies = useMemo(
    () => [
      ...widgets
        .filter(
          (w) =>
            w.id !== item?.id &&
            catalog[w.widget_type] &&
            w.schema_version === catalog[w.widget_type].schema_version &&
            (w.widget_type === "custom.canvas" || customizable(w.widget_type, catalog)),
        )
        .map((w) => ({
          id: w.id,
          title: w.title || catalog[w.widget_type].name,
          card: template(w, catalog),
        })),
      ...(saved || []).map((t) => ({
        id: "template-" + t.name,
        title: "템플릿 · " + t.name,
        card: t.config,
      })),
    ],
    [widgets, item?.id, catalog, saved],
  );
  const keys = blocks.map((b) => blockKey(b, card.window));
  const readings: Values = {};
  keys.forEach((key, i) => {
    const value = preview.get(key);
    if (value) readings[i] = value;
  });
  const ready = blocks.every((b, i) => !remote(b.kind) || readings[i]);
  const panel = useRef<HTMLElement>(null);
  const sample = useRef<HTMLDivElement>(null);
  function choose(index: number) {
    inform(null);
    select(index);
    if (window.matchMedia("(max-width:720px)").matches)
      requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "start" }));
  }
  const bad = blocks.findIndex((b, i) => issue(b, catalog, i, blocks));
  const currentEdit = { card, title, enabled, selected };
  function remember(field?: string) {
    inform(null);
    updateHistory(recordEdit(history, currentEdit, field));
  }
  function restore(redo: boolean) {
    if (saving) return;
    const step = historyStep(history, currentEdit, redo);
    if (!step) return;
    inform(null);
    updateHistory(step.next);
    setCard(step.snapshot.card);
    setTitle(step.snapshot.title);
    setEnabled(step.snapshot.enabled);
    select(step.snapshot.selected);
  }
  const set = (next: Partial<Canvas>, field?: string) => {
    if (Object.entries(next).every(([k, v]) => Object.is(card[k as keyof Canvas], v))) return;
    remember(field);
    setCard({ ...card, ...next });
  };
  function change(patch: Partial<Block>) {
    const keys = Object.keys(patch) as (keyof Block)[];
    if (keys.every((k) => Object.is(current[k], patch[k]))) return;
    const field =
      keys.length === 1 &&
      ["label", "unit", "amount", "content", "maximum", "threshold", "page", "url"].includes(keys[0])
        ? selected + "." + keys[0]
        : undefined;
    set({ blocks: blocks.map((b, i) => (i === selected ? { ...b, ...patch } : b)) }, field);
  }
  function selectServer(server: string, all = false) {
    set({
      blocks: blocks.map((b, i) =>
        b.kind === current.kind && (i === selected || all || !b.server) ? { ...b, server } : b,
      ),
    });
  }
  function insert(block: Block, period = card.window) {
    const keepPeriod = blocks.some((b, i) => b.kind === "prometheus" && (!full || i !== selected));
    const next = full
      ? blocks.map((b, i) =>
          i === selected ? { ...block, color: b.color, wide: b.wide, span:b.span, rows:b.rows, page: b.page, jump: b.jump } : b,
        )
      : [...blocks, block];
    set({ blocks: next, window: block.kind === "prometheus" && !keepPeriod ? period : card.window });
    choose(full ? selected : blocks.length);
  }
  function arrange(order: number[], to: number) {
    const result = arrangeBlocks(blocks, order);
    if (!result.blocks) {
      inform({ text: result.error, index: result.index });
      return;
    }
    set({ blocks: clearRemovedPage(blocks, result.blocks), free:card.free?project(card.free,order):undefined });
    select(to);
    if (result.changed) inform({ text: "계산식 " + result.changed + "개의 참조를 새 순서에 맞췄습니다." });
  }
  function move(from: number, to: number) {
    const order = blocks.map((_, i) => i);
    order.splice(to, 0, ...order.splice(from, 1));
    arrange(order, to);
  }
  function drop() {
    arrange(
      blocks.map((_, i) => i).filter((i) => i !== selected),
      Math.max(0, selected - 1),
    );
  }
  async function refresh() {
    const controller = new AbortController();
    pending.current = controller;
    busy(true);
    try {
      const values = await load(card, controller.signal, readings);
      if (!controller.signal.aborted)
        show(new Map(Object.entries(values).map(([i, value]) => [keys[Number(i)], value])));
    } catch (e) {
      if (!controller.signal.aborted) throw e;
    } finally {
      busy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(rowProblem(card)){inform({text:rowProblem(card)});return}
    if (bad >= 0) {
      select(bad);
      return;
    }
    if (!blocks.length || !title.trim() || saving) return;
    save({
      id: item?.id ?? null,
      title: title.trim(),
      enabled,
      widget_type: "custom.canvas",
      schema_version: 1,
      integration_id: null,
      source_id: null,
      config: { ...card },
      layout: item?.layout || { x: 0, y: 0, w: 6, h: 4 },
    });
  }
  if (connecting && current)
    return (
      <>
        <h3>{names[current.kind]} {tr("연결")}</h3>
        <ConnectionForm
          provider={current.kind}
          inline
          cancel={() => connect(false)}
          done={(server) => {
            selectServer(server.id);
            connect(false);
          }}
        />
      </>
    );
  const local = {
    formula: Calculator,
    text: Type,
    number: Hash,
    app: LayoutGrid,
    clock: Globe2,
    countdown: CalendarDays,
    status: Activity,
    metric: ChartNoAxesCombined,
    weather: CloudSun,
    proxy: Network,
  };
  const kinds = Object.keys(names).filter((k) => supported(catalog, k));
  const others = current && blocks.some((b) => b.kind === current.kind && b.server !== current.server);
  function add(kind: string) {
    const next = blank(kind, full ? selected : blocks.length, catalog);
    if (current?.page) next.page = current.page;
    if (kind === "formula") {
      const letters = blocks
        .slice(0, full ? selected : blocks.length)
        .flatMap((b, i) => (numericBlock(b) ? ["ABCDEF"[i]] : []));
      next.content =
        letters.length > 1 ? letters.slice(0, 2).join(" + ") : letters.length ? letters[0] + " * 2" : "1 + 1";
    }
    const last = blocks.filter((b) => b.kind === kind).at(-1);
    if (last?.server && services[kind]) next.server = last.server;
    if (last && services[kind] && kind !== "prometheus") {
      const unused = fields[kind].find(
        (f) => !blocks.some((b) => b.kind === kind && b.server === next.server && b.field === f[0]),
      );
      if (unused) Object.assign(next, metric(unused));
    }
    insert(next);
  }
  return (
    <form
      className="settings-form canvas-form"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.nativeEvent.isComposing) return;
        if ((e.target as HTMLElement).closest("input,textarea,select,[contenteditable=true]")) return;
        const key = e.key.toLowerCase();
        if (key !== "z" && key !== "y") return;
        e.preventDefault();
        e.stopPropagation();
        restore(key === "y" || e.shiftKey);
      }}
    >
      <FreeStudio card={card} set={set} values={readings} select={select} refresh={refresh}/>
      <RowBuilder card={card} set={set} readings={readings} refresh={refresh} loading={loading}/>
      <Studio card={card} index={selected} change={change} set={set} readings={readings} View={Card}/>
      <div className="canvas-work">
        <div className="canvas-left">
          <label>
            {tr("위젯 이름")}
            <input
              required
              maxLength={80}
              autoComplete="off"
              value={title}
              placeholder="예) 홈서버 현황"
              onChange={(e) => {
                remember("title");
                setTitle(e.target.value);
              }}
            />
          </label>
          <div className="canvas-line">
            <div className="canvas-history" role="group" aria-label="위젯 편집 기록">
              <b>미리보기</b>
              <button
                type="button"
                aria-label="위젯 편집 실행 취소"
                title={"실행 취소 (Ctrl / ⌘ Z) · " + history.past.length + "단계"}
                disabled={!history.past.length || saving}
                onClick={() => restore(false)}
              >
                <Undo2 size={15} />
              </button>
              <button
                type="button"
                aria-label="위젯 편집 다시 실행"
                title={"다시 실행 (Ctrl / ⌘ Shift Z) · " + history.future.length + "단계"}
                disabled={!history.future.length || saving}
                onClick={() => restore(true)}
              >
                <Redo2 size={15} />
              </button>
            </div>
            <div className="canvas-columns" role="group" aria-label="열 수">
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={card.columns === n}
                  onClick={() => set({ columns: n })}
                >
                  {n}{tr("열")}
                </button>
              ))}
            </div>
          </div>
          <div className="canvas-sample" ref={sample}>
            <div>
              <PanelsTopLeft size={15} />
              <strong>{title.trim() || "새 위젯"}</strong>
              {hasService && (
                <button
                  type="button"
                  disabled={loading || blocks.some((b) => remote(b.kind) && issue(b, catalog))}
                  onClick={refresh}
                >
                  <RefreshCw size={13} />
                  {loading ? "조회 중" : ready ? "다시 조회" : "데이터 미리보기"}
                </button>
              )}
            </div>
            {current ? (
              <Card card={card} values={readings} editing={{ selected, select: choose, move, resize:(i,span,rows)=>set({blocks:blocks.map((v,n)=>n===i?{...v,wide:false,span,rows}:v)}) }} />
            ) : (
              <div className="canvas-empty">
                <Plus size={21} />
                아래에서 첫 항목을 선택하세요.
              </div>
            )}
          </div>
          <Sample card={card} catalog={catalog} index={selected} update={set} select={choose} readings={readings}/>
          <Dictionary widgets={widgets} card={card} index={selected} id={item?.id} update={set} select={choose}/>
          {current && <small>항목을 눌러 편집하고 손잡이를 끌어 위치를 바꾸세요.</small>}
          <div className="canvas-line">
            <b>{full ? "선택한 항목 교체" : "항목 추가"}</b>
            <small>{blocks.length} / 6</small>
          </div>
          {full ? (
            <select aria-label="선택한 항목 교체" value="" onChange={(e) => add(e.target.value)}>
              <option value="" disabled>
                {current.label} 대신 표시할 항목 선택
              </option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
            </select>
          ) : (
            <div className="canvas-add">
              {kinds.map((kind) => {
                const Icon = local[kind as keyof typeof local] || services[kind].icon;
                return (
                  <button
                    type="button"
                    key={kind}
                    aria-label={names[kind] + " 추가"}
                    onClick={() => add(kind)}
                  >
                    <Icon size={14} />
                    {names[kind]}
                  </button>
                );
              })}
            </div>
          )}
          {copies.length > 0 && (
            <select
              aria-label={full ? "저장한 위젯에서 항목 교체" : "저장한 위젯에서 항목 추가"}
              value=""
              onChange={(e) => {
                const [i, j] = e.target.value.split("/").map(Number);
                const source = copies[i].card;
                insert({ ...source.blocks[j],definition:undefined,measure:undefined }, source.window);
              }}
            >
              <option value="" disabled>
                {full ? "저장한 위젯에서 항목 교체" : "＋ 저장한 위젯에서 항목 추가"}
              </option>
              {copies.map((w, i) => (
                <optgroup key={w.id} label={w.title}>
                  {w.card.blocks.map((b, j) => (
                    <option key={j} value={i + "/" + j}>
                      {b.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
          <div className="canvas-pair canvas-timing">
            <label>
              {tr("갱신 간격 (초)")}
              <input
                type="number"
                min={10}
                max={86400}
                required
                value={card.refresh_interval || ""}
                onChange={(e) => set({ refresh_interval: e.target.valueAsNumber }, "refresh_interval")}
              />
            </label>
            {hasProm && (
              <label>
                PromQL 기간
                <select value={card.window} onChange={(e) => set({ window: e.target.value })}>
                  <option value="instant">현재 값</option>
                  {["1", "6", "24"].map((h) => (
                    <option key={h} value={h + "h"}>
                      {tr("최근")} {h}{tr("시간")}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
        <section className="canvas-right" ref={panel}>
          {!current ? (
            <>
              <h3>빈 위젯에서 시작하기</h3>
              <p>
                서비스 지표, 앱 상태, 날씨와 시계를 한 카드에 넣을 수 있습니다. 기존 위젯의 구성을 가져와도
                원본은 그대로 유지됩니다.
              </p>
              {copies.length > 0 && (
                <label>
                  저장한 위젯 복사
                  <select
                    value=""
                    onChange={(e) => {
                      const source = copies.find((w) => w.id === e.target.value)!;
                      if (!title.trim()) setTitle((source.title + " 복사본").slice(0, 80));
                      remember();
                      setCard(source.card);
                      select(0);
                    }}
                  >
                    <option value="" disabled>
                      구성 가져오기
                    </option>
                    {copies.map((w) => (
                      <option key={w.id} value={w.id!}>
                        {w.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          ) : (
            <>
              <div className="canvas-line">
                <b>
                  {selected + 1} · {names[current.kind]}
                </b>
                <div className="metric-actions">
                  <button
                    type="button"
                    aria-label="항목 앞으로"
                    disabled={selected === 0}
                    onClick={() => move(selected, selected - 1)}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label="항목 뒤로"
                    disabled={selected === blocks.length - 1}
                    onClick={() => move(selected, selected + 1)}
                  >
                    <ArrowDown size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label="항목 복제"
                    disabled={blocks.length >= 6}
                    onClick={() => insert({ ...current,definition:undefined,measure:undefined })}
                  >
                    <Copy size={15} />
                  </button>
                  <button type="button" aria-label={tr("항목 삭제")} onClick={drop}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
              {notice && (
                <div className="canvas-reference-note" role="status">
                  {notice.index == null ? (
                    notice.text
                  ) : (
                    <button type="button" onClick={() => choose(notice.index!)}>
                      {notice.text} 계산식 보기
                    </button>
                  )}
                </div>
              )}
              <BlockExtras block={current} change={change}>
                <PageControls
                  key={JSON.stringify([selected, pageOf(current)])}
                  blocks={blocks}
                  selected={selected}
                  apply={(next) => set({ blocks: next })}
                />
              </BlockExtras>
              <BlockForm
                before={blocks.slice(0, selected)}
                b={current}
                change={change}
                catalog={catalog}
                widgets={widgets}
                selectServer={selectServer}
                others={!!others}
                connect={() => connect(true)}
              />
              {readings[selected]?.error && <small role="alert">{readings[selected].error}</small>}
            </>
          )}
        </section>
      </div>
      {bad >= 0 && (
        <button className="canvas-problem" type="button" onClick={() => choose(bad)}>
          {bad + 1}번 항목 · {issue(blocks[bad], catalog, bad, blocks)}
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="canvas-actions">
        <button
          type="button"
          className="canvas-jump"
          onClick={() => sample.current?.scrollIntoView({ block: "start" })}
        >
          미리보기 ↑
        </button>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              remember();
              setEnabled(e.target.checked);
            }}
          />
          {tr("위젯 활성화")}
        </label>
        {remove && (
          <button type="button" className="secondary-button danger" disabled={saving} onClick={remove}>
            {tr("위젯 삭제")}
          </button>
        )}
        <button type="button" className="secondary-button" disabled={saving} onClick={back}>
          {seed ? "이전" : item ? "취소" : "목록"}
        </button>
        <button className="primary-button" disabled={saving || !title.trim() || !blocks.length || bad >= 0}>
          <Check size={15} />
          {item ? "설정 저장" : bookmark ? "저장하고 북마크에 추가" : "내 위젯에 저장"}
        </button>
      </div>
    </form>
  );
}

type Props = {
  before: Block[];
  b: Block;
  change: (patch: Partial<Block>) => void;
  catalog: Catalog;
  widgets: Instance[];
  selectServer: (server: string, all?: boolean) => void;
  others: boolean;
  connect: () => void;
};
function BlockForm({ before, b, change, catalog, widgets, connect, selectServer, others }: Props) {
  const { kind } = b;
  const servers = connections(catalog, kind) ?? {};
  const digits = numericBlock(b);
  const canGraph = digits && remote(kind);
  const source = catalog[native[kind]];
  const app = tools.find((t) => t.id === b.field);
  const option = kind === "clock" ? "zone" : "target_date";
  const localField = source?.options.properties[option];
  const preset = catalog["prometheus.overview"]?.options.properties.metrics.default;
  type Preset = { name: string; query: string; unit: string; decimals: number };
  const queries: Preset[] =
    kind !== "prometheus"
      ? []
      : [
          ...(Array.isArray(preset) ? (preset as Preset[]) : []),
          { name: "가동 대상", query: "sum(up)", unit: "개", decimals: 0 },
          ...widgets
            .filter((w) => w.integration_id === b.server && w.widget_type === "prometheus.query")
            .map(({ title, config }) => ({
              name: (title || String(config.query)).slice(0, 40),
              query: String(config.query),
              unit: String(config.unit),
              decimals: Number(config.decimals),
            })),
        ];
  return (
    <>
      {source?.sources && (
        <label>
          {tr("데이터 소스")}
          <select
            value={b.server}
            onChange={(e) => {
              const server = e.target.value;
              change({
                server,
                ...(kind === "metric" &&
                b.field === "value" &&
                (b.label === "측정값" || b.label === servers[b.server]?.slice(0, 40))
                  ? { label: servers[server].slice(0, 40) }
                  : {}),
              });
            }}
          >
            <option value="" disabled>
              소스 선택
            </option>
            {Object.entries(servers).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          {!Object.keys(servers).length && (
            <small>
              {kind === "metric"
                ? "설정에서 하단바 지표를 등록하거나 관리자에게 공유를 요청하세요."
                : "설정에서 프록시 소스를 먼저 등록하세요."}
            </small>
          )}
        </label>
      )}
      {localField && (
        <Option
          name={option}
          field={localField}
          value={b.content}
          change={(content) => change({ content: String(content) })}
        />
      )}
      {services[kind] && (
        <div className="canvas-server">
          <label>
            {tr("연동 서버")}
            <select value={b.server} onChange={(e) => selectServer(e.target.value)}>
              <option value="" disabled>
                서버 선택
              </option>
              {Object.entries(servers).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="secondary-button" onClick={connect}>
            <Plus size={14} />
            {tr("서버 연결")}
          </button>
        </div>
      )}
      {others && b.server && services[kind] && (
        <button type="button" onClick={() => selectServer(b.server, true)}>
          모든 {names[kind]} 항목에 이 서버 적용
        </button>
      )}
      {fields[kind] && kind !== "prometheus" && (
        <label>
          {kind === "clock" || kind === "countdown" ? "표시 항목" : "지표"}
          <select
            value={b.field}
            onChange={(e) =>
              change({
                ...metric(fields[kind].find((f) => f[0] === e.target.value)!),
                maximum: 100,
                ...(kind === "metric" && e.target.value === "value" && servers[b.server]
                  ? { label: servers[b.server].slice(0, 40) }
                  : {}),
              })
            }
          >
            {fields[kind].map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === "prometheus" && (
        <>
          <label>
            기본값 또는 저장한 식
            <select
              value=""
              onChange={(e) => {
                const q = queries[Number(e.target.value)];
                change({ label: q.name, content: q.query, unit: q.unit, decimals: q.decimals });
              }}
            >
              <option value="" disabled>
                PromQL 가져오기
              </option>
              {queries.map((q, i) => (
                <option value={i} key={i}>
                  {q.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            PromQL
            <textarea
              rows={2}
              required
              spellCheck={false}
              maxLength={1024}
              value={b.content}
              onChange={(e) => change({ content: e.target.value.replace(/[\r\n\t]/g, " ") })}
            />
          </label>
        </>
      )}
      {kind === "app" && (
        <label>
          앱 선택
          <select
            value={b.field}
            onChange={(e) =>
              change({
                field: e.target.value,
                label: tools.find((t) => t.id === e.target.value)!.name,
                view: "status",
              })
            }
          >
            {tools.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === "app" && (
        <label>
          앱에 표시할 내용
          <select
            value={b.view || "status"}
            onChange={(e) => change({ view: e.target.value as Block["view"] })}
          >
            {Object.entries(appViews)
              .filter(([key]) => !app?.local || !["updated", "count"].includes(key))
              .map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
          </select>
        </label>
      )}
      <label>
        표시 이름
        <input required value={b.label} maxLength={40} onChange={(e) => change({ label: e.target.value })} />
      </label>
      {kind === "text" && (
        <label>
          텍스트 내용
          <textarea
            required
            rows={3}
            maxLength={2000}
            value={b.content}
            onChange={(e) => change({ content: e.target.value })}
          />
        </label>
      )}
      {kind === "formula" && (
        <FormulaInput before={before} value={b.content} change={(content) => change({ content })} />
      )}
      {kind === "number" && (
        <label>
          표시 값
          <input
            type="number"
            required
            step="any"
            value={Number.isFinite(b.amount) ? b.amount : ""}
            onChange={(e) => change({ amount: e.target.valueAsNumber })}
          />
        </label>
      )}
      {digits && (
        <div className="canvas-pair">
          <label>
            {tr("표시 방식")}
            <select
              value={b.display}
              onChange={(e) =>
                change({
                  display: e.target.value as Block["display"],
                  maximum: b.maximum > 0 ? b.maximum : 100,
                })
              }
            >
              <option value="number">숫자</option>
              <option value="bar">막대</option>
              {canGraph && <option value="trend">추이 그래프</option>}
            </select>
          </label>
          {b.display === "bar" && (
            <label>
              막대 최댓값
              <input
                type="number"
                step="any"
                required
                value={Number.isFinite(b.maximum) ? b.maximum : ""}
                onChange={(e) => change({ maximum: e.target.valueAsNumber })}
              />
            </label>
          )}
          <label>
            {tr("단위")}
            <input
              placeholder={["weather", "metric"].includes(kind) ? "자동" : ""}
              value={b.unit}
              maxLength={16}
              onChange={(e) => change({ unit: e.target.value })}
            />
          </label>
          <label>
            소수 자릿수
            <select value={b.decimals} onChange={(e) => change({ decimals: Number(e.target.value) })}>
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {b.display === "trend" && (
        <small>제공된 기록이 없으면 조회한 값이 두 개 이상 쌓일 때부터 추이가 표시됩니다.</small>
      )}
      {digits && (
        <>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={!!b.conditional}
              onChange={(e) => change({ conditional: e.target.checked })}
            />
            조건에 따라 색상 변경
          </label>
          {b.conditional && (
            <div className="canvas-pair">
              <label>
                {tr("기준값")}
                <input
                  type="number"
                  required
                  step="any"
                  min={-1e12}
                  max={1e12}
                  value={b.threshold ?? 0}
                  onChange={(e) =>
                    change({ threshold: e.target.value === "" ? undefined : Number(e.target.value) })
                  }
                />
              </label>
              <label>
                조건
                <select
                  value={b.comparison ?? "above"}
                  onChange={(e) => change({ comparison: e.target.value as Block["comparison"] })}
                >
                  <option value="above">이상</option>
                  <option value="below">이하</option>
                </select>
              </label>
              <label>
                조건 충족 시
                <select value={b.warning ?? "red"} onChange={(e) => change({ warning: e.target.value })}>
                  {Object.entries(colors).map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </>
      )}
      <div className="canvas-swatches" role="group" aria-label="강조색">
        {Object.entries(colors).map(([value, name]) => (
          <button
            type="button"
            key={value}
            title={name}
            aria-label={name}
            aria-pressed={b.color === value}
            style={{ background: "var(--" + value + ")" }}
            onClick={() => change({ color: value })}
          >
            {value === b.color && <Check size={14} />}
          </button>
        ))}
      </div>
      <label className="checkbox-label">
        항목 아이콘
        <select value={b.icon || ""} onChange={(e) => change({ icon: e.target.value })}>
          {Object.entries({
            "": "없음",
            cpu: "CPU",
            cloud: "클라우드",
            star: "별",
            clock: "시계",
            disk: "디스크",
            memory: "메모리",
            energy: "전력",
            chart: "차트",
            heart: "하트",
            note: "메모",
            server: "서버",
          }).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={!!b.divider}
          onChange={(e) => change({ divider: e.target.checked })}
        />
        위쪽 구분선
      </label>
      <label>
        <input type="checkbox" checked={b.wide} onChange={(e) => change({ wide: e.target.checked })} />한 줄
        전체 사용
      </label>
    </>
  );
}
