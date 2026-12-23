import {DateField} from "../../../shared/ui/DateField";
import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { endpoints } from "../../operations/services/readings";
import { Pick } from "../panels/Shared";
import { linkedItem } from "../../bookmarks/tools/History";
import { useGrids } from "./Layout";
import { stamp } from "../panels/logic";

export function Bus() {
  const h = useCenter(),
    d = h.desk,
    bus = d.prefs.utility.bus,
    servers = endpoints(h),
    [selected, pick] = useState(""),
    [name, set] = useState(""),
    [group, select] = useState("");
  const w = h.widgets.find((v) => v.id === selected) || h.widgets[0];
  if (!w) return <small>위젯을 먼저 추가하세요.</small>;
  const groups = [...new Set(h.widgets.map((v) => bus[v.id]).filter(Boolean))],
    channel = groups.includes(group) ? group : bus[w.id] || groups[0];
  const ctx = (channel && d.contexts[channel]) || {};
  function send(values) {
    d.send((prev) => ({ ...prev, [channel]: { ...ctx, ...values } }));
  }
  const server = servers.find((v) => v.id === ctx.server);
  const logs = h.events.filter(
    (e) =>
      (!server || e.message.includes(server.name) || e.message.includes(server.id)) &&
      (!ctx.vmid || e.message.includes(ctx.vmid)) &&
      (!ctx.date ||
        new Date(e.at * 1000).toLocaleDateString("sv-SE", { timeZone: d.prefs.zone }) === ctx.date),
  );
  async function assign(value) {
    const next = { ...bus };
    if (value) next[w.id] = value;
    else delete next[w.id];
    if (await d.configure({ bus: next })) {
      select(value);
      set("");
    }
  }
  return (
    <>
      <small>
        같은 그룹에 Proxmox와 차트 위젯을 넣으세요. 상세 화면에서 VM을 선택하면 이 창의 연결된 PromQL과
        이벤트에 반영됩니다.
      </small>
      <Pick
        label="보내거나 받을 위젯"
        value={w.id}
        items={h.widgets}
        set={(id) => {
          pick(id);
          set("");
          select(bus[id] || "");
        }}
      />
      <div className="pu-row">
        <label>
          {tr("그룹 이름")}
          <SuggestInput
            value={name}
            maxLength={40}
            items={groups}
            placeholder={bus[w.id] || "예시 · 홈 서버"}
            onValueChange={next => set(next)}
          />
        </label>
        <button disabled={d.saving || !name.trim()} onClick={() => assign(name.trim())}>
          {tr("그룹 연결")}
        </button>
        {bus[w.id] && (
          <button disabled={d.saving} onClick={() => assign("")}>
            해제
          </button>
        )}
      </div>
      <small>쿼리에서 $vmid, $server, $date 를 사용하세요. 선택값만 대입하며 원본 쿼리는 유지됩니다.</small>
      <code>{'pve_up{vmid="$vmid"}'}</code>
      {channel && (
        <>
          <Pick
            label="전달할 그룹"
            value={channel}
            set={select}
            items={groups.map((id) => ({ id, name: id }))}
          />
          <Pick
            label="서버"
            value={ctx.server || ""}
            items={servers}
            set={(server) => send({ server, vmid: "" })}
            empty="전체"
          />
          <div className="or-pair">
            <label>
              VM 번호
              <input
                value={ctx.vmid || ""}
                inputMode="numeric"
                onChange={(e) => send({ vmid: e.target.value.replace(/\D/g, "").slice(0, 12) })}
              />
            </label>
            <label>
              {tr("날짜")}
              <DateField type="date" value={ctx.date || ""} onChange={(e) => send({ date: e.target.value })} />
            </label>
          </div>
          <button onClick={() => send({ server: "", vmid: "", date: "" })}>선택 초기화</button>
          {h.widgets
            .filter((v) => bus[v.id] === channel)
            .map((v) => (
              <div className="pu-card" key={v.id}>
                <strong>{v.name}</strong>
                <Provenance item={linkedItem(h, v)} />
              </div>
            ))}
          <strong>
            {server?.name || "전체 서버"} ·{" "}
            {server?.error ? "연결 오류" : server?.at ? "최근 확인 " + stamp(server.at) : "이벤트"} ·{" "}
            {logs.length}{tr("건")}
          </strong>
          {logs.slice(0, 8).map((e, i) => (
            <small key={i}>
              {stamp(e.at)} · {e.message}
            </small>
          ))}
        </>
      )}
    </>
  );
}
function Provenance({ item }) {
  const h = useCenter(),
    catalog = h.board.catalog.data?.[item.widget_type],
    servers = endpoints(h),
    c = item.config || {};
  const server = (id) =>
    servers.find((v) => v.id === id)?.name || catalog?.connections?.[id] || catalog?.sources?.[id] || id;
  return (
    <>
      <small>
        {catalog?.module_name || item.widget_type} ·{" "}
        {server(item.integration_id || item.source_id) || c.target_app || "위젯 설정"}
      </small>
      {c.query && <code>{c.query}</code>}
      {c.metrics?.map?.(
        (v, i) =>
          v.query && (
            <code key={i}>
              {v.name} · {v.query}
            </code>
          ),
      )}
      {c.blocks?.map((b, i) => (
        <div key={i}>
          <small>
            {i + 1} · {b.label || b.kind} {server(b.server)} {b.field}
          </small>
          {["formula", "prometheus"].includes(b.kind) && <code>{b.content}</code>}
        </div>
      ))}
    </>
  );
}
const depends = (w, id) =>
  w.integration_id === id || w.source_id === id || w.config.blocks?.some((b) => b.server === id);
export function Origin() {
  const h = useCenter(),
    grids = useGrids(h),
    [id, select] = useState(""),
    [server, pick] = useState(""),
    services = endpoints(h),
    [mode, set] = useState("widget");
  const widgets = (h.board.dashboard.data?.widgets || []).map((w) => ({
    ...w,
    name: w.title || h.board.catalog.data?.[w.widget_type]?.name || w.widget_type,
  }));
  const s = services.find((v) => v.id === server) || services[0],
    item = widgets.find((v) => v.id === id) || widgets[0];
  const affected =
    mode === "widget" ? (item ? [item] : []) : s ? widgets.filter((v) => depends(v, s.id)) : [];
  const ids = affected.map((v) => v.id),
    probes = h.probes.filter(
      (v) => ids.includes(v.config.widget) || (mode === "service" && s && v.config.server === s.id),
    );
  const touched = (p) => probes.some((v) => v.id === p);
  const graphs = (h.forge.graphs.data?.graphs || []).filter(
    (g) =>
      touched(g.trigger) ||
      g.nodes.some((n) => touched(n.probe) || (n.kind === "show" && ids.includes(n.key))),
  );
  const flows = (h.extra.flows || []).filter(
    (f) =>
      f.probes.some(touched) || ids.includes(f.widget) || (mode === "service" && s && f.service === s.id),
  );
  const links =
    mode === "service" && s ? h.links.filter((l) => h.extra.bindings?.[l.id]?.includes(s.id)) : [];
  return (
    <>
      <Pick
        label="변경할 대상"
        items={[
          { id: "widget", name: "위젯" },
          { id: "service", name: "서비스 연결" },
        ]}
        value={mode}
        set={set}
      />
      {mode === "service" ? (
        <Pick label={tr("서비스")} value={s?.id || ""} items={services} set={pick} />
      ) : (
        <Pick label={tr("위젯")} value={item?.id || ""} items={widgets} set={select} />
      )}
      <strong>
        영향 범위 · 위젯 {affected.length} · 감시 {probes.length} · 자동화 {graphs.length + flows.length} ·
        북마크 {links.length}
      </strong>
      <small>저장한 참조를 기준으로 연결을 바꾸거나 삭제할 때 확인할 항목입니다.</small>
      {grids.some((q) => q.error) && <small>일부 기기 배치를 확인할 수 없습니다.</small>}
      {affected.map((v) => (
        <div className="pu-card" key={v.id}>
          <strong>{v.name}</strong>
          <Provenance item={v} />
          <small>
            {grids
              .flatMap((q, i) =>
                q.data?.tiles.some((t) => t.i === "widget-" + v.id) ? [["PC", "태블릿", "모바일"][i]] : [],
              )
              .join(" · ") || "기기별 배치 없음"}{" "}
            {h.desk.prefs.utility.bus[v.id]}
          </small>
          <button
            onClick={() => {
              h.setPanel("");
              h.board.showWidgets(true);
              h.board.setIntent({ action: "edit", id: v.id });
            }}
          >
            위젯 설정 열기
          </button>
        </div>
      ))}
      {probes.map((p) => (
        <small key={p.id}>
          감시 · {p.config.name} · {p.config.field}
        </small>
      ))}
      {[...graphs, ...flows].map((g) => (
        <small key={g.id}>자동화 · {g.name}</small>
      ))}
      {links.map((v) => (
        <small key={v.id}>북마크 · {v.title}</small>
      ))}
    </>
  );
}
