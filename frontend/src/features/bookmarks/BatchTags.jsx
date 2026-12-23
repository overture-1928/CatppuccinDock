import { useState } from "react";
import { Search } from "lucide-react";
import { tr } from "../../shared/lib/locale";
import { textMatcher } from "../../shared/lib/textMatcher.js";

export function BatchTags({rows,tags,plan,mode,switchMode,value,change,target,rename}) {
  const [filter,search]=useState("");
  const [limit,show]=useState(8);
  const counts=new Map();
  for(const row of rows)for(const tag of new Set(tags[row.id]||[]))counts.set(tag,(counts.get(tag)||0)+1);
  const matches=textMatcher(filter.replace(/^#/,""));
  const list=[...counts].filter(([name])=>matches(name))
    .sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],"ko"));
  const editing=mode==="rename";
  const source=editing?tr("바꿀 태그"):tr("공통 태그");
  function toggle(tag,picked){
    change((picked ? plan.requested.filter(t=>t!==tag) : [...plan.requested,tag]).join(", "));
  }
  return <>
    <div className="batch-modes">
      {[["add","태그 추가"],["remove","태그 해제"],["rename","이름 변경·병합"]].map(([key,label])=>
        <button key={key} type="button" aria-pressed={mode===key} onClick={()=>switchMode(key)}>{tr(label)}</button>)}
    </div>
    <label>{source}<input value={value} maxLength={1280} placeholder={tr("쉼표로 여러 태그 구분")}
      onChange={event=>change(event.target.value)}/></label>
    {(counts.size>8 || filter) && <label className="batch-search"><Search size={15}/>
      <input type="search" value={filter} aria-label={tr("태그 찾기")} placeholder={tr("태그 찾기")+" · "+counts.size}
        onChange={e=>{search(e.target.value);show(8);}}/>
    </label>}
    {counts.size>0 ? <div className="batch-tags">
      {list.slice(0,limit).map(([tag,count])=>{
        const picked=plan.requested.includes(tag);
        return <button type="button" key={tag} aria-pressed={picked} onClick={()=>toggle(tag,picked)}>
          #{tag} · {count}</button>;
      })}
      {!list.length && <small role="status">{tr("검색 결과가 없습니다.")}</small>}
      {list.length>limit && <button className="batch-expand" type="button" onClick={()=>show(limit+24)}>{tr("더보기")} · {list.length-limit}</button>}
    </div> : mode!=="add" && <small role="status">{tr("선택한 북마크에 태그가 없습니다.")}</small>}
    {editing && <label>{tr("새 태그 이름")}
      <input value={target} maxLength={64} onChange={event=>rename(event.target.value)} placeholder={tr("기존 이름을 입력하면 합쳐집니다.")}/>
    </label>}
  </>;
}

export function TagDiff({previous,next}) {
  const removed=previous.filter(tag=>!next.includes(tag));
  if(!removed.length&&!next.length)return null;
  return <small className="batch-diff">
    {removed.map((name,index)=><del key={index+":"+name}>#{name}</del>)}
    {next.map((name,i)=>previous.includes(name)
      ? <span key={i+":"+name}>{i>0?" ":""}#{name}</span>
      : <ins key={i+":"+name}>{i>0?" ":""}#{name}</ins>)}
  </small>;
}
