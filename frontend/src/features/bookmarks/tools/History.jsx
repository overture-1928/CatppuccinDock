import {ask as askUser} from "../../../shared/core/confirm";
import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {signal} from "../../dock/editor/signals"
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import {Readable} from "../../workspace/research/Readable"
import {Plot, Notes, useMarks} from "../../widgets/templates/Chart"
import {combine} from "../../dock/insights/history"
import { useEffect, useState, useRef } from "react";
import { History, Radio } from "lucide-react";
import { useCenter } from "../../dock/center/useHub";
import { useHistory, endpoints } from "../../operations/services/readings";
import { stored, remember } from "../../../shared/core/storage";
import { appendSample, historyAt, historyId, summary } from "../../dock/panels/metrics";
import { stamp } from "../../dock/panels/logic";

export const fmt = (n) =>
  Number.isFinite(n) ? n.toLocaleString(displayLocale(), { maximumFractionDigits: 2 }) : "—";
export const origin = (item) => item?.integration_id || item?.config?.blocks?.find?.((b) => b.server)?.server;
export const historical = (item) =>
  !!(origin(item) || item?.source_id || /^(monitoring|network|proxy)\./.test(item?.widget_type));
const key = (h) => "dock:widget-history:" + h.owner;
export function archive(h) {
  try {
    return JSON.parse(stored(key(h)) || "{}") || {};
  } catch {
    return {};
  }
}
export function clearLocal(h, widget) {
  const rest = Object.entries(archive(h)).filter(([k]) => k.slice(0,k.lastIndexOf("-")) !== widget)
  remember(key(h), JSON.stringify(Object.fromEntries(rest)))
  window.dispatchEvent(new Event("dock:metrics-changed"))
  h.desk.seek(0)
}
export function recorded(h, item) {
  const id=historyId(item)
  return combine(archive(h)[id],h.desk?.archive?.series?.[id]);
}
export function useRecord(h, item, data, at, stale) {
  useEffect(() => {
    if (!h?.desk?.prefs || !item?.id || !historical(item) || !data || stale || !at) return;
    const values = summary(data, item);
    if (!Object.keys(values).length) return;
    const history = archive(h),
      id = historyId(item),
      previous = history[id] || [];
    if (previous.at(-1)?.[0] >= at) return;
    h.desk.archive.send(id,at,values);
    history[id] = appendSample(previous, at, values);
    // Bound account storage, evict the least recent samples first.
    let rows = Object.entries(history)
      .filter(([, v]) => v.at(-1)?.[0] >= at - 604800)
      .sort((a, b) => b[1].at(-1)[0] - a[1].at(-1)[0])
      .slice(0, 120);
    let json = JSON.stringify(Object.fromEntries(rows));
    while (json.length > 800000) {
      rows = rows.map(([k, v]) => [k, v.slice(-Math.ceil(v.length * 0.75))]);
      if (rows.every(([, v]) => v.length <= 3)) rows.pop();
      json = JSON.stringify(Object.fromEntries(rows));
    }
    remember(key(h), json);
    window.dispatchEvent(new Event("dock:metrics-changed"));
  }, [h?.owner, h?.desk?.archive?.send, !!h?.desk?.prefs, item, data, at, stale]);
}
import {bind} from "../../dock/activity/logic"
export function linkedItem(h, item, override) {
  const group=h?.desk?.prefs?.utility?.bus?.[item?.id]
  return bind(linkedSource(h,item,override),group&&h.desk.contexts?.[group])
}
function linkedSource(h,item,override){
  const group = override || h?.desk?.prefs?.sync?.[item?.id];
  if (!group) return item;
  const id = origin(item),
    servers = endpoints(h),
    provider = servers.find((s) => s.id === id)?.provider;
  const target = h.desk.sources[group + "|" + provider];
  if (!target || !servers.some((s) => s.id === target && s.provider === provider)) return item;
  if (item.integration_id) return target===id?item:switchedItem(item,target);
  return {
    ...item,
    config: {
      ...item.config,
      blocks: item.config.blocks.map((b) => (b.server === id ? { ...b, server: target } : b)),
    },
  };
}
// Read switched sources through the existing provider preview API. The stored
// widget remains bound to its original server for edits and privileged actions.
export function switchedItem(item,target){
  return {...item,integration_id:target,config:{...item.config,_bound:true,_switched:true}};
}
export function Source({ item,override="" }) {
  const h = useCenter(),
    group = override || h?.desk?.prefs?.sync?.[item?.id];
  if (!group) return null;
  const servers = endpoints(h),
    id = origin(item),
    provider = servers.find((s) => s.id === id)?.provider,
    k = group + "|" + provider;
  const list = servers.filter((s) => s.provider === provider);
  return (
    <select
      className="dk-sync"
      aria-label={group + " 연결 전환"}
      title={group + " · " + (list.find((s) => s.id === id)?.name || "")}
      value={h.desk.sources[k] || ""}
      onChange={(e) => {
        const server=e.target.value,bus=h.desk.prefs?.utility?.bus[item.id]
        h.desk.choose({ ...h.desk.sources, [k]: server })
        signal(h,item.id,bus)
        if(bus)h.desk.send(prev=>({...prev,[bus]:{...prev[bus],server,vmid:""}}))
      }}
    >
      <option value="">{group} · 기본</option>
      {list.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}
export function Links() {
  const h = useCenter(),
    d = h.desk,
    widgets = h.widgets.filter((w) => origin(w));
  const [id, pick] = useState(widgets[0]?.id || ""),
    [group, set] = useState(d.prefs.sync[id] || "");
  if (!widgets.length) return <small>서버에 연결한 위젯을 먼저 추가하세요.</small>;
  return (
    <>
      <small>
        같은 그룹과 서비스 종류를 쓰는 카드가 함께 바뀝니다. 여러 서버를 쓰는 카드에서는 첫 서버가 바뀝니다.
      </small>
      <select
        aria-label="연결할 위젯"
        value={id}
        onChange={(e) => {
          pick(e.target.value);
          set(d.prefs.sync[e.target.value] || "");
        }}
      >
        {widgets.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name} · {d.prefs.sync[w.id] || "독립"}
          </option>
        ))}
      </select>
      <SuggestInput
        aria-label="연결 그룹"
        placeholder={tr("그룹 이름")}
        items={Object.values(d.prefs.sync)}
        maxLength={80}
        value={group}
        onValueChange={next => set(next)}
      />
      <button disabled={!group.trim() || d.saving} onClick={() => d.put("sync", id, group.trim())}>
        {tr("그룹 연결")}
      </button>
      {d.prefs.sync[id] && <button onClick={() => d.put("sync", id, null)}>{tr("연결 해제")}</button>}
      <small>되감기용 숫자 기록은 이 기기에 최대 7일간 보관합니다.</small>
      <button
        onClick={async () => {
          if (await askUser("이 계정의 기기 내 위젯 기록을 지울까요?")) {
            remember(key(h), "{}");
            d.seek(0);
          }
        }}
      >
        이 기기 기록 지우기
      </button>
    </>
  );
}
export function Rewind({ metrics = [] }) {
  const h = useCenter(),
    d = h?.desk,
    [open, show] = useState(false),
    [now, set] = useState(0),
    root = useRef();
  useEffect(() => {
    if (!open) return;
    const outside = (e) => {
      if (!root.current?.contains(e.target)) show(false);
    };
    const escape = (e) => {
      if (e.key === "Escape") show(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  if (
    !d?.prefs ||
    (!d.rewind && !metrics.length && !h.board.dashboard.data?.widgets.some((w) => w.enabled && historical(w)))
  )
    return null;
  return (
    <div className="dk-time" ref={root}>
      <button
        className="statusbar-widget"
        title={tr("시점 되감기")}
        aria-label={tr("시점 되감기")}
        aria-pressed={!!d.rewind}
        onClick={() => {
          set(Math.floor(Date.now() / 1000));
          show(!open);
        }}
      >
        <History size={15} />
        {!!d.rewind && <span>{stamp(d.rewind)}</span>}
      </button>
      {open && (
        <div
          className="dk-slider dk-body"
          onKeyDown={(e) => {
            if (e.key === "Escape") show(false);
          }}
        >
          <strong>{d.rewind ? stamp(d.rewind) : "실시간"}</strong>
          <input
            aria-label="과거 시점"
            type="range"
            min={now - 604800}
            max={now}
            step={60}
            value={d.rewind || now}
            onChange={(e) => d.seek(+e.target.value === now ? 0 : +e.target.value)}
          />
          <div className="dk-row">
            {[1, 6, 24, 72].map((n) => (
              <button key={n} onClick={() => d.seek(now - n * 3600)}>
                {n}시간 전
              </button>
            ))}
            <button
              onClick={() => {
                d.seek(0);
                show(false);
              }}
            >
              <Radio size={14} /> {tr("실시간")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
export function Past({ item }) {
  const h = useCenter(),
    q = useHistory(),
    at = h.desk.rewind;
  const local = historyAt(recorded(h, item), at);
  const sample =
    local ||
    historyAt(
      (q.data?.series?.[origin(item)] || []).filter(([t]) => t + 3600 <= at),
      at,
    );
  const primary = item.config.metric || item.widget_type.split(".")[1];
  const rows = Object.entries(sample?.[1] || {}).sort(
    ([a], [b]) => Number(b === primary) - Number(a === primary),
  );
  const labels = {
    cpu: "CPU",
    memory: "메모리",
    storage: "스토리지",
    guests: "게스트",
    nodes: "노드",
    added: "추가",
    changed: "변경",
    removed: "삭제",
  };
  return (
    <div className="dk-past">
      <small>
        {sample
          ? stamp(sample[0]) + (local ? " · 기록" : " · 서버 시간 평균")
          : "선택한 시각 이전 2시간 내 기록 없음"}
      </small>
      <div className="dk-grid">
        {rows.slice(0, 6).map(([k, v]) => (
          <span key={k}>
            {labels[k] || k}{" "}
            <strong>
              {fmt(v)}
              {item.widget_type.startsWith("proxmox.") && ["cpu", "memory", "storage"].includes(k) ? "%" : ""}
            </strong>
          </span>
        ))}
      </div>
      {rows.length > 6 && (
        <details>
          <summary>{tr("나머지")} {rows.length - 6}{tr("개")}</summary>
          {rows.slice(6).map(([k, v]) => (
            <div key={k}>
              {k} · {fmt(v)}
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
export function Trend({ points, marks = [], at, select, range }) {
  if (!points.length) return <small>표본이 없습니다.</small>;
  const first = points[0][0],
    last = points.at(-1)[0],
    values = points.map((p) => p[1]),
    min = Math.min(...values),
    max = Math.max(...values);
  const x = (t) => 6 + ((t - first) / (last - first || 1)) * 388,
    y = (v) => 78 - ((v - min) / (max - min || 1)) * 68;
  return (
    <Readable points={points} select={select}><figure className="dk-trend">
      <Plot first={first} last={last} select={select} range={range} label={"최소 " + fmt(min) + " 최대 " + fmt(max)}>
        {marks.filter(m=>m.end&&m.end>=first&&m.at<=last).map((m,i)=><rect key={i} x={x(Math.max(first,m.at))} width={x(Math.min(last,m.end))-x(Math.max(first,m.at))} height={90} fill="var(--mauve)" opacity={.16}><title>{m.label}</title></rect>)}
        <polyline
          points={points.map(([t, v]) => x(t) + "," + y(v)).join(" ")}
          fill="none"
          stroke="var(--green)"
          strokeWidth="2"
        />
        {points.map(([t, v]) => (
          <circle key={t} cx={x(t)} cy={y(v)} r="2" fill="var(--green)">
            <title>
              {stamp(t)} · {fmt(v)}
            </title>
          </circle>
        ))}
        {[...marks, ...(at ? [{ at, label: "비교 시점" }] : [])]
          .filter((m) => m.at >= first && m.at <= last)
          .map((m, i) => (
            <line
              key={i}
              x1={x(m.at)}
              x2={x(m.at)}
              y1="5"
              y2="84"
              stroke={m.at === at ? "var(--peach)" : "var(--mauve)"}
              strokeDasharray="4 2"
              strokeWidth="2"
            >
              <title>
                {stamp(m.at)} · {m.label}
              </title>
            </line>
          ))}
      </Plot>
      <figcaption>
        {stamp(first)} ~ {stamp(last)} · {fmt(min)} ~ {fmt(max)}
      </figcaption>
    </figure></Readable>
  );
}
export function Related({ item }) {
  const h = useCenter(),
    q = useHistory(),
    server = origin(item),
    local = recorded(h, item);
  const series = q.data?.series?.[server] || [],
    notes=useMarks(server,true),markers=notes.marks,[interval,setInterval]=useState([])
  const where=interval.length===2?interval:null
  const rows = local.length > 1 || !series.length ? local : series;
  const list = Object.keys(rows.at(-1)?.[1] || {}),
    [selected, choose] = useState(""),
    metric = list.includes(selected) ? selected : list[0];
  const siblings =
    h.board.dashboard.data?.widgets.filter(
      (w) => w.enabled && w.id !== item.id && origin(linkedItem(h, w)) === server,
    ) || [];
  return (
    <div className="dk-body">
      <div className="dk-row">
        {list.map((k) => (
          <button key={k} aria-pressed={metric === k} onClick={() => choose(k)}>
            {k} · {fmt(rows.at(-1)[1][k])}
          </button>
        ))}
      </div>
      <Trend
        points={rows.filter(([, v]) => Number.isFinite(v[metric])).map(([t, v]) => [t, v[metric]])}
        marks={markers} select={setInterval} range={where} at={interval[0]}
      />
      {server&&<Notes notes={notes} server={server} at={interval[0]} range={where}/>}
      {markers.map((m) => (
        <small key={m.id || "room"+m.index}>
          {stamp(m.at)} · {m.kind} · {m.label}
        </small>
      ))}
      {siblings.map((w) => (
        <button
          key={w.id}
          onClick={() => {
            h.forge.inspectWidget(w.id);
            h.setPanel("위젯 상세");
          }}
        >
          같은 서버 · {w.title || w.widget_type}
        </button>
      ))}
    </div>
  );
}
