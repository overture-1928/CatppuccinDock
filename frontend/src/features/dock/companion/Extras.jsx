import {tr} from "../../../shared/lib/locale";
import {selectionLimit} from "../../bookmarks/collections";
import DuplicateReview from "../../bookmarks/DuplicateReview";
import {WindowRows} from "./WindowRows";
import {ask} from "../../../shared/core/confirm";
import {wallTime} from "../../calendar/calendarImport";
import {useEffect,useState,useMemo} from "react";
import {useCenter} from "../center/useHub";
import {useCompanion} from "./context";
import {useQuery} from "@tanstack/react-query";
import {onDay} from "../../apps/math";
import {identify} from "../../widgets/layout/Manager";
import {SummaryCard} from "./Rail";
import {eventId} from "../../operations/monitoring/signals";
import {stored,remember} from "../../../shared/core/storage";
import {safeRead} from "./changes";
import {Routing} from "../../widgets/layout/Studio";
import {api} from "../../../shared/lib/api";

function Policies(){
  const h=useCenter(),book=h.modes;
  const [key,choose]=useState("");
  const id=key||h.services[0]?.id;
  if(!id||!book?.data)return null;
  const all=book.data.policies||[],row=all.find(r=>r.id===id)||{id,importance:"normal",minimum:1,group:false};
  const save=patch=>book.save({policies:[...all.filter(p=>p.id!==id),{...row,...patch}]});
  return <details className="dx-group"><summary>서비스별 알림 정책</summary>
    <fieldset className="ds-line" disabled={h.busy}><select aria-label="알림 서비스" value={id} onChange={e=>choose(e.target.value)}>
    {h.services.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select>
    <select aria-label="알림 중요도" value={row.importance} onChange={e=>save({importance:e.target.value})}><option value="normal">기본</option><option value="urgent">중요</option><option value="mute">알림 끄기</option></select>
    <select aria-label="최소 반복 횟수" value={row.minimum} onChange={e=>save({minimum:+e.target.value})}>{[1,2,3,5,10].map(n=><option key={n} value={n}>{n}회 이상</option>)}</select>
    <label><input type="checkbox" checked={row.group} onChange={e=>save({group:e.target.checked})}/>묶어 보기</label></fieldset>
    <small>최근 수신한 같은 종류의 알림에 적용합니다. 활동 기록에는 원본이 남습니다.</small></details>
}

function News({urgent}){
  const h=useCenter(),c=useCompanion();
  const key="dock:seen:"+h.owner;
  const [last,mark]=useState(()=>Number(stored(key))||0);
  const [now]=useState(()=>Math.floor(Date.now()/1000));
  const since=Math.max(last,c.previousVisit||0);
  const from=since||now-86400;
  const calendar=useQuery({queryKey:["workspace",h.owner,"calendar"],queryFn:({signal})=>api("workspace/calendar",{signal}),staleTime:15000});
  const events=(calendar.data?.records||[]).map(e=>onDay(e,h.date)).filter(Boolean).sort((a,b)=>(a.time||"").localeCompare(b.time||""));
  const changes=(c.data?.history||[]).map(v=>({at:v.at/1000,kind:"배치",message:(identify(h,v.id).name||"위젯")+" 표시 변경"}));
  const [filter,view]=useState(urgent?"중요":"브리핑");
  const [term,search]=useState("");
  const [limit,more]=useState(35);
  const book=h.modes,read=book.data?.read||[],archived=book.data?.archived||[];
  const links=h.page.tabs.flatMap(t=>t.categories.flatMap(g=>g.links));
  const visits=c.visits.enabled?safeRead(c.visits.key,[]).slice(-500).map(([id,t])=>({kind:"북마크",message:links.find(l=>l.id===id)?.name,at:t/1000,id})):[];
  const music=safeRead("dock:monthly:"+h.owner+":opt",false)?safeRead("dock:listen-log:"+h.owner,[]):[];
  const zone=h.page.clock.timezone||"Asia/Seoul";
  const agenda=useMemo(()=>filter==="활동 기록"?(calendar.data?.records||[]).map(e=>({
    kind:"일정",message:e.title,at:wallTime(Date.parse(e.day+"T"+(e.time||"00:00")+"Z"),zone)/1000,day:e.day
  })):[],[calendar.data,zone,filter]);
  const memos=(c.visits.enabled?safeRead("dock:space-log:"+h.owner,[]):[]).map(([id,t])=>({kind:"메모",message:links.find(l=>l.id===id)?.name,at:t/1000,id}));
  const timeline=filter==="활동 기록";
  const sources=timeline?[...h.events,...changes,...visits,...music,...agenda,...memos]:[...c.news,...changes];
  const rank={alarm:4,warning:3,recovery:2};
  const rows=sources.filter(r=>{
    if(!r.message||!r.at||!r.message.toLowerCase().includes(term.trim().toLowerCase()))return false;
    const id=eventId(r);
    if(timeline)return true;
    if(filter==="중요")return !archived.includes(id)&&(r.important||r.kind==="alarm");
    if(filter==="보관함")return archived.includes(id);
    return !archived.includes(id)&&(filter==="모두"||!read.includes(id)&&r.at>from);
  }).sort((a,b)=>timeline||filter!=="브리핑"?b.at-a.at:Number(!!b.important)-Number(!!a.important)||(rank[b.kind]||1)-(rank[a.kind]||1)||b.at-a.at);
  const toggle=(field,values,id)=>book.save({[field]:values.includes(id)?values.filter(v=>v!==id):[id,...values].slice(0,600)});
  function open(r){
    if(r.kind==="음악"){c.close();h.openTool("music");return}
    if(r.id&&["메모","북마크"].includes(r.kind))return c.show({tab:"작업 공간",id:r.id});
    if(r.day){c.close();h.switchSurface("today");h.today.selectDate(r.day);return}
    if(r.kind==="배치")return c.show({tab:"변경 이력"});
    const server=h.services.find(s=>s.id===r.source||r.message.includes(s.name));
    h.setChartTime(Math.floor(r.at/3600)*3600);c.show({tab:"서비스 분석",server:server?.id});
  }
  const names={alarm:"장애",recovery:"복구",warning:"경고",activity:"활동"};
  return <>
    <Policies/><div className="cp-tabs">{["브리핑","중요","모두","보관함","활동 기록"].map(k=><button aria-pressed={filter===k} key={k} onClick={()=>{view(k);more(35)}}>{k}</button>)}</div>
    <input placeholder="기록에서 검색" value={term} onChange={e=>search(e.target.value)}/>
    {timeline?<small>활동과 등록된 일정입니다. 북마크와 음악은 이 기기에서 기록을 허용한 경우에 표시됩니다.</small>:<div className="cp-row"><small>{since?new Date(since*1000).toLocaleString("ko-KR")+" 이후 "+rows.filter(r=>r.at>from).length+"건":"최근 24시간 "+rows.filter(r=>r.at>from).length+"건"}</small>
      {filter==="브리핑"&&!!rows.length&&<button disabled={h.busy} onClick={async()=>{
        if(await book.save({read:[...new Set([...rows.map(eventId),...read])].slice(0,600)})){
          if(!term){const at=Date.now()/1000;remember(key,String(at));mark(at)}
        }
      }}>모두 확인</button>}</div>}
    {rows.slice(0,limit).map((r,i)=><div className="dx-log" key={i}>
      <time>{new Date(r.at*1000).toLocaleString("ko-KR",{timeZone:zone,month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}</time>
      <b>{names[r.kind]||r.kind}</b><button className="ds-story" onClick={()=>open(r)}>{r.message}{r.count>1&&" · "+r.count+"건"}</button>
      {!timeline&&<>{!read.includes(eventId(r))&&<button onClick={()=>toggle("read",read,eventId(r))}>읽음</button>}
        <button onClick={()=>toggle("archived",archived,eventId(r))}>{archived.includes(eventId(r))?"보관 해제":"보관"}</button></>}</div>)}
    {rows.length>limit&&<button onClick={()=>more(limit+35)}>기록 더 보기</button>}
    {!rows.length&&<small>새 변경 기록이 없습니다.</small>}
    <h4>남은 일정과 할 일</h4>
    {events.map((event,i)=><button key={i} onClick={()=>{c.close();h.switchSurface("today")}}>오늘 {event.time} · {event.title}</button>)}
    {calendar.isError&&<small>일정을 불러오지 못했습니다.</small>}
    {h.today.tasks.filter(t=>!t.done).sort((a,b)=>(a.due||"~").localeCompare(b.due||"~")).slice(0,8).map(t=>
      <button key={t.id} onClick={()=>{c.close();h.today.edit(t)}}>{t.due||"미정"} · {t.name}</button>)}
    <button onClick={()=>{c.close();h.switchSurface("today")}}>캘린더 열기</button>
  </>;
}
function domain(url){
  try{return new URL(url).hostname.replace(/^www\./,"")}catch{return ""}
}
function Organize({rows,groups,open}){
  const h=useCenter(),c=useCompanion(),[selection,select]=useState([]),[target,choose]=useState("");
  const [comparing, compare] = useState(false);
  const counts=new Map(),days=safeRead(c.visits.key,[]);
  if(c.visits.enabled&&Array.isArray(days))for(const [id,at] of days)
    if(at>Date.now()-30*86400000)counts.set(id,(counts.get(id)||0)+1);
  const [mode,setMode]=useState("같은 도메인");
  const [limit,showMore]=useState(12);
  const buckets=new Map();
  for(const row of rows){
    const key=mode==="같은 도메인" ? domain(row.url) : mode==="중복 주소" ? row.url : counts.has(row.id) && mode;
    if(!key)continue;
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(row);
  }
  const list=[...buckets].filter(([,links])=>mode==="최근 30일 방문" || links.length>1);
  if(mode==="최근 30일 방문") list[0]?.[1].sort((a,b)=>counts.get(b.id)-counts.get(a.id));
  const selected = new Set(selection);
  const changes=rows.filter(row=>selected.has(row.id)&&row.group!==target);
  const destination=groups.find(g=>g.id===target);
  async function move(){
    const ids=changes.map(row=>row.id);
    if(!ids.length||!destination||!await ask(ids.length+"개를 "+destination.label+"로 이동할까요?"))return;
    const done=await h.perform(async()=>{
      const result=await api("bookmark-tools/bulk",{method:"POST",body:JSON.stringify({action:"move",ids,category_id:target,expected_categories:Object.fromEntries(changes.map(row=>[row.id,row.group]))})});
      if(result.undo_id)h.rememberMove(result.undo_id);
      await h.reloadPortal();
    },"카테고리를 변경했습니다.");
    if(done)select([]);
  }
  return <>
    <div className="cp-tabs">{["같은 도메인","중복 주소","최근 30일 방문"].map(label=><button key={label} aria-pressed={mode===label} onClick={()=>{setMode(label);select([]);showMore(12)}}>{label}</button>)}</div>
    {mode==="중복 주소" && <button className="cp-primary" disabled={h.busy} onClick={()=>compare(true)}>{tr("중복 주소 비교")}</button>}
    {comparing && <DuplicateReview close={()=>compare(false)} onApplied={result=>{
      select([]);
      h.rememberMove(result.undo_id);
      void h.perform(()=>h.reloadPortal(), "중복 북마크 "+result.changed+"개를 휴지통으로 옮겼습니다.");
    }}/>}
    <div className="cp-row"><select aria-label="정리할 카테고리" value={target} onChange={e=>choose(e.target.value)}>
      <option value="">이동할 카테고리</option>{groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}</select>
      <button disabled={h.busy||!destination||!changes.length} onClick={move}>{changes.length}개 이동</button></div>
    {!!selection.length && <div className="cp-row">
      <small>선택 {selection.length} / {selectionLimit}{selection.length>changes.length?" · 현재 위치 "+(selection.length-changes.length)+"개 제외":""}</small>
      <button onClick={()=>select([])}>{tr("모두 선택 해제")}</button>
    </div>}
    {mode==="최근 30일 방문"&&!c.visits.enabled&&<small>이용 패턴에서 방문 기록을 켜면 추천을 볼 수 있습니다.</small>}
    {!list.some(([,v])=>v.length)&&<small>정리할 후보가 없습니다.</small>}
    {list.slice(0,limit).map(([host,links])=>{
      const votes=new Map();
      for(const l of links)votes.set(l.group,(votes.get(l.group)||0)+1+(counts.get(l.id)||0));
      const bestId=[...votes].sort((a,b)=>b[1]-a[1])[0]?.[0];
      const best=groups.find(g=>g.id===bestId);
      return <section key={host} className="dx-group">
        <strong style={{overflowWrap:"anywhere"}}>{host}</strong>
        {best&&votes.size>1&&<button title="이 그룹에서 추천 위치로 이동할 항목만 선택" onClick={()=>{choose(best.id);select(links.filter(l=>l.group!==best.id).slice(0,selectionLimit).map(l=>l.id))}}>추천 · {best.label}</button>}
        <WindowRows rows={links}>{l=><div key={l.id} className="cp-row">
          <label title={l.url}><input type="checkbox" checked={selected.has(l.id)} disabled={!selected.has(l.id)&&selected.size>=selectionLimit} onChange={e=>select(e.target.checked?[...selection,l.id]:selection.filter(k=>k!==l.id))}/>{l.name} · {l.label} {counts.get(l.id)?counts.get(l.id)+"회":""}</label>
          <button onClick={()=>open(l.id)}>작업 공간</button></div>}</WindowRows>
      </section>
    })}
    {list.length>limit && <button onClick={()=>showMore(limit+12)}>그룹 더보기 · {list.length-limit}개 남음</button>}
    <select aria-label="북마크 작업 공간 열기" value="" onChange={e=>open(e.target.value)}><option value="">모든 북마크에서 작업 공간 열기</option>
      {rows.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>
  </>;
}
function Space({link}){
  const h=useCenter(),c=useCompanion();
  const [base]=useState(c.data);
  const old=base.spaces.find(v=>v.id===link.id);
  const [draft,set]=useState(old||{id:link.id,note:"",tasks:[],widgets:[]});
  const ids=new Set([...draft.widgets,...(h.board.bookmarks.query.data?.tiles||[]).map(t=>t.i),...(h.board.dashboard.data?.widgets||[]).map(w=>"widget-"+w.id)]);
  const widgets=[...ids].map(id=>identify(h,id)).filter(r=>r.name&&(!r.item||r.item.enabled));
  function toggle(k,id,label){
    return <label key={id}><input type="checkbox" checked={draft[k].includes(id)} onChange={e=>set({...draft,[k]:e.target.checked?[...draft[k],id]:draft[k].filter(v=>v!==id)})}/>{label}</label>;
  }
  return <>
    <div className="cp-row"><strong>{link.name}</strong>{/^https?:\/\//i.test(link.url)&&<a href={link.url} target="_blank" rel="noreferrer">사이트 열기 ↗</a>}</div>
    <Routing link={link}/>
    <textarea aria-label="작업 메모" placeholder="작업 메모" maxLength={6000} value={draft.note} onChange={e=>set({...draft,note:e.target.value})}/>
    <div className="cx-shelf">{widgets.filter(w=>draft.widgets.includes(w.id)&&c.allowed(w.id)).map(w=><button key={w.id} onClick={()=>{c.close();if(w.tool)h.openTool(w.tool.id);else{h.forge.inspectWidget(w.item.id);h.setPanel("위젯 상세")}}}>
      {w.name}<small><SummaryCard row={w} rule={c.tile(w.id)}/></small></button>)}</div>
    {h.today.tasks.filter(t=>draft.tasks.includes(t.id)).map(t=><label key={t.id}><input type="checkbox" checked={t.done} disabled={h.today.write.isPending}
      onChange={()=>h.today.write.mutate({method:"PUT",path:"tasks/"+t.id,body:{done:!t.done}})}/>{t.name}</label>)}
    <details><summary>위젯 및 할 일 연결</summary><div className="cp-options">
      {widgets.map(w=>toggle("widgets",w.id,w.name))}{h.today.tasks.map(t=>toggle("tasks",t.id,t.name))}</div></details>
    <button disabled={h.busy} onClick={async()=>{if(await c.save({spaces:[...base.spaces.filter(s=>s.id!==link.id),draft]},base)){if(c.visits.enabled){const key="dock:space-log:"+h.owner;remember(key,JSON.stringify([...safeRead(key,[]),[link.id,Date.now()]].slice(-250)))}c.close()}}}>작업 공간 저장</button>
  </>
}
export default function Extras({tab,id,urgent}){
  const h=useCenter(),c=useCompanion();
  const groups=h.page.tabs.flatMap(t=>t.categories.map(g=>({...g,label:t.name+" / "+g.name})));
  const rows=groups.flatMap(g=>g.links.map(l=>({...l,group:g.id,label:g.label})));
  const link=rows.find(l=>l.id===id);
  useEffect(()=>{if(h.shield||h.forge.masked)c.close()},[h.shield,h.forge.masked]);
  if(!c.data||h.shield||h.forge.masked)return null;
  return tab==="새 소식"?<News urgent={urgent}/>:link?<Space key={id} link={link}/>:<Organize groups={groups} rows={rows} open={id=>c.show({id,tab:"작업 공간",name:"북마크 작업 공간"})}/>;
}
