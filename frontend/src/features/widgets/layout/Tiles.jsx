import {lazy,Suspense,useId,useState} from "react";
import {Layers, Settings2, LayoutDashboard, Search} from "lucide-react";
import {useCenter} from "../../dock/center/useHub";
import {useHistory} from "../../operations/services/readings";
import {useCompanion,visuals} from "../../dock/companion/context";
const Compare=lazy(()=>import("../../operations/monitoring/Operations").then(m=>({default:m.Compare})));
import {Sheet} from "../../dock/companion/Sheet";
import {videoId} from "../../music/music";
import {api} from "../../../shared/lib/api";

function QuickLocations({id,title}){
  const h=useCenter(),c=useCompanion();
  const t=c.tile(id),slot=h.board.bookmarks.query.data?.tiles.find(s=>s.i===id);
  const [position,set]=useState({}),popoverId=useId();
  const fields=[["rail","오른쪽 요약",t.rail??slot?.side??!!slot],["top","상단바",t.top],["footer","하단바",t.footer??slot?.footer]];
  return <>
    <button type="button" aria-label={title+" 표시 위치"} title="표시 위치" popoverTarget={popoverId}
      onClick={e=>{const b=e.currentTarget.getBoundingClientRect();set({left:Math.max(6,Math.min(b.right-226,innerWidth-232)),top:Math.max(6,Math.min(b.bottom+5,innerHeight-212))})}}>
      <LayoutDashboard size={14}/>
    </button>
    <div className="fc-inline" popover="auto" id={popoverId} style={position} onPointerDown={e=>e.stopPropagation()}>
      <b>{title}</b>
      {fields.map(([key,label,value])=>{
        const active=!!value&&(key!=="rail"||!t.hide?.includes("rail"));
        return <button type="button" key={key} aria-label={label} aria-pressed={active} disabled={h.busy} onClick={e=>{
          e.stopPropagation();
          c.update(id,{[key]:!active,...(key==="rail"?{hide:(t.hide||[]).filter(k=>k!=="rail")}:{})});
        }}>{label}<span>{active?"표시":"숨김"}</span></button>
      })}
    </div>
  </>;
}
export function FaceControls({entry,id,server,editing,back,flip}){
  const c=useCompanion();
  const music=entry.id==="music";
  if(!c.data)return null;
  const title=entry.name;
  const open=c.openFace;
  if(editing)return <><QuickLocations id={id} title={title}/><button title="표시 요소 · 전환 · 임시 표시" aria-label={title+" 표시 설정"} onClick={()=>c.settings(id,title,server)}><Settings2 size={14}/></button></>;
  return <>
    <button className="dx-more" aria-label={title+" 빠른 작업"} title="빠른 작업 및 표시 설정" onClick={()=>c.show({tab:"빠른 작업",id,name:title})}>⋯</button>
    {music&&<button aria-label="위젯에서 음악 검색" title="곡 검색" onClick={()=>open("검색")}><Search size={14}/></button>}
    <button title={music?"대기열 · 목록 · 메모 · 가사":back?"앞면으로":"위젯 뒷면"}
      aria-label={title+(back?" 앞면":" 뒷면")} aria-pressed={back} onClick={()=>music?open("대기열"):flip()}>
      <Layers size={14}/>
    </button>
  </>;
}
export function TileBack({entry,server,id,rule,expand}){
  const c=useCompanion(),h=useCenter();
  return <section className="cp-back cp-enter" style={visuals(rule)} aria-label={entry.name+" 뒷면"}>
    <div className="cp-row">
      <button onClick={expand}>{entry.item?"상세 보기":"앱 열기"}</button>
      <button onClick={()=>c.settings(id,entry.name,server)}>표시 설정</button>
      {server&&<><button onClick={()=>c.show({tab:"서비스 분석",server:server.id})}>서비스 분석</button>
        <button onClick={()=>c.show({tab:"서비스 분석",server:server.id,section:"값의 출처",field:rule.metric})}>값의 출처</button></>}
    </div>
    {server?<ServiceBack server={server} rule={rule}/>:<>
      <small>{entry.description||entry.spec?.name||entry.name}</small>
      {!entry.item&&<button onClick={()=>h.openTool(entry.id)}>독에서 {entry.name} 열기</button>}
      {entry.item&&<button onClick={()=>h.board.setIntent({action:"edit",id:entry.item.id})}>내용 수정</button>}
    </>}
  </section>;
}
function ServiceBack({server,rule}){
  const h=useCenter(), history=useHistory();
  return <>
    <Suspense fallback={null}><Compare series={history.data?.series||{}} id={server.id} initial={rule.metric} zone={h.page.clock.timezone||"Asia/Seoul"}/></Suspense>
    <div className="cp-options">{Object.entries(server.metrics||{}).map(([k,v])=><small key={k}>{k} · {String(v)}</small>)}</div>
  </>;
}
export function alertFor(server,rule){
  if(!server||rule.adaptive===false)return false;
  const val=server.metrics?.[rule.metric];
  return server.error || (Number.isFinite(val)&&Number.isFinite(rule.limit)&&(rule.below?val<=rule.limit:val>=rule.limit));
}
export function AlertInfo({rule,server}){
  const c=useCompanion();
  const details=Object.entries(server.metrics||{}).sort(([k])=>k===rule.metric?-1:0).slice(0,3);
  return <button className="cp-alert" onClick={()=>c.show({tab:"서비스 분석",server:server.id})}>
    {server.error?"연결 오류":rule.metric+" 임계값 도달"} · {details.map(([k,v])=>k+" "+v).join(" · ")||"원인 확인"}
  </button>;
}

export function dragTarget(entry,h,editing){
  if(editing||!h.ready)return {};
  const music=entry.id==="music";
  if(!music&&entry.item?.widget_type!=="personal.note")return {};
  const valid=e=>["application/x-dock-item","text/uri-list","text/plain","application/x-dock-bookmark"].some(v=>e.dataTransfer.types.includes(v));
  return {
    onDragOverCapture(e){
      if(!valid(e))return;
      e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect="copy";
      e.currentTarget.dataset.dropping="true";
    },
    onDragLeaveCapture(e){delete e.currentTarget.dataset.dropping;},
    onDropCapture(e){
      if(!valid(e))return;
      e.preventDefault();e.stopPropagation();
      delete e.currentTarget.dataset.dropping;
      const get=k=>e.dataTransfer.getData(k);
      let data;
      try{data=JSON.parse(get("application/x-dock-item"));}catch{ /* external drag */ }
      const text=String(data?.body||data?.url||get("text/uri-list")||get("text/plain")||data?.title||"").trim();
      if(!text)return;
      if(music){
        const id=videoId(text);
        if(!id)return h.perform(()=>{throw Error("YouTube 곡 링크를 놓아 주세요.");});
        h.desk.setCue({action:"single",track:{id,title:String(data?.title||"YouTube · "+id).slice(0,240),artist:"링크로 추가"}});
      }else{
        const board=h.board.dashboard,layout=board.data;
        h.perform(async()=>{
          const widgets=layout.widgets.map(w=>{
            if(w.id!==entry.item.id)return w;
            const value=w.config.text+"\n"+text;
            if(value.length>2000)throw Error("메모는 2,000자까지 저장됩니다.");
            return {...w,config:{...w.config,text:value}};
          });
          await api("dashboard/layout",{method:"PUT",body:JSON.stringify({revision:layout.revision,widgets})});
          await board.refetch();
        },"메모에 추가했습니다.");
      }
    }
  };
}

export function FitButton({panel,grid,layout,available,store,busy,narrow}){
  const [scan,display]=useState(null);
  function inspect(){
    const root=panel.current;
    const footer=document.querySelector(".startpage-statusbar");
    const overflow=Math.max(0,Math.ceil((footer?.getBoundingClientRect().bottom||0)-innerHeight));
    const warnings=[];
    const plan=layout.map(row=>{
      const t=grid.find(g=>g.i===row.i);
      if(!t||row.locked||row.layer)return row;
      const node=[...root.querySelectorAll(".home-tile")].find(n=>n.dataset.tile===row.i);
      const content=node?.querySelector(".tile-content");
      const clipped=content&&(content.scrollHeight>content.clientHeight+2||content.scrollWidth>content.clientWidth+2);
      if(clipped||node?.getBoundingClientRect().bottom>innerHeight)warnings.push(available.get(row.i)?.name||row.i);
      const min=row.i==="music"?(node?.offsetWidth>=377?5:6):(t.minH||3);
      const h=clipped?Math.min(16,Math.max(min,row.h+Math.ceil((content.scrollHeight-content.clientHeight)/48))):Math.max(min,overflow?row.h-Math.ceil(overflow/48):row.h);
      return {...row,h};
    });
    const changed=plan.filter((r,i)=>r.h!==layout[i].h);
    display({warnings,overflow,plan,changed});
  }
  return <>
    <button className="statusbar-widget" aria-label="독 공간 점검" title="독 공간 점검" onClick={inspect}><LayoutDashboard size={15}/></button>
    {scan&&<Sheet title="독 공간 점검" close={()=>display(null)}>
      <strong>{scan.overflow?"하단바가 화면 아래로 "+scan.overflow+"px 벗어납니다.":"하단바가 화면 안에 있습니다."}</strong>
      {scan.warnings.map((n,i)=><small key={i}>{n} · 내용 또는 카드가 화면을 벗어납니다.</small>)}
      {scan.changed.map(t=><div key={t.i}>{available.get(t.i)?.name} · {layout.find(r=>r.i===t.i)?.h}행 → {t.h}행</div>)}
      {scan.overflow>0&&<small>공간이 부족하면 배치 설정에서 독 높이 고정을 켜서 {narrow?"한 개씩":"두 개씩"} 나눠 보세요.</small>}
      {!!scan.changed.length&&<button disabled={busy} onClick={()=>{store(scan.plan);display(null);}}>추천 크기 적용</button>}
    </Sheet>}
  </>;
}
