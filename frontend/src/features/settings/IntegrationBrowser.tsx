import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from "react";
import { connectionLabels as states, useConnections, type Connection } from "./useConnections";
import { WidgetLink } from "../integrations/WidgetLink";
import { ArrowUpRight, CircleAlert, Pin, Search, SlidersHorizontal, X } from "lucide-react";
import { PageSelector } from "../../shared/core/PageSelector";
import { tr } from "../../shared/lib/locale.js";
import { directoryRows, findServices, serviceGroups, serviceGroup } from "../integrations/serviceDirectory.js";
import type { Section } from "./sections";
import "./directory.css";

type Row = {section:Section; rows:Connection[]; issues:number; pinned:boolean; group:{name:string;tone:string}};
export const initialDirectory = {query:"", group:"", scope:"all", page:0, focus:"", status:""};
type State = typeof initialDirectory;
type Props = {
  sections:Section[]; pins:string[]; owner:string; state:State; change:(next:State)=>void;
  select:(id:string, anchor?:string)=>void; pin:(id:string)=>void;
};
export function IntegrationBrowser({sections, pins, owner, state, change, select, pin}:Props) {
  const list=useConnections(owner);
  const byServer=state.scope==="saved"||state.scope==="issues";
  const {query,group,scope}=state;
  const search=useRef<HTMLInputElement>(null), grid=useRef<HTMLDivElement>(null);
  const all:Row[]=directoryRows(sections,list.data||[],pins);
  const found:Row[]=findServices(all,query,scope,group,state.status);
  const serverCount=found.reduce((count,item)=>count+item.rows.length,0);
  const groups=new Set(sections.map(item=>serviceGroup(item.id).name));
  const fields=[...serviceGroups.map(g=>g.name),"기타"].filter(name=>groups.has(name));
  const pageSize=12;
  const total=Math.max(1,Math.ceil(found.length/pageSize));
  const page=Math.min(state.page,total-1);
  const visible=found.slice(pageSize*page,pageSize*(page+1));
  const counts=[
    ["all","전체",all.length],["saved","내 연결",all.reduce((n,row)=>n+row.rows.length,0)],
    ["issues","확인 필요",all.reduce((n,row)=>n+row.issues,0)],["pins","고정",all.filter(row=>row.pinned).length],
  ] as const;
  function filter(next:Partial<State>) { change({...state,focus:"",page:0,...next}); }
  function visit(id:string, anchor?:string) {
    change({...state,focus:id});
    select(id,anchor);
  }
  const restore=useRef(state.focus);
  useLayoutEffect(()=>{
    const id=restore.current;
    if (!id || list.isFetching) return;
    restore.current="";
    const slot=found.findIndex(row=>row.section.id===id);
    if(slot>=0 && Math.floor(slot/pageSize)!==page){
      restore.current=id;
      change({...state,page:Math.floor(slot/pageSize)});
      return;
    }
    const node=grid.current?.querySelector<HTMLButtonElement>('[data-service="'+CSS.escape(id)+'"]');
    (node||search.current)?.focus({preventScroll:true});
    node?.scrollIntoView({block:"nearest"});
  },[list.isFetching,found,page,state,change]);
  function jump(index:number) {
    filter({page:index});
    requestAnimationFrame(()=>{
      const first=grid.current?.querySelector<HTMLButtonElement>("[data-service]");
      first?.focus({preventScroll:true});
      grid.current?.scrollIntoView({block:"start"});
    });
  }
  function keys(e:KeyboardEvent) {
    if(e.nativeEvent.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey)return;
    const field=e.target===search.current;
    if(e.key==="Escape" && query) {e.preventDefault();filter({query:""});search.current?.focus();return;}
    if(field && e.key==="Enter" && visible.length) {
      e.preventDefault();
      const {section,rows}=visible[0];
      visit(section.id, rows.length===1 && (byServer || !!query.trim()) ? "connection-"+rows[0].id : undefined);
      return;
    }
    const buttons=Array.from(grid.current?.querySelectorAll<HTMLButtonElement>("[data-service]")||[]);
    const index=buttons.indexOf(e.target as HTMLButtonElement);
    if(!buttons.length||(!field&&index<0))return;
    if(field && !["ArrowDown","ArrowUp"].includes(e.key))return;
    const stride=buttons.filter(el=>el.parentElement?.offsetTop===buttons[0].parentElement?.offsetTop).length;
    const targets:Record<string,number>={Home:0,End:buttons.length-1,ArrowRight:index+1,ArrowLeft:index-1,
      ArrowDown:field?0:index+stride,ArrowUp:field?buttons.length-1:index-stride};
    if(!Object.hasOwn(targets,e.key))return;
    e.preventDefault();
    const next=targets[e.key];
    if(next<0)search.current?.focus();
    else buttons[Math.min(next,buttons.length-1)]?.focus();
  }
  return <section className="integration-browser" aria-label={tr("서비스 목록")} onKeyDown={keys}>
    <div className="directory-toolbar">
      <div className="directory-search">
        <Search size={18}/><input ref={search} type="search" value={query} maxLength={120} autoComplete="off"
          aria-label={tr("서비스 및 서버 검색")} placeholder={tr("서비스, 서버 이름 또는 초성 검색")}
          onChange={e=>filter({query:e.target.value})}/>
        {query && <button aria-label={tr("검색어 지우기")} onClick={()=>{filter({query:""});search.current?.focus();}}><X size={16}/></button>}
      </div>
      <label className="directory-select"><SlidersHorizontal size={16}/>
        <select value={group} aria-label={tr("서비스 분야")} onChange={e=>filter({group:e.target.value})}>
          <option value="">{tr("모든 분야")}</option>
          {fields.map(name=><option key={name} value={name}>{tr(name)}</option>)}
        </select>
      </label>
    </div>
    <div className="directory-scopes" role="group" aria-label={tr("연결 필터")}>
      {counts.map(([id,label,count])=><button key={id} aria-pressed={scope===id}
        aria-label={tr(label)} onClick={()=>filter({scope:id,status:""})}>{tr(label)}<span>{count}</span></button>)}
    </div>
    {list.isError && <div role="alert" className="form-error">{tr("내 연결 정보를 불러오지 못했습니다.")}
      <button onClick={()=>list.refetch()}>{tr("다시 시도")}</button></div>}
    <div className="directory-caption">
      {scope==="saved" ? <select className="directory-status" value={state.status} aria-label={tr("연결 상태")}
        onChange={event=>filter({status:event.target.value})}>
        <option value="">{tr("모든 상태")}</option>
        {Object.entries(states).map(([value,label])=><option key={value} value={value}>{tr(label)}</option>)}
      </select> : <strong>{tr(group||"전체 분야")}</strong>}
      <span role="status">{list.isPending?tr("불러오는 중"):(byServer?tr("서버")+" "+serverCount:found.length)+tr("개")}</span>
      {(group||query||scope!=="all") && <button onClick={()=>filter(initialDirectory)}>{tr("필터 초기화")} <X size={13}/></button>}
    </div>
    <div ref={grid} className="directory-grid" data-servers={byServer}>
      {visible.map(({section,rows,pinned,group:category})=>{
        const {id,icon:Icon}=section;
        const name=tr(section.name);
        const chosen=rows[0];
        const status=chosen?.state ?? "none";
        return <article key={id} data-state={rows.length?status:"none"}
          style={{"--category-tone":"var(--"+category.tone+",var(--accent))"} as CSSProperties}>
          <button className="directory-open" aria-label={name} data-service={id} onClick={()=>visit(id)}>
            <span className="directory-badge"><Icon size={21}/></span>
            <span><strong title={name}>{name}</strong><small>{tr(category.name)}</small></span>
          </button>
          <button className="directory-pin" aria-label={name+" "+tr("고정")} title={tr(pinned?"고정 해제":"고정")}
            aria-pressed={pinned} onClick={()=>pin(id)}><Pin size={14}/></button>
          {byServer ? rows.map(row=><div className="directory-connection" key={row.id}>
            <button className="directory-server" onClick={()=>visit(id,"connection-"+row.id)} title={row.name}>
              <i data-state={row.state}/><span>{row.name}</span>
              <small>{tr(states[row.state])}</small><ArrowUpRight size={13} aria-hidden/>
            </button>
            {row.state!=="disabled" && <WidgetLink provider={id} id={row.id} name={row.name}/>}
          </div>) : chosen && <button className="directory-server" title={chosen.name}
            onClick={()=>visit(id,"connection-"+chosen.id)}>
            <i data-state={chosen.state}/><span>{chosen.name}</span>
            {rows.length>1 && <b>+{rows.length-1}</b>}
            <small>{tr(states[chosen.state])}</small><ArrowUpRight size={13}/>
          </button>}
        </article>;
      })}
    </div>
    {!list.isPending&&!found.length&&<div className="directory-empty">
      <CircleAlert size={19}/>{tr(query||group||state.status?"일치하는 서비스가 없습니다.":scope==="pins"?"서비스의 핀을 눌러 여기에 고정하세요.":
        scope==="issues"?"확인이 필요한 연결이 없습니다.":"전체에서 서비스를 골라 첫 서버를 연결하세요.")}
      <button className="secondary-button" onClick={()=>filter(initialDirectory)}>{tr("전체 서비스 보기")}</button>
    </div>}
    <PageSelector name={tr("서비스 페이지")} page={page} total={total} jump={jump}
      preview={p=>({start:p*pageSize,count:found.length,
        labels:found.slice(p*pageSize,(p+1)*pageSize).map(row=>tr(row.section.name))})}/>
  </section>;
}
