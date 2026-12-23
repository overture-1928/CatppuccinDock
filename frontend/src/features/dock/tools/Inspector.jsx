import {tr} from "../../../shared/lib/locale.js";
import {Related} from "../../bookmarks/tools/History"
import {Inspect} from "../../widgets/designer/Chart"
import { useEffect, useState } from "react";
import {useIsMutating, useQuery} from "@tanstack/react-query";
import {NoteField} from "../../widgets/NoteField";
import {useDashboardWrite} from "../../widgets/useDashboardWrite";
import {checklist} from "../../widgets/noteTasks";
import { useCenter } from "../center/useHub";
import { endpoints, useReading } from "../center/Surface";
import { useHistory } from "../../operations/services/readings";
import { QueryState } from "../center/Bridge";
import { Spark } from "../../studio/systems/Boards";
import { Projects } from "../../studio/systems/Systems";
import { resolve } from "../../widgets/registry";
import { derive } from "../../../modules/custom/formula";
import { transform } from "./state";

export function sources(item) {
  return [
    ...new Set([item.integration_id, ...(item.config.blocks || []).map((b) => b.server)].filter(Boolean)),
  ];
}
function Diagnostics({ entry }) {
  const h = useCenter(),
    w = entry.item,
    r = resolve(w.widget_type, entry.spec);
  const q = useQuery({
    queryKey:
      r && !r.local ? ["reading", h.owner, w.widget_type.split(".")[0], r.dataKey(w)] : ["local", w.id],
    enabled: !!r && !r.local,
    queryFn: ({ signal }) => r.load(w, signal),
    refetchInterval: 30000,
  });
  const values = w.widget_type === "custom.canvas" ? derive(w.config, q.data || {}) : {};
  const errors = [
    !r && "표시 모듈 누락",
    !w.enabled && "위젯 비활성",
    q.error?.message,
    q.data?.error,
    q.data?._warning,
    ...sources(w).map(
      (id) =>
        endpoints(h).find((s) => s.id === id)?.error ||
        (!endpoints(h).some((s) => s.id === id) && !w.source_id && "연결을 찾지 못했습니다."),
    ),
  ].filter(Boolean);
  return (
    <div className="pd-stack">
      <b>{errors.join(" · ") || (q.isFetching ? "조회 중" : r?.local ? "로컬 위젯" : "응답 수신")}</b>
      {w.config.blocks?.map((b, i) => (
        <div className="pd-row" key={i}>
          <strong>
            {String.fromCharCode(65 + i)} · {b.label}
          </strong>
          <span>{b.kind === "formula" ? b.content : b.kind}</span>
          <output>
            {values[i]?.error ??
              values[i]?.value ??
              values[i]?.text ??
              (b.kind === "number" ? b.amount : "—")}
          </output>
        </div>
      ))}
      {!r?.local && <button onClick={() => q.refetch()}>{tr("다시 검사")}</button>}
      <button
        onClick={() => {
          h.forge.inspectWidget(w.id);
          h.setPanel("위젯 상세");
        }}
      >
        변경 이력 · 관련 작업
      </button>
    </div>
  );
}

export function Convert({ server, widget }) {
  const h = useCenter(),
    q = useReading(server);
  const [text, set] = useState(""),
    [saved, confirm] = useState(false);
  const [form, update] = useState(h.plus.prefs.transforms?.[widget] || {});
  const edit = (p) => {
    confirm(false);
    update((v) => ({ ...v, ...p }));
  };
  let data =
    q.data?.inventory?.guests ||
    Object.entries(q.data?.metrics || {}).map(([name, value]) => ({ name, value }));
  if (text)
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  const valid =
    Array.isArray(data) &&
    data.length <= 2000 &&
    data.every((r) => r && !Array.isArray(r) && typeof r === "object");
  const keys = valid
    ? [...new Set(data.flatMap(Object.keys))].filter((k) => k.length <= 60).slice(0, 60)
    : [];
  const field = form.field || keys.find((k) => data.some((r) => typeof r[k] === "number")) || "";
  const results = valid && field ? transform(data, { ...form, field }) : [];
  return (
    <div className="pd-stack">
      <QueryState query={q} />
      <label>
        JSON 배열 · 비워두면 연결 지표 사용
        <textarea
          rows={2}
          maxLength={150000}
          value={text}
          onChange={(e) => {
            set(e.target.value);
            edit({ field: "", group: "" });
          }}
          placeholder='[{"name":"NAS","bytes":2048}]'
        />
      </label>
      {!valid && <small>객체 배열을 2,000행까지 입력하세요.</small>}
      <div className="pd-row">
        {["field", "group"].map((k) => (
          <label key={k}>
            {k === "field" ? "숫자 열" : "묶어서 합계"}
            <select
              value={k === "field" ? field : form.group || ""}
              onChange={(e) => edit({ [k]: e.target.value })}
            >
              <option value="">{tr("선택 안 함")}</option>
              {keys.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
        <label>
          필터
          <input value={form.where || ""} onChange={(e) => edit({ where: e.target.value })} />
        </label>
        <label>
          단위 배수
          <input
            type="number"
            step="any"
            value={form.factor ?? 1}
            onChange={(e) => edit({ factor: e.target.value })}
          />
        </label>
        <label>
          {tr("단위")}
          <input maxLength={12} value={form.unit || ""} onChange={(e) => edit({ unit: e.target.value })} />
        </label>
        <button onClick={() => edit({ order: form.order === "asc" ? "desc" : "asc" })}>
          {form.order === "asc" ? "오름차순" : "내림차순"}
        </button>
      </div>
      {!text && (
        <button
          disabled={!results.length}
          onClick={async () =>
            confirm(
              await h.plus.save({
                transforms: {
                  ...h.plus.prefs.transforms,
                  [widget]: { ...form, field, factor: Number(form.factor ?? 1) },
                },
              }),
            )
          }
        >
          {saved ? "저장 완료" : "이 위젯의 변환 설정 저장"}
        </button>
      )}
      <small>{results.length}개 결과 · 상위 100개 표시</small>
      {results.slice(0, 100).map(([k, v], i) => (
        <div className="pd-row" key={k + "-" + i}>
          <span>{k}</span>
          <b>
            {v.toLocaleString()} {form.unit}
          </b>
        </div>
      ))}
    </div>
  );
}

function Note({ w, children }) {
  const h=useCenter();
  const board=h.board;
  const update=useDashboardWrite(board);
  const busy=useIsMutating({mutationKey:board.queryKey})>0;
  const saved=w.config.text;
  const hasChecks=checklist(saved).total>0;
  const [editing,edit]=useState(false);
  const [draft,setDraft]=useState();
  const [message,notify]=useState("");
  const value=draft?.value ?? saved;
  const conflict=draft && draft.original!==saved;
  const disabled=busy||!value.trim()||value===saved||conflict;
  function change(next) {
    notify("");
    setDraft({value:next,original:draft?.original??saved});
  }
  function reset() {
    setDraft(undefined);
    edit(false);
    notify("");
  }
  function submit(event) {
    event.preventDefault();
    if(disabled)return;
    const widgets=board.dashboard.data.widgets;
    if(widgets.find(row=>row.id===w.id)?.config.text!==saved) {
      notify(tr("다른 기기에서 변경되었습니다. 최신 메모를 확인하세요."));
      return;
    }
    update.mutate(widgets.map(row=>row.id===w.id ? {...row,config:{...row.config,text:value}} : row),{
      onSuccess:()=>{reset();notify(tr("저장했습니다."));},
      onError:error=>notify(error.message),
    });
  }
  if(hasChecks&&!editing&&!draft) return <>
    {children}
    <div className="note-edit-actions">
      <small role="status">{message}</small>
      <button type="button" disabled={busy} onClick={()=>edit(true)}>{tr("메모 수정")}</button>
    </div>
  </>;
  return <form className="pd-stack note-pane" onSubmit={submit}>
    <fieldset disabled={update.isPending}>
      <NoteField value={value} limit={2000} change={change}/>
    </fieldset>
    {conflict&&<div role="alert">
      {tr("다른 기기에서 변경되었습니다. 최신 메모를 확인하세요.")}
      <p className="widget-note">{saved}</p>
    </div>}
    <div className="note-edit-actions">
      <small role="status">{message}</small>
      {(editing||draft)&&<button type="button" disabled={busy} onClick={reset}>{tr("취소")}</button>}
      <button className="primary-button" disabled={disabled}>{tr("메모 저장")}</button>
    </div>
  </form>;
}
export function Detail({ entry, children }) {
  const h = useCenter(),
    w = entry.item,
    rule=h.plus.prefs.tiles?.[entry.id]||{},
    [current,set]=useState("내용"),
    [days, span] = useState(7),
    [id, source] = useState(""),
    [metric, field] = useState("");
  const servers = endpoints(h).filter((s) => sources(w).includes(s.id)),
    s = servers.find((s) => s.id === id) || servers[0];
  const list = [
    "내용",
    ...(s ? ["연관 기록","분석","추이", "변환"] : []),
    ...(["docker", "portainer"].includes(s?.provider) ? ["컨테이너"] : []),
    "진단",
  ].filter(k=>k==="내용"||k==="연관 기록"||!rule.tabs||rule.tabs.includes(k))
  const pane=list.includes(current)?current:"내용"
  const initial=h.plus.startPane
  useEffect(()=>{if(initial?.id===entry.id)set(initial.pane)},[initial,entry.id])
  return (
    <div className="pd-detail">
      <nav>
        {list.map((name) => (
          <button key={name} aria-pressed={name === pane} onClick={() => set(name)}>
            {rule.captions?.["t"+["분석","추이","변환","진단","컨테이너"].indexOf(name)]||tr(name)}
          </button>
        ))}
        {servers.length > 1 && (
          <select
            aria-label="분석 연결"
            value={s?.id}
            onChange={(e) => {
              source(e.target.value);
              field("");
              set("추이");
            }}
          >
            {servers.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
      </nav>
      {w.widget_type==="personal.note"&&<div className="pd-body" hidden={pane!=="내용"}>
        <Note key={w.id} w={w}>{children}</Note>
      </div>}
      {(pane!=="내용"||w.widget_type!=="personal.note")&&<div key={pane} className="pd-body">
        {pane === "내용" ? children : pane==="연관 기록"?<Related item={w}/>:pane==="분석"&&s?<Inspect key={s.id} server={s} rule={rule} widget={w}/> : pane === "추이" && s ? (
          <Timeline server={s} days={days} span={span} metric={metric} field={field} />
        ) : pane === "컨테이너" && s ? (
          <Projects server={s} />
        ) : pane === "변환" && s ? (
          <Convert key={s.id} server={s} widget={w.id} />
        ) : (
          <Diagnostics entry={entry} />
        )}
      </div>}
    </div>
  );
}
function Timeline({ server, days, span, metric, field }) {
  const q = useHistory(),
    rows = (q.data?.series?.[server.id] || []).filter(([at]) => at > Date.now() / 1000 - days * 86400);
  const keys = [...new Set(rows.flatMap(([, o]) => Object.keys(o)))];
  return (
    <div className="pd-stack">
      <div className="pd-row">
        <strong>{server.name}</strong>
        {[1, 7, 30].map((n) => (
          <button key={n} aria-pressed={days === n} onClick={() => span(n)}>
            {n}{tr("일")}
          </button>
        ))}
        <select
          aria-label="추이 지표"
          value={metric || keys[0] || ""}
          onChange={(e) => field(e.target.value)}
        >
          {keys.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <QueryState query={q} />
      <Spark list={rows.map(([, v]) => v[metric || keys[0]]).filter(Number.isFinite)} />
    </div>
  );
}
