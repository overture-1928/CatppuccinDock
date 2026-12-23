import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight, BookOpen, Bookmark, BriefcaseBusiness, Check, CheckCircle2, Circle,
  Copy, Link2, ListChecks, Search, Star, Trash2, Undo2, X,
} from "lucide-react";
import { useCenter } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { ask } from "../../../shared/core/confirm";
import { recordBookmarkVisit } from "../../bookmarks/bookmarkActivity";
import { hostOf } from "../../bookmarks/collections";
import { clockAt, minuteOf } from "../calendarSlots";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import { selectRange } from "../../search/searchSelection";
import { tr } from "../../../shared/lib/locale";
import { attachmentLimit, hasPreparation, meetingDraft, meetingSummary, parsePlace, resolveMeeting, sections } from "../meetingPreparation";
import { Sheet } from "../../dock/panels/Shared";
import { allLinks, waiting } from "../../dock/panels/logic";
import "./meeting.css";

const labels = { links:"북마크 선택", tasks:"할 일 선택", documents:"위키 문서 선택" };
const icons = { links:Bookmark, tasks:ListChecks, documents:BookOpen };
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);

export function PlaceLinks({ links }) {
  if (!links.length) return null;
  return <div className="meeting-places">
    {links.map(({host,url})=><a href={url} key={url} target="_blank" rel="noopener noreferrer"
      aria-label={tr("일정 링크 열기")+" · "+host}>
      <Link2 size={13}/><span>{host}</span><ArrowUpRight size={13}/>
    </a>)}
  </div>;
}

export function MeetingButton({ event, day, summary=false }) {
  const h=useCenter();
  const [open, show]=useState(false);
  if (!h?.desk?.prefs || h.shield || h.forge?.masked) return null;
  const meeting=meetingDraft(h.desk.prefs.meetings[event.id]);
  const saved=hasPreparation(meeting);
  if (!open && summary!==saved) return null;
  const count=saved ? meeting.links.length+meeting.documents.length : 0;
  const done=h.today.pending && meeting.tasks.length ? "…" :
    meeting.tasks.length ? h.today.tasks.filter(t=>t.done && meeting.tasks.includes(t.id)).length : 0;
  const details=summary && saved ? [
    meeting.notes.trim() && tr("메모"), count && tr("자료")+" "+count,
    meeting.tasks.length && tr("할 일")+" "+done+"/"+meeting.tasks.length,
  ].filter(Boolean).join(" · ") : "";
  return <>
    <button type="button" className={summary?"meeting-summary":undefined} title={tr("회의 준비")}
      aria-description={details||undefined} aria-label={event.title+" "+tr("회의 준비")} onClick={()=>show(true)}>
      <BriefcaseBusiness size={summary?13:15}/>
      {details && <span>{details}</span>}
    </button>
    {open && <Meeting event={event} day={day} close={()=>show(false)}/>}
  </>;
}

function SourceList({ section, items, ids, update, folders, locked, loading, retry, close }) {
  const [query, search]=useState("");
  const [scope, choose]=useState("all");
  const [folder, pick]=useState("");
  const [limit, more]=useState(40);
  const [capped, warn]=useState(false);
  const field=useRef(null), list=useRef(null), anchor=useRef(null);
  const nextFocus=useRef(null);
  useLayoutEffect(()=>{
    if(nextFocus.current==null) return;
    list.current.querySelector('[data-index="'+nextFocus.current+'"]')?.focus();
    nextFocus.current=null;
  },[limit]);
  const match=textMatcher(query);
  const members=folders.find(f=>f.name===folder)?.ids;
  const rows=items.filter(item=>{
    if (scope==="picked" && !ids.includes(item.id)) return false;
    if (scope==="favorite" && !item.favorite) return false;
    if (scope==="open" && item.done) return false;
    if (folder && !members?.includes(item.id)) return false;
    return match([item.title,item.name,item.location,hostOf(item.url),item.due,item.section,
      ...(item.tags||[]).map(t=>"#"+t)].join(" "));
  });
  useLayoutEffect(()=>{field.current.focus({preventScroll:true});},[]);
  useLayoutEffect(()=>{
    anchor.current=null;
    list.current.scrollTop=0;
    more(40);
    warn(false);
  },[query,scope,folder]);
  function change(row, shift) {
    if (locked) return;
    const next=selectRange(ids,rows,anchor.current,row.id,shift,attachmentLimit);
    anchor.current=row.id;
    warn(!!next.skipped);
    update(next.ids);
  }
  function keydown(e) {
    if (e.nativeEvent.isComposing || e.keyCode===229) return;
    if (e.key==="Escape") { e.preventDefault();e.stopPropagation();close();return; }
    const index=e.target===field.current ? -1 : Number(e.target.dataset.index);
    if (!Number.isInteger(index)) return;
    if (e.key==="Enter") {
      e.preventDefault();
      const item=rows[Math.max(index,0)];
      if (item) change(item,e.shiftKey);
      return;
    }
    if (!["ArrowDown","ArrowUp"].includes(e.key)) return;
    e.preventDefault();e.stopPropagation();
    const next=index+(e.key==="ArrowDown"?1:-1);
    if (next<0) return field.current.focus();
    if (next>=rows.length) return;
    if (next>=limit) {
      nextFocus.current=next;
      more(limit+40);
    } else list.current.querySelector('[data-index="'+next+'"]')?.focus();
  }
  const options=[["all","전체"]];
  if (section==="links") options.push(["favorite","즐겨찾기"]);
  if (section==="tasks") options.push(["open","미완료"]);
  options.push(["picked","연결됨"]);
  return <div className="meeting-picker" onKeyDown={keydown}>
    <div className="meeting-search"><Search size={15}/>
      <input ref={field} type="search" autoComplete="off" value={query} maxLength={160}
        aria-label={tr("준비 자료 검색")} placeholder={tr(section==="links"?"이름, 사이트, 카테고리, 태그 검색":"이름 또는 초성 검색")}
        onChange={e=>search(e.target.value)}/>
    </div>
    <div className="meeting-filters">
      {options.map(([key,label])=><button type="button" key={key} aria-pressed={scope===key}
        onClick={()=>choose(key)}>{tr(label)}</button>)}
      {section==="links" && folders.length>0 && <select value={folder} aria-label={tr("북마크 폴더")}
        onChange={e=>pick(e.target.value)}>
        <option value="">{tr("모든 폴더")}</option>
        {folders.map(f=><option key={f.name} value={f.name}>{f.name}</option>)}
      </select>}
    </div>
    <div className="meeting-choices" ref={list}>
      {loading ? <small role="status">{tr("불러오는 중")}</small> : retry ?
        <button onClick={retry}>{tr("다시 불러오기")}</button> :
        !rows.length ? <small>{tr("검색 결과가 없습니다.")}</small> :
        rows.slice(0,limit).map((row,i)=><label key={row.id}>
          <input type="checkbox" checked={ids.includes(row.id)} data-index={i} disabled={locked}
            onChange={e=>change(row,e.nativeEvent.shiftKey)}/>
          <span><strong dir="auto">{row.name||row.title}</strong>
            <small>{section==="links" ? [row.location,hostOf(row.url)].filter(Boolean).join(" · ") :
              section==="tasks" ? [tr(row.done?"완료":"미완료"),row.due].filter(Boolean).join(" · ") : row.section}</small>
          </span>
          {row.favorite && <Star size={14} fill="currentColor"/>}
        </label>)}
      {rows.length>limit && <button onClick={()=>more(limit+40)}>{tr("더보기")} · {rows.length-limit}</button>}
    </div>
    <div className="meeting-filters">
      <small role="status">{capped ? tr("종류별로 40개까지 연결할 수 있습니다.") : tr("연결됨")+" · "+ids.length+" / "+attachmentLimit}</small>
      <button onClick={close}><Check size={14}/>{tr("선택 완료")}</button>
    </div>
  </div>;
}

function LinkedItems({ selected, remove, locked, changeTask, prefs, tasks }) {
  return <div className="meeting-linked">
    {sections.map(key=>selected[key].map(item=>{
      const name=item.name||item.title;
      const Icon=icons[key];
      const visit=e=>{ if(key==="links") recordBookmarkVisit(item.id,e); };
      const blocked=key==="tasks" && !item.done && !!waiting(prefs,item,tasks).length;
      return <div key={key+item.id}>
        {key==="tasks" ? <button type="button" className="meeting-task" aria-pressed={item.done}
          aria-label={name+" "+tr(item.done?"완료 취소":"완료")} disabled={locked||blocked} onClick={()=>changeTask(item)}>
          {item.done?<CheckCircle2 size={16}/>:<Circle size={16}/>}
          <span><strong>{name}</strong><small>{[
            blocked&&tr("선행 작업 대기"),item.due,(prefs.plans[item.id]?.cycle??"once")!=="once"&&tr("반복"),
          ].filter(Boolean).join(" · ")}</small></span>
        </button> : <a target="_blank" rel="noopener noreferrer" onClick={visit} onAuxClick={visit}
          href={key==="links" ? item.url : "?app=wiki&record="+encodeURIComponent(item.id)}>
          <Icon size={15}/><span><strong>{name}</strong>
          <small>{key==="links"?hostOf(item.url):item.section}</small></span><ArrowUpRight size={14}/>
        </a>}
        <button type="button" disabled={locked} title={tr("연결 해제")} aria-label={name+" "+tr("연결 해제")}
          onClick={()=>remove(key,item.id)}><X size={14}/></button>
      </div>;
    }))}
  </div>;
}

export function Meeting({ event, day, close }) {
  const h=useCenter(), d=h.desk;
  const stored=d.prefs.meetings[event.id];
  const [original, base]=useState(()=>meetingDraft(stored));
  const [draft, put]=useState(original);
  const [section, show]=useState("");
  const [message, note]=useState("");
  const [removed, undo]=useState(null);
  const [failed, fail]=useState(false);
  const controls=useRef(null);
  const changed=!equal(original,draft);
  const stale=!equal(original,meetingDraft(stored));
  const locked=d.saving||h.today.write.isPending;
  const wiki=useQuery({
    queryKey:["workspace",h.owner,"wiki"], queryFn:()=>api("workspace/wiki"),
    enabled:section==="documents" || !!draft.documents.length,
  });
  const sources={links:allLinks(h.page), tasks:h.today.tasks, documents:wiki.data?.records||[]};
  const selected=resolveMeeting(draft,sources);
  const place=parsePlace(event.place);
  const attached=sections.reduce((count,key)=>count+draft[key].length,0);
  const unresolved=sections.reduce((count,key)=>count+draft[key].length-selected[key].length,0);
  const end=minuteOf(event.time)+event.minutes;
  const missingInfo=(draft.documents.length && !wiki.isSuccess) || (draft.tasks.length && (h.today.pending || h.today.error));
  function modify(patch) {
    note("");fail(false);undo(null);
    put({...draft,...patch});
  }
  function finish() {
    controls.current?.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    show("");
  }
  async function dismiss(e) {
    e?.preventDefault();
    if (locked) return;
    if (changed && !await ask(tr("저장하지 않은 회의 준비 내용을 버릴까요?"))) return;
    close();
  }
  async function save() {
    if (locked || stale || !changed) return;
    if (await d.put("meetings",event.id,hasPreparation(draft)?draft:null)) close();
    else fail(true);
  }
  async function erase() {
    if (locked || stale || !await ask(tr("회의 메모와 연결 정보를 모두 삭제할까요? 원본 자료와 일정은 유지됩니다."))) return;
    if (await d.put("meetings",event.id,null)) close();
    else fail(true);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(meetingSummary(event,day,draft.notes,selected));
      note(tr("일정, 메모, 할 일과 자료 이름을 복사했습니다."));
    } catch { note(tr("클립보드 권한을 확인하세요.")); }
  }
  async function changeTask(task) {
    try {
      await h.today.write.mutateAsync({method:"PUT",path:"tasks/"+task.id,body:{done:!task.done}});
      note(tr("할 일 목록에 반영했습니다."));
    } catch (error) { note(error.message); }
  }
  function detach(empty) {
    undo(draft);note("");
    put({...draft,...Object.fromEntries(sections.map(key=>[key,empty?[]:selected[key].map(item=>item.id)]))});
  }
  if (h.shield||h.forge?.masked) return null;
  return <Sheet title={event.title+" · "+tr("회의 준비")} close={dismiss} blocked={locked} showIssue={failed&&!stale}>
    <section className="meeting-body" aria-label={tr("회의 준비")}>
      <div className="meeting-info">
        <strong>{day} · {event.time} – {clockAt(end%1440)}{end>=1440 && " +1"}</strong>
        {event.repeat!=="한 번" && <small>{tr("반복 일정 전체에 적용")}</small>}
        {place.text && <small>{place.text}</small>}
        <PlaceLinks links={place.links}/>
      </div>
      <label>{tr("회의 메모")}
        <textarea rows={3} maxLength={4000} disabled={d.saving} value={draft.notes}
          placeholder={tr("논의할 내용이나 결정 사항을 적으세요.")}
          onChange={e=>modify({notes:e.target.value})}/>
      </label>
      <div className="meeting-tabs" ref={controls}>
        {sections.map(key=>{
          const Icon=icons[key];
          return <button key={key} type="button" aria-pressed={section===key} disabled={d.saving}
            onClick={()=>show(section===key?"":key)}>
            <Icon size={15}/><span>{tr(labels[key])} · {draft[key].length}</span>
          </button>;
        })}
      </div>
      {section ? <SourceList key={section} section={section} items={sources[section]} ids={draft[section]}
        update={ids=>modify({[section]:ids})} folders={h.settings.folders} locked={locked} close={finish}
        loading={section==="documents"?wiki.isPending:section==="tasks"&&h.today.pending}
        retry={section==="documents"&&wiki.isError ? ()=>wiki.refetch() :
          section==="tasks"&&h.today.error&&!h.today.tasks.length ? h.today.retry : null}/> :
        <>
          {selected.tasks.length>0 && <small>{tr("할 일 체크는 즉시 반영됩니다.")} · {selected.tasks.filter(t=>t.done).length}/{selected.tasks.length}</small>}
          <LinkedItems selected={selected} locked={locked} changeTask={changeTask} tasks={h.today.tasks} prefs={d.prefs}
            remove={(key,id)=>modify({[key]:draft[key].filter(v=>v!==id)})}/>
          {unresolved>0 && <div className="meeting-filters">
            <small>{tr("확인할 수 없는 연결")} · {unresolved}</small>
            {!missingInfo && <button disabled={locked} onClick={()=>detach(false)}>{tr("없는 연결 정리")}</button>}
          </div>}
        </>}
      {!section && <div className="meeting-filters">
        <button onClick={copy} disabled={locked || unresolved>0}
          title={tr("일정, 메모, 할 일과 자료 이름만 복사합니다.")}><Copy size={14}/>{tr("준비 요약 복사")}</button>
        {removed ? <button disabled={locked} onClick={()=>{put(removed);undo(null);}}><Undo2 size={14}/>{tr("연결 해제 취소")}</button>
          : attached>0 && <button disabled={locked} onClick={()=>detach(true)}>{tr("연결 전체 해제")}</button>}
      </div>}
      {message && <small role="status">{message}</small>}
      {stale ? <div className="meeting-filters" role="alert">
        <small>{tr("다른 화면에서 회의 준비 내용이 바뀌었습니다.")}</small>
        <button disabled={locked} onClick={async()=>{
          if(changed&&!await ask(tr("저장하지 않은 회의 준비 내용을 버릴까요?")))return;
          const next=meetingDraft(stored);base(next);put(next);show("");undo(null);fail(false);note("");
        }}>{tr("최신 내용 불러오기")}</button>
      </div> : failed && !d.issue && <small role="alert">{tr("저장할 수 없습니다. 다시 시도하세요.")}</small>}
      <div className="meeting-footer">
        {stored && <button aria-label={tr("준비 내용 삭제")} title={tr("준비 내용 삭제")} disabled={stale||locked}
          onClick={erase}><Trash2 size={15}/></button>}
        {changed && <small>{tr("미저장")}</small>}
        <button disabled={locked||stale||!changed} onClick={save}>{tr("준비 내용 저장")}</button>
      </div>
    </section>
  </Sheet>;
}
