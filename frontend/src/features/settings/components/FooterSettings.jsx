import {ask} from "../../../shared/core/confirm";
import {tr, region} from "../../../shared/lib/locale.js";
import { useEffect, useRef, Fragment } from "react";
import { useFormState, Dialog } from "../../../shared/core/forms";
import { Copy, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { matchInventory, metricStatus, sameLayout, snapshot } from "../../statusbar/footerLayout";
import { metricPresets } from "../../widgets/metricPresets";
import { FooterLayout } from "./FooterLayout";
import { Directory, Reload, countLabel } from "./Directory";
import { Measurement, services } from "../../statusbar/MetricDisplay";
import "./footer-layout.css";
import { api } from "../../../shared/lib/api.js";
const statusNames={paused:"중지됨",pending:"수신 대기",stale:"갱신 지연",error:"수신 오류",ready:"수신 정상",down:"장애"};
import ThemeSelect from "../../../shared/ui/ThemeSelect";
export default function FooterSettings() {
  const dialog = useRef(null);
  const ui = useFormState(() => ({
    state: null,
    saved:null,
    history:{past:[],future:[]},
    conflict:false,
    checking:"",
    editorError:"",
    copy:false,
    busy: false,
    error: "",
    notice: "",
    target: null,
    draft: {},
  }));
  const providers = [
    {
      value: "prometheus",
      label: "Prometheus · PromQL",
    },
    {
      value: "grafana",
      label: "Grafana · Prometheus 데이터 소스",
    },
    {
      value: "kuma",
      label: "Uptime Kuma · 상태 페이지",
    },
  ];
  function receive(result,replace=false) {
    const saved=snapshot(result);
    const keep=!replace && ui.state && !sameLayout(ui.state,ui.saved);
    if (keep) {
      const merge=draft=>matchInventory(draft,saved);
      ui.conflict=ui.conflict || !sameLayout(merge(ui.saved),saved);
      ui.state={...result,...merge(ui.state)};
      ui.history={past:ui.history.past.map(merge),future:ui.history.future.map(merge)};
    } else {
      ui.state=result;
      ui.conflict=false;
      ui.history={past:[],future:[]};
    }
    ui.saved=saved;
  }
  async function load(replace=false) {
    if (ui.busy) return;
    ui.busy=true;
    ui.error="";
    ui.notice="";
    try { receive(await api("admin/footer"),replace); }
    catch (e) { ui.error=e.message; }
    finally {ui.busy=false;}
  }
  async function saveLayout() {
    if (ui.busy || ui.conflict) return;
    ui.busy=true;
    ui.error="";
    ui.notice="";
    try {
      const latest=await api("admin/footer");
      if (!sameLayout(latest,ui.saved)) {
        receive(latest);
        if (!ui.conflict) ui.notice=tr("위젯 목록이 변경됐습니다. 새 배치를 확인하고 다시 저장하세요.");
        return;
      }
      const next=snapshot(ui.state);
      await api("admin/footer", {method:"PUT",body:JSON.stringify(next)});
      ui.saved=next;
      ui.notice=tr("하단바 구성을 저장했어요. 메인 화면을 새로 열면 적용됩니다.");
    } catch (e) { ui.error=e.message; }
    finally { ui.busy=false; }
  }
  function edit(item=null,copy=false) {
    ui.target=copy ? null : item;
    ui.copy=copy;
    ui.error="";
    ui.editorError="";
    ui.notice="";
    Object.assign(ui.draft, {
      name: copy ? item.name.slice(0,52)+" "+tr("사본") : item?.name || "",
      provider: item?.provider || "prometheus",
      base_url: item?.base_url || "https://",
      token: "",
      clear_token: false,
      query: item?.query || "",
      datasource_uid: item?.datasource_uid || "",
      slug: item?.slug || "default",
      monitor_id: item?.monitor_id || "",
      metric: item?.metric || "status",
      display: item?.display || "sparkline",
      unit: item?.unit || "",
      interval: item?.interval || 60,
      window: item?.window || 3600,
      allow_private: item?.allow_private || false,
      enabled: copy ? false : item?.enabled ?? true,
      audience: copy ? "admin" : item?.audience || "admin",
    });
    dialog.current.showModal();
    const body=dialog.current.querySelector(".roster-body");
    body.scrollTop=0;
    body.querySelector("input").focus({preventScroll:true});
  }
  function providerChanged() {
    if (ui.draft.provider !== "kuma" && ui.draft.display === "status") ui.draft.display = "sparkline";
    if (ui.draft.provider === "kuma") {
      ui.draft.display = "status";
      ui.draft.metric = "status";
      ui.draft.unit = "";
    }
  }
  async function saveMetric() {
    if (ui.busy) return;
    ui.busy=true;
    ui.editorError="";
    try {
      await api("admin/footer/metrics" + (ui.target ? "/" + ui.target.id : ""), {
        method: ui.target ? "PUT" : "POST",
        body: JSON.stringify({
          ...ui.draft,
          token: ui.draft.token || null,
          interval: Number(ui.draft.interval),
          window: Number(ui.draft.window),
        }),
      });
      dialog.current.close();
      ui.notice=tr("모니터링 위젯을 저장했어요. ‘지금 확인’으로 연결을 확인하세요.");
      receive(await api("admin/footer"));
    } catch (e) {
      if (dialog.current.open) ui.editorError=e.message;
      else ui.error=e.message;
    } finally { ui.busy=false; }
  }
  async function check(item) {
    if(ui.busy)return;
    ui.busy=true;
    ui.checking=item.id;
    ui.error="";
    ui.notice="";
    try {
      const result=await api("admin/footer/metrics/"+item.id+"/check",{method:"POST"});
      ui.state.metrics=ui.state.metrics.map(m=>m.id===item.id ? result : m);
      ui.notice=item.name+" · "+tr(statusNames[metricStatus(result,Date.now()/1000)]);
    } catch (e) { ui.error=e.message; }
    finally {ui.busy=false;ui.checking="";}
  }
  async function remove(item) {
    if(ui.busy || !await ask(countLabel("‘"+item.name+"’ 위젯을 삭제할까요?","Delete “"+item.name+"”?")))return;
    ui.busy=true;
    ui.error="";
    ui.notice="";
    try {
      await api("admin/footer/metrics/"+item.id,{method:"DELETE"});
      receive(await api("admin/footer"));
    } catch (e) {ui.error=e.message;}
    finally {ui.busy=false;}
  }
  useEffect(()=>{void load();},[]);
  const now=Date.now()/1000;
  const status=item=>metricStatus(item,now);
  const full=ui.state?.metrics.length>=24;
  function action(item,text,Icon,run,disabled=false) {
    const name=item.name+" "+tr(text);
    return <button className={"icon-button"+(run===remove?" danger":"")} key={text} title={tr(text)}
      aria-label={name} aria-busy={run===check && ui.checking===item.id} disabled={ui.busy || disabled}
      onClick={()=>run(item)}><Icon size={15}/></button>;
  }
  async function preset([title,value,unit]) {
    if (ui.draft.query && ui.draft.query!==value && !await ask(tr("작성한 PromQL과 단위를 예시로 바꿀까요?"))) return;
    const old=metricPresets.find(row=>row[1]===ui.draft.query);
    if (!ui.draft.name || old && ui.draft.name===tr(old[0])) ui.draft.name=tr(title);
    ui.draft.query=value;
    ui.draft.unit=unit;
  }
  return (
    <section className="settings-section footer-settings">
    {ui.error && <p className="form-error" role="alert">{ui.error} <Reload busy={ui.busy} onClick={()=>load()}/></p>}
    {ui.notice && <p className="form-notice" role="status">{ui.notice}</p>}
    {ui.state && <>
      <FooterLayout ui={ui} save={saveLayout} refresh={()=>load(true)}/>
      <div data-settings-anchor="footer-widgets" className="settings-card roster-card metric-directory">
        <div className="card-heading">
          <h2>{tr("외부 모니터링 위젯")} <small>{ui.state.metrics.length} / 24</small></h2>
          <div className="inline-actions">
            <Reload busy={ui.busy} onClick={()=>load()}/>
            <button className="primary-button" disabled={ui.busy || full} onClick={()=>edit()}>
              <Plus size={15}/>{tr("모니터링 위젯 추가")}
            </button>
          </div>
        </div>
        <details>
          <summary>{tr("연결 방법과 공개 범위")}</summary>
          <p className="settings-description">{tr("CPU·메모리 등은 Prometheus에서 하나의 시계열을 반환하는 PromQL로 조회하세요. Grafana는 Prometheus 데이터 소스 UID와 조회 권한이 있는 서비스 계정 토큰을 사용합니다. Uptime Kuma는 게시된 상태 페이지의 모니터를 조회합니다. API 토큰은 서버에 암호화하여 보관합니다.")}</p>
          <p className="settings-description">{tr("‘모든 사용자’로 설정한 위젯의 측정값은 로그인한 모든 사용자에게 표시됩니다. API 주소·쿼리·토큰은 일반 사용자에게 전달하지 않습니다.")}</p>
        </details>
        {ui.state.metrics.length ? <Directory rows={ui.state.metrics} label="모니터링 위젯 검색"
          placeholder="이름, 서비스 또는 단위 검색" filterLabel="모니터링 위젯 상태" disabled={ui.busy}
          context={m=>[m.name,m.provider,services[m.provider],m.unit].join(" ")}
          filters={[
            ["all","전체"],["attention","점검 필요",m=>["stale","down","error"].includes(status(m))],
            ["ready","수신 정상",m=>status(m)==="ready"],["pending","수신 대기",m=>status(m)==="pending"],
            ["paused","중지됨",m=>!m.enabled],["shared","모든 사용자",m=>m.audience==="all"],
          ]}>
          {item=><article key={item.id} className="roster-row metric-row">
            <div className="roster-copy">
              <strong>{item.name}</strong>
              <div className="roster-facts"><span>{services[item.provider]}</span>
                {tr(item.audience==="all"?"모든 사용자":"관리자만")}
                <b data-status={status(item)}>{tr(statusNames[status(item)])}</b>
                {item.checked_at && <time>{new Date(item.checked_at*1000).toLocaleString(region())}</time>}
              </div>
              {item.result?.detail && <p className="settings-description">{item.result.detail}</p>}
            </div>
            {item.result?.available && item.enabled && <Measurement item={item}/>}
            <div className="roster-buttons">
              {action(item,"위젯 지금 확인",RefreshCw,check)}
              {action(item,"위젯 수정",Pencil,edit)}
              {action(item,"위젯 복제",Copy,m=>edit(m,true),full)}
              {action(item,"위젯 삭제",Trash2,remove)}
            </div>
          </article>}
        </Directory> : <p className="settings-empty">{tr("등록한 모니터링 위젯이 없습니다.")}</p>}
      </div>
    </>}
      <Dialog
        ref={dialog}
        blocked={!!ui.busy}
        className="editor-dialog roster-dialog metric-editor"
        aria-label={tr(ui.copy ? "위젯 복제" : "모니터링 위젯 설정")}
        onClose={() => {
          ui.draft.token = "";
        }}
      >
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            saveMetric(event);
          }}
        >
          <div className="card-heading">
            <h2>{tr(ui.copy ? "위젯 복제" : "모니터링 위젯 설정")}</h2>
            <button
              type="button"
              aria-label={tr("닫기")}
              disabled={ui.busy}
              className="icon-button"
              onClick={() => {
                dialog.current.close();
              }}
            >
              <X size={16}/>
            </button>
          </div>
          <div className="roster-body">
          {ui.copy && <p className="settings-description">{tr("토큰은 복사하지 않습니다. 사본은 관리자 전용이며 주기적 조회가 꺼진 상태로 시작합니다.")}</p>}
          <div className="metric-pair">
          <label>
            {tr("위젯 이름")}
            <input
              value={ui.draft.name ?? ""}
              required
              maxLength={60}
              placeholder="CPU"
              onChange={(event) => {
                ui.draft.name = event.currentTarget.value;
              }}
            />
          </label>
          <label>
            {tr("모니터링 서비스")}
            <ThemeSelect
              value={ui.draft.provider}
              onValueChange={(next) => {
                ui.draft.provider = next;
              }}
              label={tr("모니터링 서비스")}
              options={providers}
              onChange={providerChanged}
            />
          </label>
          </div>
          <label>
            {tr("서비스 기본 주소")}
            <input
              value={ui.draft.base_url ?? ""}
              type="url"
              required
              maxLength={2048}
              placeholder="https://prometheus.example.com"
              onChange={(event) => {
                ui.draft.base_url = event.currentTarget.value;
              }}
            />
            <small>{tr("서브 경로도 사용할 수 있습니다. 주소를 변경하면 기존 토큰을 제거합니다.")}</small>
          </label>
          <label>
            {tr("API Bearer 토큰 (선택)")}
            <input
              value={ui.draft.token ?? ""}
              type="password"
              maxLength={4096}
              autoComplete="new-password"
              placeholder={tr(ui.target?.has_token && ui.target.base_url===ui.draft.base_url ? "저장됨 · 비우면 유지" : "조회 권한이 있는 토큰")}
              onChange={(event) => {
                ui.draft.token = event.currentTarget.value;
                if (ui.draft.token) ui.draft.clear_token=false;
              }}
            />
          </label>
          {ui.target?.has_token ? (
            <label className="checkbox-label">
              <input
                checked={!!ui.draft.clear_token}
                disabled={!!ui.draft.token}
                type="checkbox"
                onChange={(event) => {
                  ui.draft.clear_token = event.currentTarget.checked;
                }}
              />
              {tr("저장한 토큰 제거")}
            </label>
          ) : null}
          {ui.draft.provider !== "kuma" ? (
            <Fragment>
              {ui.draft.provider === "grafana" ? (
                <label>
                  {tr("Prometheus 데이터 소스 UID")}
                  <input
                    value={ui.draft.datasource_uid ?? ""}
                    required
                    maxLength={128}
                    onChange={(event) => {
                      ui.draft.datasource_uid = event.currentTarget.value;
                    }}
                  />
                </label>
              ) : null}
              <div className="metric-presets" role="group" aria-label={tr("PromQL 예시")}>
                {metricPresets.map(entry=><button type="button" key={entry[0]} aria-pressed={entry[1]===ui.draft.query}
                  disabled={ui.busy} onClick={()=>preset(entry)}>{tr(entry[0])}</button>)}
              </div>
              <label>
                PromQL
                <textarea rows={3} spellCheck={false}
                  value={ui.draft.query ?? ""}
                  required
                  maxLength={2048}
                  placeholder={'100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))'}
                  onChange={(event) => {
                    ui.draft.query = event.currentTarget.value;
                  }}
                />
                <small>
                  {tr("결과가 하나의 시계열이어야 합니다. 예: 100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)")}
                </small>
              </label>
              <label>
                {tr("그래프 조회 범위")}
                <ThemeSelect
                  value={ui.draft.window}
                  onValueChange={(next) => {
                    ui.draft.window = next;
                  }}
                  label={tr("그래프 조회 범위")}
                  options={[
                    {
                      value: 900,
                      label: "최근 15분",
                    },
                    {
                      value: 3600,
                      label: "최근 1시간",
                    },
                    {
                      value: 21600,
                      label: "최근 6시간",
                    },
                    {
                      value: 86400,
                      label: "최근 24시간",
                    },
                  ]}
                />
              </label>
            </Fragment>
          ) : (
            <Fragment>
              <label>
                {tr("상태 페이지 Slug")}
                <input
                  value={ui.draft.slug ?? ""}
                  required
                  maxLength={128}
                  placeholder="default"
                  onChange={(event) => {
                    ui.draft.slug = event.currentTarget.value;
                  }}
                />
                <small>{tr("예: /status/home이면 home. 게시된 상태 페이지가 필요합니다.")}</small>
              </label>
              <label>
                {tr("모니터 ID")}
                <input
                  value={ui.draft.monitor_id ?? ""}
                  required
                  inputMode="numeric"
                  pattern="[0-9]+"
                  maxLength={20}
                  onChange={(event) => {
                    ui.draft.monitor_id = event.currentTarget.value;
                  }}
                />
              </label>
              <label>
                {tr("측정 정보")}
                <ThemeSelect
                  value={ui.draft.metric}
                  onValueChange={(next) => {
                    ui.draft.metric = next;
                  }}
                  label={tr("측정 정보")}
                  options={[
                    {
                      value: "status",
                      label: "서비스 상태",
                    },
                    {
                      value: "latency",
                      label: "응답 시간 (ms)",
                    },
                    {
                      value: "uptime",
                      label: "24시간 가동률 (%)",
                    },
                  ]}
                  onChange={() => {
                    ui.draft.display =
                      ui.draft.metric === "status" ? "status" : ui.draft.metric === "latency" ? "sparkline" : "value";
                    ui.draft.unit = ui.draft.metric === "latency" ? "ms" : ui.draft.metric === "uptime" ? "%" : "";
                  }}
                />
              </label>
            </Fragment>
          )}
          <div className="metric-pair">
          <label>
            {tr("표시 방식")}
            <ThemeSelect
              value={ui.draft.display}
              onValueChange={(next) => {
                ui.draft.display = next;
              }}
              label={tr("표시 방식")}
              options={[
                {
                  value: "value",
                  label: "숫자",
                },
                {
                  value: "sparkline",
                  label: "작은 그래프 + 숫자",
                },
                ...(ui.draft.provider === "kuma" && ui.draft.metric === "status"
                  ? [
                      {
                        value: "status",
                        label: "상태 도트 + 상태 이름",
                      },
                    ]
                  : []),
              ]}
            />
          </label>
          <label>
            {tr("표시 단위 (선택)")}
            <input
              value={ui.draft.unit ?? ""}
              maxLength={12}
              placeholder="%, ms, GB"
              onChange={(event) => {
                ui.draft.unit = event.currentTarget.value;
              }}
            />
            <small>{tr("단위는 표시용입니다. PromQL 결과의 단위를 맞춰 주세요.")}</small>
          </label>
          <label>
            {tr("조회 간격 (초)")}
            <input
              value={ui.draft.interval ?? ""}
              type="number"
              min="60"
              max="86400"
              required
              onChange={(event) => {
                ui.draft.interval = event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
              }}
            />
          </label>
          <label>
            {tr("위젯 공개 대상")}
            <ThemeSelect
              value={ui.draft.audience}
              onValueChange={(next) => {
                ui.draft.audience = next;
              }}
              label={tr("위젯 공개 대상")}
              options={[
                {
                  value: "admin",
                  label: "관리자만",
                },
                {
                  value: "all",
                  label: "모든 사용자",
                },
              ]}
            />
          </label>
          </div>
          <label className="checkbox-label">
            <input
              checked={!!ui.draft.allow_private}
              type="checkbox"
              onChange={(event) => {
                ui.draft.allow_private = event.currentTarget.checked;
              }}
            />
            {tr("내부 네트워크 주소 조회 허용")}
          </label>
          <label className="checkbox-label">
            <input
              checked={!!ui.draft.enabled}
              type="checkbox"
              onChange={(event) => {
                ui.draft.enabled = event.currentTarget.checked;
              }}
            />
            {tr("주기적 조회 사용")}
          </label>
          </div>
          <div className="roster-foot">
            {ui.editorError && <p role="alert" className="form-error">{ui.editorError}</p>}
            <div className="metric-demo">
              <small>{tr("표시 예시")}</small>
              <span>{ui.draft.name || tr("위젯 이름")}</span>
              <Measurement item={ui.draft} example/>
            </div>
            <button type="button" disabled={ui.busy} className="secondary-button" onClick={()=>dialog.current.close()}>{tr("취소")}</button>
            <button disabled={ui.busy} className="primary-button">{tr("모니터링 위젯 저장")}</button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
