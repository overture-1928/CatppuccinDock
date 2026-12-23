import { Eye, PencilLine, Redo2, Undo2 } from "lucide-react";
import { historyStep, moveItem, reorderVisible, sameLayout, snapshot } from "./footerLayout";
import ThemeSelect from "../../shared/ui/ThemeSelect";
import {safeRead} from "../dock/companion/changes";
import {createPortal} from "react-dom"
import {stored,remember} from "../../shared/core/storage"
import {useCenter} from "../dock/center/useHub"
import {FooterEditor,extras} from "./FooterEditor"
import {TaskSwitch} from "../apps/collections/Personal"
import {tr} from "../../shared/lib/locale.js"
import { useState, useEffect, useRef, Fragment } from "react";
import {useReach} from "../dock/navigation/Touch"
import {ResponseBadge} from "../operations/monitoring/Ops"
import {TaskIndicator} from "../integrations/builder/Tasks"
import {TrayBar} from "../dock/navigation/Tray"
import {Rewind} from "../bookmarks/tools/History"
import {CenterButton,HubFooter} from "../dock/center/Shortcuts";
import { useFormState, classes, SortableList } from "../../shared/core/forms";
import { Activity, BookMarked, Check, GripVertical, ListChecks, Pencil, Plus, RotateCcw, Sun, X } from "lucide-react";
import DockIcon from "../../shared/ui/DockIcon";
import { useTheme, toggleTheme } from "../../shared/core/theme";
import { appUrl } from "../../shared/lib/navigation.js";
import { api } from "../../shared/lib/api.js";
import LogoutButton from "../../shared/ui/LogoutButton";
import { forgetTimer, TimerWidget } from "./TimerWidget";
import BookmarkTabs from "./BookmarkTabs";
import CalendarClock from "./CalendarClock";
import WeatherWidget from "./WeatherWidget";
import MetricWidget from "./MetricWidget";
import { MetricGroup, metricModes, useMetricMode } from "./MetricGroup";
import favicon from "../../assets/favicon.png";
export default function FooterBar(props) {
  const [preview,setPreview]=useState(false);
  useEffect(()=>{if(!props.editing)setPreview(false)},[props.editing]);
  const editing=props.editing&&!preview;
  const formatKey="dock:footer-format:"+props.owner;
  const [individual,custom]=useState(()=>safeRead(formatKey+":items",{}));
  const [item,selectItem]=useState("");
  const [format,chooseFormat]=useState(()=>stored(formatKey)||"기본");
  const [hint,setHint]=useState(null);
  function peek(event,key){
    if(editing||key==="tabs"||key==="edit"||key.startsWith("metric:"))return;
    // A widget dialog already describes its trigger. Restoring focus after a
    // touch or Escape should not leave a second tooltip across the footer.
    if (event.currentTarget.querySelector(".widget-anchor") ||
        (event.type==="mouseenter" && !matchMedia("(any-hover: hover)").matches) ||
        (event.type==="focus" && !event.target.matches(":focus-visible"))) return;
    const el=event.currentTarget,rect=el.getBoundingClientRect();
    const info=key==="clock"?props.now.toLocaleDateString("ko-KR",{weekday:"long",month:"long",day:"numeric",timeZone:props.portal.clock.timezone||"Asia/Seoul"}):
      summaries[key]?summaries[key].count+"개":el.querySelector("button,a")?.getAttribute("aria-label")||el.textContent;
    const text=[label(key),info].filter((t,i,a)=>t&&a.indexOf(t)===i).join(" · ");
    if(!text)return;
    setHint({text,root:el.closest(".startpage")||document.body,
      style:{left:Math.max(8,Math.min(innerWidth-204,rect.left+rect.width/2-98)),bottom:Math.max(8,innerHeight-rect.top+7)}});
  }
  useEffect(()=>{setHint(null)},[props.editing]);
  useEffect(()=>{
    if (!hint) return;
    const clear=()=>setHint(null);
    window.addEventListener("resize",clear);
    window.addEventListener("scroll",clear,true);
    return ()=>{
      window.removeEventListener("resize",clear);
      window.removeEventListener("scroll",clear,true);
    };
  },[hint]);
  const h=useCenter()
  const reach=useReach(props.editing)
  const ui = useFormState(() => ({
    config: {
      order: ["fastlink", "tabs", "clock", "theme", "settings", "logout", "edit"],
      hidden: [],
      personal_hidden: [],
      customizable: [],
      metrics: [],
    },
    customize:"",
    changes:{past:[],future:[]},
    saved:false,
    loaded:false,
    error: "",
    busy: false,
  }));
  const generation = useRef(0);
  const summaries = {
    tasks: {label:"할 일", count:props.today.remaining, Icon:ListChecks},
    later: {label:"나중에 보기", count:props.today.later.length, Icon:BookMarked},
    issues: {label:"점검", count:props.today.issues.length, Icon:Activity},
  };
  // Until explicitly arranged, only surface counters that have something to show.
  const layout = [...ui.config.order];
  const automatic = Object.keys(summaries).filter(key => props.today.enabled &&
    ui.config.customizable.includes(key) && !layout.includes(key) && (props.today.active || summaries[key].count));
  layout.splice(layout.indexOf("tabs")+1, 0, ...automatic);
  if(h?.wave?.data){
    for(const key of Object.keys(extras)){
      if(!layout.includes(key)&&ui.config.customizable.includes(key)){
        if(key==="recent") layout.splice(layout.indexOf("tabs")+1,0,key)
        else layout.push(key)
      }
    }
  }
  const visible = [...new Set(layout)].filter(key => !ui.config.hidden.includes(key)&&(key!=="recent"||h?.wave?.data?.switcher));
  const available = ui.config.customizable.filter(key => !visible.includes(key) && (!extras[key] || h?.wave?.data));
  const metricsByKey=new Map(ui.config.metrics.map(m=>["metric:"+m.id,m]));
  const metricKeys=visible.filter(key=>metricsByKey.has(key));
  const modes=useMetricMode(props.owner,metricKeys.length);
  const group=modes.grouped && !editing && !h?.desk?.rewind;
  const theme = useTheme();
  useEffect(()=>{
    if (!props.editing) {
      ui.customize="";
      ui.saved=false;
      ui.changes={past:[],future:[]};
    }
  },[props.editing]);
  async function load(afterWrite=false) {
    const current = ++generation.current;
    try {
      const result = await api("footer");
      if (current !== generation.current) return;
      if (!afterWrite && ui.loaded && !sameLayout(snapshot(ui.config), snapshot(result))) {
        ui.changes={past:[],future:[]};
        ui.saved=false;
      }
      ui.config = result;
      ui.loaded = true;
      ui.error = "";
      return result;
    } catch (cause) {
      if (current === generation.current) ui.error = cause.message;
    }
  }
  async function save(preferences, direction) {
    if (ui.busy || !ui.loaded) return;
    ui.busy = true;
    ui.error = "";
    ui.saved = false;
    generation.current++;
    const before = snapshot(ui.config);
    if (preferences) ui.config.order = preferences.order;
    try {
      await api("footer/order", preferences
        ? { method: "PUT", body: JSON.stringify(preferences) }
        : { method: "DELETE" });
      if (visible.includes("timer") && (!preferences || !preferences.order.includes("timer") || preferences.hidden.includes("timer"))) {
        forgetTimer(props.owner);
      }
      const result = await load(true);
      if (result) {
        ui.changes = historyStep(ui.changes,before,snapshot(result),direction);
        ui.saved = true;
      } else {
        ui.loaded=false;
        ui.changes={past:[],future:[]};
      }
    } catch (cause) {
      ui.config.order = before.order;
      ui.error = cause.message;
      if (cause.status===409) ui.loaded=false;
    } finally {
      ui.busy = false;
    }
  }
  async function recent(show, direction) {
    if (ui.busy || h.pending || !h.wave.data) return;
    if (ui.config.personal_hidden.includes("recent") && show) {
      await setVisible("recent",true);
      if (ui.error || h.wave.data.switcher) return;
    }
    const old=h.wave.data.switcher;
    if (old===show) return;
    ui.saved=false;
    ui.busy=true;
    try {
      if (await h.wave.save({switcher:show})) {
        const entry={switcher:old};
        const {past,future}=ui.changes;
        ui.changes={
          past:direction==="undo" ? past.slice(0,-1) : [...past.slice(-19),entry],
          future:direction==="undo" ? [...future,entry] : direction==="redo" ? future.slice(0,-1) : [],
        };
        ui.saved=true;
      }
    } finally { ui.busy=false; }
  }
  function travel(direction) {
    const target=(direction==="undo"?ui.changes.past:ui.changes.future).at(-1);
    if (!target) return;
    if ("switcher" in target) return recent(target.switcher,direction);
    return save(target,direction);
  }
  function setVisible(key, show) {
    const order = [...layout];
    if (show && !order.includes(key)) {
      const position = order.indexOf("theme");
      order.splice(position < 0 ? order.length : position, 0, key);
    }
    const hidden = ui.config.personal_hidden.filter(item => item !== key);
    if (!show) hidden.push(key);
    return save({ order, hidden });
  }
  function reorder(kind, parentId, ids) {
    const order = reorderVisible(layout,visible,ids);
    if (order) return save({ order, hidden: ui.config.personal_hidden });
  }
  function move(key, offset) {
    const ids = moveItem(visible,key,offset);
    if (ids === visible) return;
    reorder("footer", null, ids);
  }
  const label = (key) =>
    ({
      fastlink: "빠른 링크",
      tabs: "탭 선택",
      weather: "날씨",
      clock: "시계",
      timer: "타이머",
      theme: "테마",
      settings: "설정",
      logout: "로그아웃",
      edit: "화면 순서 편집",
    })[key] || extras[key] ||
    summaries[key]?.label ||
    ui.config.metrics.find((item) => "metric:" + item.id === key)?.name ||
    "모니터링";
  useEffect(() => {
    load();
    const interval = setInterval(() => { if (!ui.busy) load(); }, 30_000);
    return () => {
      generation.current++;
      clearInterval(interval);
    };
  }, []);
  const locked=ui.busy || !ui.loaded;
  const styles=["아이콘","기본","상세"];
  const styleKeys=visible.filter(key=>["weather","clock","theme","settings","logout","fastlink","tasks","later","issues","recent"].includes(key)||key.startsWith("metric:"));
  const activeItem=styleKeys.includes(item) ? item : "";
  return (
    <>{reach.menu}{hint&&createPortal(<div className="ds-hint" role="tooltip" style={hint.style}>{hint.text}</div>,hint.root)}
    <footer {...reach.handlers} data-format={editing?"기본":format}
      data-spacing={h?.wave?.data?.footer_spacing}
      role="group" aria-label={tr("하단바")}
      className={classes("startpage-statusbar", {
        "footer-editing": editing,
      })}
    >
      {ui.error ? (
        <p role="alert" className="footer-error">
          {ui.error} <button type="button" className="statusbar-widget" disabled={ui.busy} onClick={()=>load()}>{tr("다시 불러오기")}</button>
        </p>
      ) : null}
      <SortableList
        order={{
          kind: "footer",
          disabled: !editing || locked,
        }}
        onReorder={reorder}
        className="footer-items"
      >
        {props.hiddenMenu && <CenterButton/>}
        {visible.filter(key=>!group || !metricsByKey.has(key) || metricKeys[0]===key).map((key) => (
          <div
            key={key}
            data-sort-id={key} data-format={editing?"기본":individual[key]||format}
            onMouseEnter={e=>peek(e,key)} onMouseLeave={()=>setHint(null)}
            onFocus={e=>peek(e,key)} onBlur={()=>setHint(null)} onClickCapture={()=>setHint(null)}
            className={classes("footer-item", {
              "footer-tabs-item": key === "tabs",
            })}
          >
            {editing ? (
              <button
                aria-label={`${label(key)} 순서 변경 · 좌우 방향키`}
                className="reorder-handle footer-grip"
                onKeyDown={(event) => {
                  const direction={ArrowLeft:-1,ArrowRight:1,Home:"Home",End:"End"}[event.key];
                  if (!direction || locked) return;
                  event.preventDefault();
                  event.stopPropagation();
                  move(key, direction);
                }}
              >
                <GripVertical size={12} />
              </button>
            ) : null}
            {group && metricKeys[0]===key ? <MetricGroup metrics={metricKeys.map(k=>metricsByKey.get(k))}/> :
            key==="recent"?<TaskSwitch editing={editing} configure={()=>{ui.customize=ui.customize==="recent"?"":"recent"}}/>:
            extras[key]?editing?<button type="button" className="statusbar-widget" onClick={()=>{ui.customize="bar"}}>{extras[key]}</button>:key==="rewind"?<Rewind metrics={ui.config.metrics}/>:key==="indicators"?<TaskIndicator/>:key==="tray"?<TrayBar/>:<ResponseBadge/>:
            key === "fastlink" ? (
              <a
                href={props.portal.fastlink}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="빠른 링크"
                className="statusbar-fastlink"
                onClick={(event) => {
                  editing && event.preventDefault();
                }}
              >
                <img src={favicon} alt="" />
              </a>
            ) : key === "tabs" ? (
              <><BookmarkTabs tabs={props.portal.tabs} active={props.activeTab}
                editing={editing} select={props.onSelectTab} /></>
            ) : summaries[key] ? (
              <SummaryButton item={summaries[key]} warn={key === "issues"} onClick={() => props.today.open(key)}/>
            ) : key === "weather" ? (
              <WeatherWidget inert={editing} config={props.portal.temperature} />
            ) : key === "timer" ? (
              <TimerWidget owner={props.owner} />
            ) : key === "clock" ? (
              <CalendarClock onChoose={props.today.enabled ? day => {
                props.today.selectDate(day);
                props.today.open();
              } : undefined} inert={editing} clock={props.portal.clock} now={props.now} />
            ) : key === "theme" ? (
              <button
                aria-label={tr(theme === "mocha" ? "라이트 테마로 변경" : "다크 테마로 변경")}
                title={tr(theme === "mocha" ? "라이트 테마로 변경" : "다크 테마로 변경")}
                className="statusbar-widget theme-button"
                onClick={toggleTheme}
              >
                {theme === "mocha" ? <Sun size={16} /> : <DockIcon name="moon" size={16} />}
              </button>
            ) : key === "settings" ? (
              <a href={appUrl("admin/")} aria-label={tr("설정")} className="statusbar-widget admin-link">
                <DockIcon name="settings" size={16} />
              </a>
            ) : key === "logout" ? (
              <LogoutButton compact />
            ) : key === "edit" ? (
              <Fragment>
                {editing ? (
                  <button
                    aria-label="하단바 기본 구성 복원"
                    disabled={locked}
                    className="statusbar-widget"
                    title="하단바 기본 구성 복원"
                    onClick={() => save(null)}
                  >
                    <RotateCcw size={14} />
                  </button>
                ) : null}
                <button
                  aria-pressed={editing}
                  aria-label={editing ? tr("화면 편집 완료") : tr("화면 순서 편집")}
                  className={classes("statusbar-widget footer-edit-button", {
                    active: editing,
                  })}
                  onClick={() => {
                    if(preview)setPreview(false);else props.onEditingChange(!editing);
                  }}
                >
                  {editing ? <Check size={15} /> : <Pencil size={15} />}
                </button>
              </Fragment>
            ) : key.startsWith("metric:") && ui.config.metrics.find((item) => "metric:" + item.id === key) ? (
              <MetricWidget
                inert={editing}
                metric={ui.config.metrics.find((item) => "metric:" + item.id === key)}
              />
            ) : null}
            {editing && ui.config.customizable.includes(key) && (
              <button className="footer-remove" disabled={locked || (key==="recent" && h.pending)}
                aria-label={label(key) + " 하단바에서 삭제"} title={label(key) + " 하단바에서 삭제"}
                onClick={() => key==="recent"?recent(false):setVisible(key, false)}><X size={14}/></button>
            )}
          {!editing&&(individual[key]||format)==="상세"&&["settings","theme","logout","fastlink","clock"].includes(key)&&<small className="ds-caption">{key==="clock"?props.now.toLocaleDateString("ko-KR",{timeZone:props.portal.clock.timezone||"Asia/Seoul",month:"short",day:"numeric"}):label(key)}</small>}
          </div>
        ))}
      </SortableList>
      {group && metricKeys.map(key=><MetricWidget key={key} metric={metricsByKey.get(key)} recordOnly/>)}
      {!editing && <HubFooter/>}
      {props.editing && (
        <div className="footer-options">
          <div className="footer-preferences">
            <button className="statusbar-widget footer-peek" aria-pressed={preview} onClick={()=>setPreview(!preview)}>
              {preview ? <PencilLine size={14}/> : <Eye size={14}/>}{tr(preview?"편집으로 돌아가기":"하단바 미리보기")}
            </button>
            {!preview && <>
              {h?.wave?.data&&<FooterEditor h={h} active={ui.customize} set={key=>{ui.customize=key}}
                visible={visible.includes("recent")} toggleRecent={recent} busy={locked}/>}
              <label className="ds-format">{tr("이 기기 표시")}
                <select aria-label={tr("하단바 표시 방식")} value={format} onChange={e=>{chooseFormat(e.target.value);remember(formatKey,e.target.value)}}>
                  {styles.map(v=><option key={v} value={v}>{tr(v)}</option>)}
                </select>
              </label>
              {metricsByKey.size>1 && <label className="ds-format">{tr("지표")}
                <select aria-label={tr("하단바 지표 표시")} value={modes.mode} onChange={e=>modes.change(e.target.value)}>
                  {metricModes.map(v=><option key={v} value={v}>{tr(v)}</option>)}
                </select>
              </label>}
              <div className="footer-overrides">
                <ThemeSelect label={tr("표시할 하단바 항목")} value={activeItem} onValueChange={selectItem}
                  options={[{value:"",label:tr("항목별 표시")},...styleKeys.map(k=>({value:k,label:label(k)}))]}/>
                {activeItem && <ThemeSelect label={tr("개별 표시 방식")} value={individual[activeItem]||""}
                  onValueChange={v=>{
                    const next={...individual,[activeItem]:v};
                    custom(next);
                    remember(formatKey+":items",JSON.stringify(next));
                  }}
                  options={[{value:"",label:tr("공통 설정")},...styles.map(v=>({value:v,label:tr(v)}))]}/>}
              </div>
              <div className="footer-history">
                <span role="status">{ui.busy ? tr("저장 중…") : ui.saved && tr("저장됨")}</span>
                {["undo","redo"].map((dir,i)=>{
                  const name=tr(i?"하단바 다시 실행":"하단바 실행 취소");
                  return <button key={dir} type="button" className="statusbar-widget" title={name} aria-label={name}
                    disabled={locked || h?.pending || !(i ? ui.changes.future : ui.changes.past).length}
                    onClick={()=>travel(dir)}>{i ? <Redo2 size={15}/> : <Undo2 size={15}/>}</button>;
                })}
              </div>
            </>}
          </div>
          {!preview && <>
          {props.children}
          {available.length > 0 && <div role="group" aria-label="하단바에 추가" className="footer-add">
            <span>{tr("하단바에 추가")}</span>
            {available.map(key => <button key={key} disabled={locked || (key==="recent" && h.pending)} className="statusbar-widget"
              aria-label={label(key) + " 하단바에 추가"} onClick={() => key==="recent"?recent(true):setVisible(key, true)}>
              <Plus size={13}/>{label(key)}
            </button>)}
          </div>}
          </>}
        </div>
      )}
    </footer></>
  );
}

function SummaryButton({item, warn, onClick}) {
  const {Icon, label, count} = item;
  return <button className="statusbar-widget today-counter" data-warn={warn && count > 0}
    onClick={onClick} aria-label={label+" "+count} title={label}>
    <Icon size={15}/><span><span className="counter-label">{label} </span>{count}</span>
  </button>;
}
