import {tr} from "../../../shared/lib/locale.js";
import {Children, lazy, Suspense, useMemo, useEffect, useState, useRef, useLayoutEffect} from "react";
import {linkedItem} from "../../bookmarks/tools/History";
import {Layers, FolderPlus, Star} from "lucide-react";
import {useCenter} from "../center/useHub";
import {useBook} from "../../apps/collections/book";
import {Companion, useCompanion} from "./context";
import {Bookmarks,usePatterns} from "../../bookmarks/tools/Bookmarks";
import {Sheet} from "./Sheet";
import "./companion.css";
import "../../widgets/layout/canvas.css";
import "./flow.css";
import {drift} from "../../operations/monitoring/monitor";
import {toolLinks} from "../../bookmarks/tools/links";
import {eventService} from "../../operations/monitoring/analysis";
import {advanceFaults} from "../../operations/monitoring/faults";
import "./surfaces.css";
import {stored,remember} from "../../../shared/core/storage";
import {resumeStore} from "./changes";
import "./enhance.css";
import "../../widgets/layout/studio.css";
import "../../widgets/layout/atelier.css";
import "./connection.css";
import {useQuery} from "@tanstack/react-query";
import {api} from "../../../shared/lib/api";
import {apps} from "../../apps/catalog";
import {onDay} from "../../apps/math";
import {minuteOf} from "../../calendar/calendarSlots";
import {notifications,surface,unread} from "../../widgets/layout/atelier";
import {applies} from "../../operations/monitoring/signals";
const Recorder=lazy(()=>import("../../apps/recorder/Recorder"));
const Studio=lazy(()=>import("../../widgets/layout/Studio"));
import {replaceRule} from "./views";
const Extras=lazy(()=>import("./Extras"));
const Manager = lazy(()=>import("../../widgets/layout/Manager"));

const Operations=lazy(()=>import("../../operations/monitoring/Operations").then(m=>({default:m.Operations})));
const TileOptions=lazy(()=>import("../../widgets/layout/TileOptions"));
export function CompanionProvider({children}){
  const h=useCenter();
  const store=useBook(h.owner,h.ready,h.perform,"companion");
  const visits=usePatterns(h);
  const [resume]=useState(()=>resumeStore(h.owner));
  const visitKey="dock:visit:"+h.owner;
  const [previousVisit]=useState(()=>Number(stored(visitKey))||0);
  useEffect(()=>{
    if(!h.ready||h.shield||h.forge.masked)return;
    const stamp=()=>remember(visitKey,String(Date.now()/1000));
    stamp();
    window.addEventListener("pagehide",stamp);
    return ()=>window.removeEventListener("pagehide",stamp);
  },[visitKey,h.ready,h.shield,h.forge.masked]);
  const [trial,tryView]=useState(null);
  const [conflict,compare]=useState(null);
  useEffect(()=>{
    const listen=e=>{if(!conflict){e.preventDefault();compare(e.detail)}};
    window.addEventListener("dock:resolve-settings",listen);
    window.addEventListener("pagehide",resume.save);
    const tick=setInterval(resume.save,15000);
    return ()=>{window.removeEventListener("dock:resolve-settings",listen);window.removeEventListener("pagehide",resume.save);clearInterval(tick)};
  },[conflict,resume]);
  useEffect(()=>{
    if(!trial)return;
    const timer=setTimeout(()=>tryView(null),30000);
    return ()=>clearTimeout(timer);
  },[trial]);
  const railKey="dock:rail-hidden:"+h.owner+":"+(h.board.view==="tools"?h.board.target:h.board.view);
  const [recording,record]=useState(null);
  useEffect(()=>{
    if(recording&&(h.shield||h.forge.masked||h.local?.paused||!h.ready||recording.owner!==h.owner))record(null);
  },[recording,h.shield,h.forge.masked,h.local?.paused,h.ready,h.owner]);
  const [railPrefs,setRail]=useState({});
  const railHidden=railPrefs[railKey]??stored(railKey)==="1";
  const hideRail=value=>{setRail({...railPrefs,[railKey]:value});remember(railKey,value?"1":"0")};
  const [screen,show]=useState(null);
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    const update=e=>{if(!e.key||e.key.startsWith("dock:shape:"))refresh(i=>i+1)};
    window.addEventListener("storage",update);
    window.addEventListener("dock:metrics-baseline",update);
    return ()=>{window.removeEventListener("storage",update);window.removeEventListener("dock:metrics-baseline",update)};
  },[]);
  const changedMetrics=useMemo(()=>h.services?.filter(s=>drift(h.owner,s).length)||[],[h.owner,h.services,revision]);
  useEffect(()=>{
    function open(e){
      const link=toolLinks.find(([name])=>name===e.detail);
      if(link)show({tab:link[1],...link[2]});
    }
    window.addEventListener("dock:open-tool-link",open);
    return ()=>window.removeEventListener("dock:open-tool-link",open);
  },[]);
  // Keep a request until the lazy music widget is ready to receive it.
  const [face,openFace]=useState("");
  const [now,tick]=useState(Date.now);
  const tiles=store.data?.tiles || [];
  const modeKey="dock:mode:"+h.owner;
  const [manual,choose]=useState(()=>stored(modeKey)||"auto");
  const [server,setServer]=useState("");
  const [transfer,receive]=useState(null);
  const modes=h.modes?.data?.modes||[];
  const calendar=useQuery({queryKey:["workspace",h.owner,"calendar"],queryFn:({signal})=>api("workspace/calendar",{signal}),
    enabled:!!(manual==="auto"&&h.ready&&!h.shield&&!h.forge.masked&&modes.some(m=>m.trigger==="meeting")),staleTime:30000,refetchInterval:60000});
  const faultRef=useRef({});
  const maintenance=store.data?.maintenance;
  const faults=useMemo(()=>advanceFaults(faultRef.current,h.services||[],store.data||{},Date.now()),[now,h.services,store.data]);
  useEffect(()=>{
    faultRef.current=faults.states;
    if(!Number.isFinite(faults.at))return;
    const timer=setTimeout(()=>tick(Date.now()),Math.min(86400000,Math.max(1,faults.at-Date.now())));
    return ()=>clearTimeout(timer);
  },[faults]);
  function active(m){
    if(m.trigger==="music")return !!h.music?.playing;
    if(m.trigger==="failure")return faults.active.some(id=>!m.service||m.service===id);
    if(m.trigger!=="meeting"||!h.clockTime)return false;
    const now=minuteOf(h.clockTime);
    return calendar.data?.records.some(r=>{
      const ev=onDay(r,h.date);
      return ev&&minuteOf(ev.time)<=now&&minuteOf(ev.time)+ev.minutes>now;
    });
  }
  const matches=modes.filter(v=>applies(v,h.date,h.clockTime,h.board.view==="today"?"calendar":h.board.target,active));
  const selected=manual==="auto"?matches[0]:modes.find(v=>v.id===manual);
  const [locked,lock]=useState(null),[simulation,simulate]=useState(null);
  useEffect(()=>{
    if(!simulation)return;
    const id=setTimeout(()=>simulate(null),30000);
    return ()=>clearTimeout(id);
  },[simulation]);
  const mode=h.editing||h.shield||h.forge.masked?null:simulation?simulation.mode:locked?locked.mode:selected;
  const substitute=(id,available)=>{
    const rule=tile(id);
    if(!rule.watch||!rule.fallback||h.editing||h.shield||h.forge.masked||!allowed(rule.fallback))return id;
    const fail=simulation?simulation.failure===rule.watch:(locked?.faults||faults.active).includes(rule.watch)&&!(maintenance?.[rule.watch]>Date.now());
    const target=available.get(rule.fallback);
    return fail&&target&&target.item?.enabled!==false?rule.fallback:id;
  };
  function changeMode(id){choose(id);remember(modeKey,id)}
  const temporary=tiles.some(t=>t.expires>now);
  useEffect(()=>{
    if(!temporary)return;
    const timer=setInterval(()=>tick(Date.now()),5000);
    return ()=>clearInterval(timer);
  },[temporary]);
  const close=()=>show(null);
  const index=useMemo(()=>new Map([...tiles,...(mode?.tiles||[])].map(t=>[t.id,t])),[tiles,mode?.tiles]);
  const rawTile=id=>trial?.draft.id===id?trial.draft:index.get(id)||{};
  const tile=(id,place)=>surface(rawTile(id),place);
  const alerts=useMemo(()=>{
    if(!maintenance||!Object.values(maintenance).some(at=>at>Date.now()))return h.events||[];
    return (h.events||[]).filter(e=>!(maintenance[eventService(e,h.services||[])?.id]>Date.now()));
  },[maintenance,now,h.services,h.events]);
  const news=useMemo(()=>notifications(h.events||[],h.services||[],h.modes?.data,maintenance),[h.events,h.services,h.modes?.data,maintenance,now]);
  const save=(patch,source)=>store.save(patch,"저장했습니다.",(next,previous)=>{
    const fields=Object.keys(patch).filter(k=>["tiles","order","auto_fit","smart_rail","reserve","compact_empty","group_metrics"].includes(k));
    const pick=obj=>Object.fromEntries(fields.map(k=>[k,obj[k]]));
    if(fields.length)h.rememberView?.({before:pick(previous),after:pick(next)});
  },source);
  const [pending,queue]=useState([]);
  const saving=useRef(save);
  useLayoutEffect(()=>{saving.current=save},[save]);
  const update=(id,patch)=>queue(rows=>[...rows,{owner:h.owner,id,patch}]);
  useEffect(()=>{
    if(!pending.length||h.busy||!store.data)return;
    const timer=setTimeout(()=>{
      let result=tiles;
      for(const change of pending){
        if(change.owner!==h.owner)continue;
        const {id,patch}=change;
        result=replaceRule(result,id,patch&&{...result.find(t=>t.id===id),...patch,id});
      }
      queue(rows=>rows.slice(pending.length));
      if(result!==tiles)saving.current({tiles:result});
    },80);
    return ()=>clearTimeout(timer);
  },[pending,h.busy,h.owner,store.data,tiles]);
  const [peek,preview]=useState(null);
  const settings=(id,name,server)=>show({tab:"위젯 설정",id,name,server});
  const allowed=id=>{
    const rule=tile(id);
    return (!rule.expires||rule.expires>now)&&(!rule.until_tab||h.activeTab===rule.until_tab);
  };
  const value={...store,changedMetrics,alerts,faults:faults.active,recording,record,railHidden,hideRail,locked,lock,matches,simulation,simulate,substitute,news,mode,manual,changeMode,server,setServer,transfer,receive,resume,previousVisit,trial,tryView,save,tile,show,visits,settings,allowed,now,face,openFace,update,peek,preview,close};
  const manage=["위젯 관리","변경 이력","빠른 작업"].includes(screen?.tab);
  return <Companion.Provider value={value}>
    {children}
    {recording&&<Suspense fallback={null}><Recorder/></Suspense>}
    {conflict&&<Conflict value={conflict} close={()=>compare(null)}/>}
    {screen&&<Sheet title={screen.name||"독 도구"} close={close} back={screen.returnTo?()=>show(screen.returnTo):null}>
      {screen.tab==="위젯 설정"?<Suspense fallback="불러오는 중…"><TileOptions {...screen} close={close}/></Suspense>:<>
        <div className="cp-tabs ds-sections" role="group" aria-label="독 도구 메뉴">
          {["임시 보관함","이용 패턴","서비스 분석","위젯 관리","변경 이력","새 소식","북마크 정리","작업 환경",...(screen.tab==="빠른 작업"?["빠른 작업"]:[])].map(tab=><button key={tab} aria-pressed={screen.tab===tab} onClick={e=>{
            const sheet=e.currentTarget.closest(".cp-sheet");
            sheet?.scrollTo({top:0});
            e.currentTarget.scrollIntoView({block:"nearest",inline:"nearest"});
            show({tab});
          }}>{tab}</button>)}
        </div>
        <Suspense fallback="불러오는 중…">
          {screen.tab==="작업 환경"?<Studio key={screen.section} initial={screen.section} simulate={screen.simulate}/>:manage?<Manager key={screen.tab} {...screen}/>:screen.tab==="서비스 분석"?<Operations key={[screen.section,screen.metrics,screen.server,screen.field].join("/")} section={screen.section} field={screen.field} metricMode={screen.metrics} initial={screen.server||server} selection={screen.report}/> :["새 소식","북마크 정리","작업 공간"].includes(screen.tab)?<Extras {...screen}/>:<Bookmarks tab={screen.tab}/>}
        </Suspense>
      </>}
      {store.unsaved&&screen.section!=="작업 초안"&&<button onClick={()=>show({tab:"작업 환경",section:"작업 초안"})}>저장하지 못한 위젯 설정 확인</button>}
      {store.error&&<button onClick={store.retry}>설정을 다시 불러오기</button>}
      {h.busy?<small role="status">저장 중…</small>:h.notice&&<small role={h.notice.error?"alert":"status"}>{h.notice.error?"저장 실패 · ":""}{h.notice.message}</small>}
    </Sheet>}
  </Companion.Provider>;
}

function TopItems({children,actions,urgent}){
  const [compact,setCompact]=useState(()=>matchMedia("(max-width: 960px)").matches);
  const [limit,resize]=useState(2),[open,show]=useState(false);
  const ref=useRef(null);
  useLayoutEffect(()=>{
    const el=ref.current,bar=el.closest(".dock-topbar");
    if(!bar)return;
    const narrow=matchMedia("(max-width: 960px)");
    const calculate=()=>{
      setCompact(narrow.matches);
      resize(Math.max(0,Math.min(5,Math.floor((bar.clientWidth-800)/148))));
    };
    narrow.addEventListener("change",calculate);
    const ro=new ResizeObserver(calculate);ro.observe(bar);calculate();
    return ()=>{ro.disconnect();narrow.removeEventListener("change",calculate);};
  },[]);
  const commands=Children.toArray(actions.filter(Boolean));
  const items=compact?[...commands,...Children.toArray(children)]:Children.toArray(children);
  const shown=compact?0:limit;
  const label=compact?"상단바 작업과 위젯":"상단바 위젯";
  return <><span hidden ref={ref}/>{!compact&&commands}{items.slice(0,shown)}
    {items.length>shown&&<button className="statusbar-widget cp-more-actions" aria-label={label+" 더보기"} aria-description={compact&&urgent?"중요 "+urgent+"건":undefined}
      aria-haspopup="dialog" aria-expanded={open} data-urgent={compact&&urgent>0}
      title={compact&&urgent?"중요 "+urgent+"건 · "+label:label}
      onClick={()=>show(true)}>{compact&&urgent?"!"+urgent:"+"+(items.length-shown)}</button>}
    {open&&<Sheet title={label} close={()=>show(false)}>
      <div className="cx-actions cp-more-list" onClick={e=>{if(e.target.closest("button"))show(false);}}>{items}</div>
    </Sheet>}</>
}
export function CompanionButton(){
  const c=useCompanion(), h=useCenter();
  if(!h.ready||h.forge.masked||h.display)return null;
  if(c.simulation)return <button className="statusbar-widget dx-trying" onClick={()=>c.simulate(null)}>시뮬레이션 종료 · {c.mode?.name||"기본"}</button>;
  if(c.trial)return <button className="statusbar-widget dx-trying" onClick={()=>{const t=c.trial;c.tryView(null);c.settings(t.draft.id,t.name,t.server)}}>미리보기 종료 · 설정으로</button>;
  const important=unread(c.news,h.modes?.data);
  return <>{!h.shield&&<TopItems urgent={important.length} actions={[
    !!c.changedMetrics.length&&<button key="quick-metrics" className="statusbar-widget at-chip" title="기준과 다른 지표 보기" onClick={()=>c.show({tab:"서비스 분석",section:"값의 출처",server:c.changedMetrics[0].id})}>지표 변경 {c.changedMetrics.length}</button>,
    c.recording&&<button key="quick-record" className="statusbar-widget at-chip" onClick={()=>c.record(null)}>● 녹화 중지</button>,
    c.railHidden&&h.board.view!=="bookmarks"&&<button key="quick-rail" className="statusbar-widget at-chip" onClick={()=>c.hideRail(false)}>오른쪽 위젯 표시</button>,
    c.locked&&<button key="quick-lock" className="statusbar-widget at-chip" onClick={()=>c.lock(null)}>전환 잠금 해제</button>,
    c.mode&&<button key="quick-mode" className="statusbar-widget at-chip" title="작업 환경" onClick={()=>c.show({tab:"작업 환경"})}>{c.mode.name}</button>,
    !!important.length&&<button key="quick-urgent" className="statusbar-widget at-chip at-urgent" title={important[0].message} onClick={()=>c.show({tab:"새 소식",urgent:true})}>중요 {important.length}</button>,
    c.data?.tiles.some(t=>t.favorite)&&<button key="quick-favorites" className="statusbar-widget" aria-label="위젯 즐겨찾기" title="위젯 즐겨찾기" onClick={()=>c.show({tab:"위젯 관리",favorites:true})}><Star size={15}/><span className="cp-favorite-label">위젯 즐겨찾기</span></button>,
  ]}>{(c.mode?.tiles||c.data?.tiles||[]).filter(t=>t.top&&c.allowed(t.id)).sort((a,b)=>(b.priority||0)-(a.priority||0)||Number(b.favorite)-Number(a.favorite)).map(({id})=>{
      const item=h.board.dashboard.data?.widgets.find(w=>"widget-"+w.id===id&&w.enabled);
      const tool=apps.find(a=>a.id===id);
      if((!item&&!tool)||!h.deck.tile(id,item))return null;
      const rule=c.tile(id,"top"), music=id==="music"?h.music:null;
      const current=item&&linkedItem(h,item,rule.group);
      const server=h.services.find(s=>s.id===current?.integration_id);
      const label=music?.title||item?.title||tool?.name||h.board.catalog.data?.[item?.widget_type]?.name;
      return <button key={id} className="statusbar-widget at-chip" title={label} onClick={()=>{if(tool)h.openTool(id);else{h.forge.inspectWidget(item.id);h.setPanel("위젯 상세")}}}>
        {label}{music?.artist&&!rule.hide?.includes("artist")&&" · "+music.artist}{server?.error?" · 오류":server&&rule.metric&&" · "+(server.metrics?.[rule.metric]??"—")}
      </button>
    })}</TopItems>}
    <button className="statusbar-widget" aria-label="보관함과 서비스 분석" aria-haspopup="dialog" onContextMenu={e=>{e.preventDefault();c.show({tab:"위젯 관리"});}} title="독 도구 · 임시 보관함과 서비스 분석 · 우클릭으로 위젯 관리" onClick={()=>c.show({tab:"임시 보관함"})}>
    <Layers size={15}/>{!!c.data?.tray.length&&<span>{c.data.tray.length}</span>}
  </button></>;
}

export function StageLink({id,close}){
  const c=useCompanion();
  const rows=c.data?.tray;
  if(!rows)return null;
  const taken=rows.includes(id);
  return <><button onClick={()=>{close();c.show({tab:"작업 공간",id,name:"북마크 작업 공간"})}}><Layers/>{tr("북마크 작업 공간")}</button>
    <button disabled={!taken&&rows.length>=100} onClick={async()=>{
    if(await c.save({tray:taken?rows.filter(k=>k!==id):[...rows,id]}))close();
  }}><FolderPlus/>{tr(taken?"보관함에서 빼기":"임시 보관함에 담기")}</button></>;
}

function Conflict({value,close}){
  const [answers,choose]=useState({});
  function finish(result){close();value.resolve(result)}
  return <Sheet title="다른 창의 변경과 비교" close={()=>finish(null)}>
    <small>겹치지 않는 변경은 함께 저장합니다. 아래 항목은 유지할 값을 고르세요.</small>
    {value.conflicts.map(({key,mine,theirs})=><fieldset className="dx-conflict" key={key}><legend>{key.split("/").map(k=>({tiles:"위젯",lists:"재생목록",level:"북마크 크기",home:"북마크",rail_level:"오른쪽 크기",footer:"하단바",favorite:"즐겨찾기",refresh:"갱신 주기",spaces:"작업 공간",runbooks:"운영 매뉴얼",note:"메모",steps:"복구 절차",name:"이름",order:"표시 순서",tracks:"수록곡"})[k]||k).join(" · ")}</legend>
      {[["mine","이 창",mine],["server","서버",theirs]].map(([v,label,data])=><label key={v}>
        <input type="radio" name={key} checked={answers[key]===v} onChange={()=>choose({...answers,[key]:v})}/>{label}
        <pre>{JSON.stringify(data,null,1)??"삭제"}</pre></label>)}</fieldset>)}
    <button disabled={Object.keys(answers).length<value.conflicts.length} onClick={()=>finish(answers)}>선택한 값으로 병합</button>
  </Sheet>
}
