import {signal} from "../dock/editor/signals"
import {tr} from "../../shared/lib/locale.js";
import {SharedTile} from "./AppTools"
import {Watch, LensView,LensFields} from "../widgets/templates/Lenses"
import { Canvas } from "./Canvas";
import {OrbitTile,tiles} from "../dock/insights/Tiles"
import { Designer as CanvasDesigner } from "../../modules/custom/Designer";
import { blank } from "../../modules/custom/model";
import { useState, useId } from "react";
import { carry } from "../dock/center/DockLive";
import { ArrowUpRight, Radio, X } from "lucide-react";
import { useCenter } from "../dock/center/useHub";
import { apps } from "../apps/catalog";
import { catalog, filter, useIndex } from "./core";
import "./forge.css";
export function View({ config, id="", small = false }) {
  const localId = useId();
  const h = useCenter(),
    q = useIndex(h, !config.lens&&["all", "records", ...apps.map((a) => a.id)].includes(config.source));
  if (!h?.forge?.desk) return <small>내 앱 불러오는 중…</small>;
  if(config.source?.startsWith("scope_"))return <SharedTile config={config} small={small}/>
  if(config.lens)return <LensView id={id} lens={config.lens} small={small}/>
  if(Object.hasOwn(tiles,config.source))return <OrbitTile source={config.source}/>
  if (config.source?.startsWith("board_")) {
    const b = h.forge.desk.boards.find((b) => "board_" + b.id === config.source);
    if (!b) return <small>대시보드를 다시 선택하세요.</small>;
    const custom = b.blocks.find((c) => c.kind === "designer" && c.design);
    if (custom)
      return (
        <div className="fg-view">
          <button onClick={() => h.forge.openBoard(b.id)}>{b.name} ↗</button>
          <Canvas design={custom.design} />
        </div>
      );
    const ids = new Set(b.blocks.map((c) => c.ref));
    const widgets = (h.board.dashboard.data?.widgets || []).filter((w) => ids.has(w.id));
    const services = h.services.filter(
      (s) =>
        ids.has(s.id) ||
        widgets.some((w) => w.integration_id === s.id || w.config.blocks?.some?.((c) => c.server === s.id)),
    );
    const down = services.filter((s) => s.error).length;
    return (
      <div className="fg-view wb-summary">
        <button type="button" onClick={() => h.forge.openBoard(b.id)}>
          <strong>{b.name} ↗</strong>
          <small>
            {b.blocks.length}개 패널 ·{" "}
            {services.length
              ? "연결 " + services.length + " · 오류 " + down
              : b.blocks
                  .slice(0, 3)
                  .map((c) => c.name)
                  .join(" · ")}
          </small>
          <span>
            {b.blocks.slice(0, 8).map((c) => (
              <i key={c.id} style={{ gridColumn: "span " + c.span }} />
            ))}
          </span>
        </button>
      </div>
    );
  }
  const { channels, send, launch } = h.forge;
  const receive = config.receive || "drop_" + localId;
  const dynamic = Object.hasOwn(channels, receive) ? channels[receive] : "";
  const results = filter(catalog(h, q.data, config.source), [config.term, dynamic].filter(Boolean).join(" "));
  const broadcast = (term) => { signal(h,id,config.send,"view"); send((c) => ({ ...c, [config.send]: term })) };
  return (
    <div
      className="fg-view"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-dock-row")) e.preventDefault();
      }}
      onDrop={(e) => {
        const term = e.dataTransfer.getData("application/x-dock-row");
        if (!term) return;
        e.stopPropagation();
        e.preventDefault();
        send((c) => ({ ...c, [receive]: term.slice(0, 100) }));
      }}
    >
      <div>
        <small>
          {config.term || "전체"} · {results.length}{tr("건")}
        </small>
        {dynamic && (
          <button type="button" onClick={() => send((c) => ({ ...c, [receive]: "" }))}>
            {dynamic} <X size={12} />
          </button>
        )}
        {h.forge.desk.apps.some((a) => a.id === config.source) && (
          <button type="button" onClick={() => launch(config.source)}>
            {tr("앱 열기")} <ArrowUpRight size={12} />
          </button>
        )}
      </div>
      <Watch id={id} small={small} ready={!dynamic&&!q.isFetching&&!q.isError&&(q.data||!["all","records",...apps.map(a=>a.id)].includes(config.source))&&(config.source!=="all"&&config.source!=="widgets"||!!h.board.dashboard.data)} items={results.map((v,i)=>({...v,ref:v.ref||((v.app||v.source)+":"+(v.id||i))}))}/>
      {results.slice(0, small ? 2 : 25).map((r, i) => (
        <div key={i}>
          <button
            type="button"
            title={r.detail}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("application/x-dock-row", r.title);
              carry(e, { title: r.title, body: r.detail });
            }}
            onClick={() => (config.send ? broadcast(r.title) : r.open())}
          >
            <strong>{r.title}</strong>
            {!small && <small>{r.detail || r.source}</small>}
          </button>
          {config.send && (
            <button type="button" title="원본 열기" onClick={r.open}>
              <Radio size={13} />
            </button>
          )}
        </div>
      ))}
      {!results.length && (
        <small>{q.isFetching ? "검색 중…" : q.error?.message || "표시할 항목이 없습니다."}</small>
      )}
    </div>
  );
}
/** @param {import("../widgets/contracts").DesignerProps} props */
export function Designer(props) {
  const { item, seed, save, saving, back, error, remove } = props;
  const [combine, compose] = useState(false);
  const h = useCenter();
  const base = item ||
    seed || {
      id: null,
      widget_type: "hub.view",
      schema_version: 1,
      source_id: null,
      integration_id: null,
      enabled: true,
      layout: { x: 0, y: 0, w: 6, h: 4 },
    };
  const [c, set] = useState({
      source: "all",
      term: "",
      send: "",
      receive: "",
      refresh_interval: 60,
      ...base.config,
    }),
    [title, name] = useState(base.title || "내 앱과 검색 결과"),
    [enabled, toggle] = useState(base.enabled);
  if (combine) {
    const block = {
      ...blank("text", 0, props.catalog),
      label: title.slice(0, 40),
      content: c.term.trim() || "*",
      format: "query",
      querySource: c.source,
      wide: true,
    };
    return (
      <CanvasDesigner
        {...props}
        item={null}
        remove={undefined}
        back={() => compose(false)}
        seed={{
          ...base,
          id: null,
          widget_type: "custom.canvas",
          title,
          config: { columns: 1, window: "1h", refresh_interval: 60, blocks: [block] },
        }}
      />
    );
  }
  const prop = (k) => ({ value: c[k], onChange: (e) => set({ ...c, [k]: e.target.value }) });
  return (
    <form
      className="settings-form fg"
      onSubmit={(e) => {
        e.preventDefault();
        save({ ...base, title, enabled, config: c });
      }}
    >
      <label>
        {tr("위젯 이름")}
        <input required maxLength={70} value={title} onChange={(e) => name(e.target.value)} />
      </label>
      {c.lens?<><LensFields value={c.lens} set={lens=>set({...c,lens})}/><button type="button" onClick={()=>set({...c,lens:undefined})}>일반 검색으로 변경</button></>:<><label>
        검색할 곳
        <select {...prop("source")} onChange={e=>{const v=e.target.value;set({...c,source:v});if(tiles[v]&&(title==="내 앱과 검색 결과"||title===tiles[c.source]?.label))name(tiles[v].label)}}>
          <optgroup label="독 센터 요약">{Object.entries(tiles).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}</optgroup>
          {c.source?.startsWith("scope_")&&<option value={c.source}>공유받은 범위</option>}
          <option value="all">{tr("전체")}</option>
          {h?.forge.desk?.boards.map((b) => (
            <option key={b.id} value={"board_" + b.id}>
              대시보드 · {b.name}
            </option>
          ))}
          <option value="links">{tr("북마크")}</option>
          <option value="widgets">{tr("위젯")}</option>
          <option value="records">앱 기록 전체</option>
          {[...(h?.forge?.desk?.apps || []), ...apps.filter((a) => !a.local)].map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {!c.source.startsWith("scope_")&&!tiles[c.source]&&!c.source.startsWith("board_") && (
        <>
          <label>
            {tr("검색어")}
            <input maxLength={100} placeholder="비워 두면 전체 표시" {...prop("term")} />
          </label>
          <div className="fg-pair">
            {["send", "receive"].map((k, i) => (
              <label key={k}>
                {i ? "받을 채널" : "보낼 채널"}
                <input maxLength={36} pattern="[a-zA-Z0-9_\-]*" placeholder="server" {...prop(k)} />
              </label>
            ))}
          </div>
          <small>
            보내는 카드에서 항목을 누르면 같은 채널을 받는 카드가 제목으로 필터링됩니다. 영문, 숫자, _ 또는 -
            를 쓰세요.
          </small>
        </>
      )}
      </>}
      <div inert>
        <View config={c} small />
      </div>
      {!c.lens&&!c.source.startsWith("scope_")&&!tiles[c.source]&&!c.source.startsWith("board_") && (
        <button type="button" className="canvas-start" onClick={() => compose(true)}>
          {tr("커스텀 위젯 만들기")}
        </button>
      )}
      <label>
        <input type="checkbox" checked={enabled} onChange={(e) => toggle(e.target.checked)} /> {tr("위젯 활성화")}
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="hc-row">
        {remove && (
          <button type="button" className="secondary-button" onClick={remove}>
            {tr("위젯 삭제")}
          </button>
        )}
        <button type="button" className="secondary-button" onClick={back}>
          {tr("취소")}
        </button>
        <button className="primary-button" disabled={saving}>
          {item ? "변경 저장" : "위젯 추가"}
        </button>
      </div>
    </form>
  );
}
