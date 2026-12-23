import {tr} from "../../../shared/lib/locale.js";
import {useState} from "react"
import {useQuery} from "@tanstack/react-query"
import {useCenter} from "../../dock/center/useHub"
import {api} from "../../../shared/lib/api"
import {files} from "../../studio/lab/vault"
import {Pick} from "../../dock/panels/Shared"
import {downloadText} from "../../bookmarks/collections"
import {appUrl} from "../../../shared/lib/navigation"
import {numbers} from "./reading"
import {useDocument} from "../../operations/services/Services"
import {newKey} from "../../studio/core"
function useSources(h){
 const wiki=useDocument("wiki")
 const local=useQuery({queryKey:["documents",h.owner],queryFn:()=>files(h.owner)})
 const pages=useQuery({queryKey:["dock-pages",h.owner],queryFn:()=>api("hub/pages")})
 const items=[
 ...wiki.records.map(r=>({id:"wiki:"+r.id,name:"위키 · "+r.title,text:r.body,url:new URL(appUrl("?app=wiki&record="+encodeURIComponent(r.id)),location.href).href})),
 ...(pages.data||[]).map(r=>({id:"page:"+r.id,name:"보관 · "+r.title,url:r.url,article:r.id})),
 ...(local.data||[]).flatMap(r=>(r.chapters?.length?r.chapters:[r.text]).map((text,n)=>({id:"file:"+r.id+":"+n,name:r.name+" · "+(n+1)+"쪽",text})).filter(r=>r.text))
 ]
 return {items,wiki}
}
function sourceRows(item){
 return (item.text||"").split("\n").map((body,i)=>({name:item.name,url:item.url,line:i+1,body}))
}
function Paper({item,add,focus}){
 const [filter,search]=useState(""),rows=sourceRows(item)
 const matches=rows.filter(r=>r.body&&r.body.toLowerCase().includes(filter.toLowerCase()))
 return <div className="hz-box">
 <strong>{item.name}</strong>
 <input placeholder="문서 안에서 찾기" value={filter} onChange={e=>search(e.target.value)}/>
 <div style={{maxHeight:245,overflow:"auto"}}>
 {matches.slice(0,400).map(r=><p key={r.line} draggable onDragStart={e=>{
 e.dataTransfer.setData("application/x-dock-reference",JSON.stringify({...r,id:item.id}));e.dataTransfer.effectAllowed="copy"
 }}><button onClick={()=>add(r)}>{tr("인용")} {r.line}{tr("행")}</button> {focus===r.line?<mark>{r.body}</mark>:r.body}</p>)}
 {matches.length>400&&<small>위 검색으로 범위를 좁혀 주세요.</small>}
 </div></div>
}
function Conflict({list,add}){
 const [query,search]=useState("")
 const results=list.flatMap(item=>{const lines=sourceRows(item);return numbers(item.text||"").map(v=>({...v,item,source:lines[v.line-1]}))})
 const filtered=results.filter(r=>r.source?.body.includes(query))
 const mismatches=filtered.filter(r=>filtered.some(v=>r.item.id!==v.item.id&&r.unit===v.unit&&r.value!==v.value))
 return <details className="hz-box"><summary>문서 간 수치 불일치 · {mismatches.length}개 후보</summary>
 <small>같은 대상을 다룬 자료를 고르고 항목명을 입력하세요. 날짜·비용·저장 용량을 단위별로 비교합니다. 원문 확인 후 기준을 노트에 넣으세요.</small>
 <input placeholder="같은 항목 필터 · 예를 들어 백업 용량" value={query} onChange={e=>search(e.target.value)}/>
 {mismatches.slice(0,60).map((r,i)=><div className="hz-box" key={i}>
 <strong>{r.item.name} · {r.line}{tr("행 ·")} {r.value} {r.unit}</strong>
 <span>{r.source.body.slice(0,320)}</span>
 <button onClick={()=>add({...r.source,body:"기준 "+r.v+" · "+r.source.body})}>이 값을 기준으로 인용</button>
 </div>)}
 </details>
}
export function Research(){
 const h=useCenter(),{items,wiki}=useSources(h)
 const [ids,choose]=useState([]),[title,name]=useState("조사 노트"),[value,write]=useState(""),[refs,cite]=useState([])
 const articles=ids.map(id=>items.find(i=>i.id===id)?.article).filter(Boolean)
 const q=useQuery({queryKey:["research",h.owner,articles],queryFn:()=>Promise.all(articles.map(async id=>({id,text:(await api("hub/pages/"+id)).text}))),enabled:!!articles.length})
 const list=ids.map(id=>items.find(v=>v.id===id)).filter(Boolean).map(v=>v.article?{...v,text:q.data?.find(a=>a.id===v.article)?.text}:v)
 function add(row){
 if(!row)return
 const i=refs.length+1
 cite([...refs,{...row,body:row.body.slice(0,3000)}])
 write(value+(value?"\n":"")+row.body.slice(0,3000)+" ["+i+"]\n")
 }
 const output=value+"\n\n"+refs.map((r,i)=>"["+(i+1)+"] "+r.name+" · "+r.line+"행 "+(r.url||"")).join("\n")
 return <div className="dk-body">
 <small>세 자료까지 선택하고 필요한 문단을 노트로 드래그하거나 행 번호를 누르세요. 저장하거나 내보내기 전에는 이 창에만 남습니다.</small>
 {[0,1,2].map(i=><Pick key={i} label={"참고 자료 "+(i+1)} value={ids[i]||""} set={id=>{const next=[...ids];next[i]=id;choose(next)}} items={items.filter(v=>!ids.includes(v.id)||ids[i]===v.id)} empty="자료 선택"/>)}
 {q.error&&<small role="alert">{q.error.message}</small>}
 <div className="hz-papers">{list.map(r=><Paper key={r.id} item={r} add={add}/>)}</div>
 {list.length>1&&<Conflict list={list} add={add}/>}
 <input aria-label="조사 노트 제목" value={title} onChange={e=>name(e.target.value)} maxLength={160}/>
 <textarea aria-label="조사 노트" value={value} rows={9} onChange={e=>write(e.target.value)}
 onDragOver={e=>e.preventDefault()} onDrop={e=>{
 const data=e.dataTransfer.getData("application/x-dock-reference")
 if(!data)return
 e.preventDefault()
 try{
 const {id,line}=JSON.parse(data)
 const item=list.find(t=>t.id===id)
 if(item)add(sourceRows(item)[line-1])
 }catch{ /* 외부 형식은 무시 */ }
 }}/>
 <small>인용 출처 {refs.length}{tr("개 ·")} {output.length}자</small>
 {refs.map((r,i)=><small key={i}>[{i+1}] {r.name} · {r.line}{tr("행")}</small>)}
 <div className="hz-line">
 <button disabled={!value} onClick={()=>downloadText("# "+title+"\n\n"+output,"text/markdown","research.md")}>출처 포함 내보내기</button>
 <button disabled={!value||!title.trim()||output.length>50000||!wiki.data} onClick={()=>h.perform(()=>wiki.save([{title,section:"조사",body:output,id:newKey()},...wiki.records]))}>위키에 조사 노트 저장</button>
 </div></div>
}

