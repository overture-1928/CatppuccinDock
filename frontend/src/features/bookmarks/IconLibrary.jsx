import { Fragment, useEffect, useRef, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { api } from "../../shared/lib/api.js";
import { icons } from "../../shared/lib/icons.js";
import { tr } from "../../shared/lib/locale.js";
import { PageSelector } from "../../shared/core/PageSelector";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";

const pageSize = 48;
const local = [...new Set(["world",...Object.keys(icons)])].sort();
const labels = {tabler:"Tabler", "simple-icons":"브랜드", mdi:"MDI", local:"기본"};
const groupTitle = set => tr(labels[set.id]??set.name);
const caption = name => name.split(":").pop();

export default function IconLibrary({hidden, value, color, searchTerm, choose}) {
  const input = useRef(null);
  const grid = useRef(null);
  const [query, search] = useState("");
  const [composing, compose] = useState(false);
  const [term, setTerm] = useState("");
  const [selected, select] = useState("");
  const [page, jump] = useState(0);
  const [pointed, point] = useState("");
  const pending = composing || query.trim()!==term;
  const directory = useQuery({
    queryKey:["icon-collections"], queryFn:({signal})=>api("icons/collections",{signal}),
    staleTime:Infinity, enabled:!hidden,
  });
  const sources = directory.data ?? [];
  useEffect(()=>{
    if(composing)return;
    const next=query.trim();
    const timer=setTimeout(()=>setTerm(next),next ? 120 : 0);
    return ()=>clearTimeout(timer);
  },[query,composing]);

  // Fetch counts and the first 48 names per set. Only displayed choices load SVGs.
  const searches = useQueries({queries:sources.map(({id})=>({
    queryKey:["icon-names",id,term],
    queryFn:({signal})=>api("icons?"+new URLSearchParams({collection:id,q:term}),{signal}),
    enabled:!hidden && !pending, staleTime:60000, gcTime:60000,
  }))});
  const words = term.toLowerCase().split(/\s+/);
  const builtIn = local.filter(name=>words.every(word=>name.toLowerCase().includes(word)));
  const sets = [...sources.map((source,i)=>({...source,...searches[i]})),
    {id:"local",data:{icons:builtIn,total:builtIn.length}}];
  const exact = term && sets.find(set=>set.data?.icons.some(name=>caption(name)===term.toLowerCase()));
  const active = sets.find(set=>set.id===selected) || exact || sets.find(set=>set.data?.total) || sets[0];
  const combined = !!query.trim() && !selected;
  const waiting = pending || directory.isPending || (!selected && searches.some(result=>result.isPending));
  const remotePage = useQuery({
    queryKey:["icon-page",active.id,term,page],
    queryFn:({signal})=>api("icons?"+new URLSearchParams({collection:active.id,q:term,offset:String(page*pageSize)}),{signal}),
    enabled:!hidden && !waiting && active.id!=="local" && page>0, staleTime:60000, gcTime:60000,
  });
  const source = page && active.id!=="local" ? remotePage : active;
  const busy = waiting || source.isPending;
  const results = sets.filter(set=>set.data?.total);
  // The combined search uses only the first batch from each source.
  const limit = results.length>1 ? 7 : pageSize;
  const groups = busy ? [] : combined
    ? [active,...results.filter(set=>set.id!==active.id)].filter(set=>set.data?.total)
        .map(set=>({set,icons:set.data.icons.slice(0,limit)}))
    : [{set:active,icons:active.id==="local" ? builtIn.slice(page*pageSize,(page+1)*pageSize) : source.data?.icons??[]}];
  const names = groups.flatMap(group=>group.icons);
  const count = combined ? 0 : active.data?.total??0;
  const total = results.reduce((sum,set)=>sum+set.data.total,0);
  const error = directory.isError || source.isError || searches.some(set=>set.isError);
  const example = names.includes(pointed) ? pointed : value || "world";
  const sampleSet = sets.find(set=>example.startsWith(set.id+":"));
  const title = (searchTerm || "").trim().slice(0,80);
  function change(text){
    search(text);
    select("");
    jump(0);
    point("");
  }
  function filter(id){
    select(id);
    jump(0);
    point("");
    if(matchMedia("(pointer:fine)").matches)input.current.focus({preventScroll:true});
  }
  function changePage(index){
    select(active.id);
    point("");
    jump(index);
  }
  useEffect(()=>{if(grid.current)grid.current.scrollTop=0;},[active.id,selected,term,page]);
  function navigate(event) {
    if(event.nativeEvent.isComposing || composing || event.keyCode===229 || event.defaultPrevented ||
      event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)return;
    const fromInput = event.target===input.current;
    const key = event.key;
    if(fromInput && key==="Enter"){
      event.preventDefault();
      if(names.length)grid.current.querySelector(".icon-choice")?.focus();
      return;
    }
    if(fromInput && !["ArrowDown","ArrowUp","PageUp","PageDown"].includes(key))return;
    if(!fromInput && !grid.current?.contains(event.target))return;
    if(!names.length)return;
    if(!combined && (key==="PageUp"||key==="PageDown")){
      event.preventDefault();
      const next=page+(key==="PageUp"?-1:1);
      if(next>=0 && next*pageSize<count){
        input.current.focus({preventScroll:true});
        changePage(next);
      }
      return;
    }
    const cells=Array.from(grid.current.querySelectorAll(".icon-choice"));
    if(fromInput){
      event.preventDefault();
      cells[key==="ArrowDown"?0:cells.length-1]?.focus();
      return;
    }
    const index=cells.indexOf(event.target);
    if(index<0 || !["ArrowUp","ArrowDown","ArrowRight","ArrowLeft","Home","End"].includes(key))return;
    event.preventDefault();
    if(key==="ArrowUp" || key==="ArrowDown"){
      // Collection breaks and partial rows mean the next row can have fewer cells.
      const step=key==="ArrowUp"?-1:1;
      const {offsetTop,offsetLeft}=event.target;
      let i=index+step;
      while(cells[i]?.offsetTop===offsetTop)i+=step;
      if(!cells[i]){
        if(step<0)input.current.focus();
        return;
      }
      const row=cells.filter(cell=>cell.offsetTop===cells[i].offsetTop);
      row.reduce((a,b)=>Math.abs(a.offsetLeft-offsetLeft)<=Math.abs(b.offsetLeft-offsetLeft)?a:b).focus();
      return;
    }
    const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:cells.length-1}[key];
    cells[Math.max(0,Math.min(next,cells.length-1))].focus();
  }
  return <div className="icon-library" hidden={hidden} onKeyDown={navigate}>
    <div className="icon-query">
      <Search size={17}/>
      <input ref={input} aria-label={tr("아이콘 검색")} type="search" autoComplete="off" spellCheck={false}
        value={query} placeholder={tr("서버, 도커, GitHub…")} maxLength={80}
        onCompositionStart={()=>compose(true)} onCompositionEnd={e=>{compose(false);change(e.currentTarget.value);}}
        onChange={e=>change(e.currentTarget.value)}/>
      {query ? <button type="button" aria-label={tr("검색어 지우기")} onClick={()=>{change("");input.current.focus();}}><X size={16}/></button>
        : title && <button type="button" title={title} onClick={()=>{change(title);input.current.focus();}}>{tr("이름으로 찾기")}</button>}
    </div>
    <div className="icon-sources" role="group" aria-label={tr("아이콘 컬렉션")}>
      {query.trim() && <button type="button" aria-pressed={combined} onClick={()=>filter("")}>
        {tr("전체")}<small>{waiting?"…":total.toLocaleString()}</small>
      </button>}
      {sets.map(set=><button key={set.id} type="button" title={set.name}
        aria-pressed={!combined && set.id===active.id} onClick={()=>filter(set.id)}>
        {groupTitle(set)}<small>{pending||set.isPending?"…":set.isError?"!":set.data.total.toLocaleString()}</small>
      </button>)}
    </div>
    {error && <div role="alert" className="icon-retry">{tr("일부 아이콘을 불러오지 못했습니다.")}
      <button type="button" onClick={()=>{
        for(const result of [directory,...searches,remotePage])if(result.isError)void result.refetch();
      }}>{tr("다시 시도")}</button>
    </div>}
    <div className="icon-picker-grid" ref={grid} aria-busy={!!busy} onMouseLeave={()=>point("")}>
      {groups.map(({set,icons})=><Fragment key={set.id}>
        {combined && <div className="icon-group">
          <strong>{groupTitle(set)}</strong>
          {set.license && <a href={set.license.url} target="_blank" rel="noopener noreferrer">{set.license.title}</a>}
          {icons.length<set.data.total && <button type="button" onClick={()=>filter(set.id)}>
            {tr("모두 보기")} · {set.data.total.toLocaleString()}
          </button>}
        </div>}
        {icons.map(name=><button key={name} type="button" className="icon-choice" aria-pressed={name===value}
        aria-label={tr("아이콘")+" "+name} title={caption(name)} tabIndex={name===(names.includes(value)?value:names[0])?0:-1}
        onFocus={()=>point(name)} onMouseEnter={()=>point(name)} onClick={()=>choose(name)}>
        <BookmarkIcon name={name} style={{color}}/><small>{caption(name)}</small>
        </button>)}
      </Fragment>)}
      {!names.length && <p role="status">{tr(busy?"검색 중…":"일치하는 아이콘이 없습니다.")}</p>}
    </div>
    <div className="icon-library-foot">
      <div className="icon-sample"><BookmarkIcon name={example} style={{color}}/>
        <span><strong title={example}>{example.startsWith("upload:")?tr("업로드한 아이콘"):caption(example)}</strong>
          {!combined && active.license ? <small>Iconify · <a href={active.license.url} target="_blank" rel="noopener noreferrer">{active.license.title}</a></small>
            : sampleSet && <small>{groupTitle(sampleSet)}</small>}
        </span>
      </div>
      {combined && <small className="icon-key-hint">{tr("방향키로 이동 · Enter로 선택")}</small>}
      <PageSelector name={tr("아이콘 페이지")} page={page} total={Math.ceil(count/pageSize)} jump={changePage}
        preview={n=>({start:n*pageSize,count,length:Math.min(pageSize,count-n*pageSize),labels:n===page?names.slice(0,3).map(caption):[]})}/>
    </div>
  </div>;
}
