import {processRows} from "../../operations/control/pipeline";
import { useState } from "react";
import { useCenter } from "../../dock/center/useHub";
import { useRemote, QueryState } from "../../dock/center/Bridge";
export default function Fields({ config, small }) {
  const rows = config.fields || [];
  const q = useRemote(
    config.server,
    "dashboard",
    { context: JSON.stringify(rows.map((v) => v.path)) },
    Math.max(15, config.refresh_interval || 60) * 1000,
  );
  return (
    <div className="un-summary">
      <QueryState query={q} />
      {processRows(rows,q.data?.items,config.pipeline).slice(0, small ? 2 : 12).map((v) => (
        <div className="wa-pair" key={v.path}>
          <span>{v.name}</span>
          <strong>{v.value==null?"—":v.value.toLocaleString()+" "+(config.pipeline?.unit||"")}</strong>
        </div>
      ))}
    </div>
  );
}

function Branch({ rows, select, prefix = "" }) {
  const groups = new Map();
  for (const v of rows) {
    const key = v.name.slice(prefix.length).split(".")[0];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v);
  }
  return [...groups].map(([key, list]) =>
    list.length === 1 && list[0].name === prefix + key ? (
      <button
        type="button"
        key={key}
        draggable
        onDragStart={(e) => e.dataTransfer.setData("text/plain", list[0].name)}
        onClick={() => select(list[0].name)}
      >
        {key} · {String(list[0].value)}
      </button>
    ) : (
      <details key={key}>
        <summary>
          {key} · {list.length}
        </summary>
        <Branch rows={list} prefix={prefix + key + "."} select={select} />
      </details>
    ),
  );
}
export function Mapping({ s, fields, set }) {
  const q = useRemote(s.id, "dashboard");
  function add(path) {
    if (
      fields.length < 12 &&
      !fields.some((v) => v.path === path) &&
      q.data?.items.some((v) => v.name === path)
    )
      set([...fields, { path, name: path.split(".").at(-1).slice(0, 80) }]);
  }
  return (
    <div className="wa-stack">
      <QueryState query={q} />
      <small>숫자나 참·거짓 필드를 누르거나 오른쪽으로 끌어 놓으세요.</small>
      <div className="un-columns">
        <div className="un-tree">
          <Branch rows={q.data?.items || []} select={add} />
        </div>
        <div
          className="un-drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            add(e.dataTransfer.getData("text/plain"));
          }}
        >
          {!fields.length && "표시할 필드"}
          {fields.map((f, i) => (
            <div key={f.path}>
              <small>{f.path}</small>
              <div className="wf-row">
                <input
                  value={f.name}
                  aria-label={f.path + " 표시 이름"}
                  onChange={(e) => set(fields.map((v) => (v === f ? { ...f, name: e.target.value } : v)))}
                />
                <button type="button" onClick={() => set(fields.filter((_, k) => k !== i))}>
                  제외
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
/** @param {import("../../widgets/contracts").DesignerProps} props */
export function FieldDesigner(props) {
  const { item, seed, save, saving, back, error, remove } = props;
  const h = useCenter(),
    base = item ||
      seed || {
        id: null,
        widget_type: "hub.fields",
        schema_version: 1,
        source_id: null,
        integration_id: null,
        enabled: true,
        layout: { x: 0, y: 0, w: 5, h: 4 },
      };
  const servers = h.services.filter((v) => v.provider === "jsonapi");
  const [server, pick] = useState(base.config?.server || servers[0]?.id || ""),
    [pipeline,update]=useState(base.config?.pipeline||{}),
    [fields, set] = useState(base.config?.fields || []),
    [title, name] = useState(base.title || "API 지표");
  const s = servers.find((v) => v.id === server);
  return (
    <form
      className="settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (s && fields.length) save({ ...base, title, config: { ...base.config, fields, server,pipeline } });
      }}
    >
      <label>
        위젯 이름
        <input required maxLength={80} value={title} onChange={(e) => name(e.target.value)} />
      </label>
      <label>
        JSON API
        <select
          value={server}
          onChange={(e) => {
            pick(e.target.value);
            set([]);
          }}
        >
          <option value="">서버 선택</option>
          {servers.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      {s ? (
        <Mapping s={s} fields={fields} set={set} />
      ) : (
        <small>서비스 연동에서 JSON API를 등록하세요.</small>
      )}
      <details><summary>필터 · 집계 · 단위 변환</summary><div className="wa-grid">
      {Object.entries({match:"이름 또는 경로",minimum:"최솟값",scale:"변환 배수",unit:"표시 단위"}).map(([k,n])=>{
      const num=k==="minimum"||k==="scale";return <label key={k}>{n}<input type={num?"number":"text"} step="any" value={pipeline[k]??(k==="scale"?1:"")} onChange={e=>update({...pipeline,[k]:num?e.target.value===""?k==="scale"?1:null:Number(e.target.value):e.target.value})}/></label>})}
      {Object.entries({group:["묶기","전체","첫 경로","상위 경로"],operation:["계산","그대로","합계","평균","최대","최소","개수"],order:["정렬","원본","오름차순","내림차순"]}).map(([k,[n,...opts]])=><label key={k}>{n}<select value={pipeline[k]||opts[0]} onChange={e=>update({...pipeline,[k]:e.target.value})}>{opts.map(x=><option key={x}>{x}</option>)}</select></label>)}
      </div>{s&&fields.length>0&&<Fields config={{server,fields,pipeline}}/>}</details>
      {error && <p role="alert">{error}</p>}
      <div className="hc-row">
        {remove && (
          <button type="button" onClick={remove}>
            위젯 삭제
          </button>
        )}
        <button type="button" onClick={back}>
          취소
        </button>
        <button className="primary-button" disabled={saving || !s || !fields.length}>
          {item ? "변경 저장" : "위젯 추가"}
        </button>
      </div>
    </form>
  );
}
