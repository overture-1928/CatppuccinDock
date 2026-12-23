import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import {useEffect,useRef,useState} from "react"
import {useQuery,useQueryClient} from "@tanstack/react-query"
import {useCenter,write} from "../../dock/center/useHub"
import {api} from "../../../shared/lib/api"
import {newKey} from "../../studio/core"
import {files} from "../../studio/lab/vault"
import {stamp} from "../../dock/panels/logic"
import {bounds,wordsOf} from "./reading"
import {SkipForward,SkipBack,Pause,Play,Volume2} from "lucide-react"
const colors={노랑:"#f9e2af",보라:"#cba6f7",초록:"#a6e3a1",파랑:"#89b4fa"}
export function useStudy(){
 const h=useCenter(),client=useQueryClient(),key=["study",h.owner]
 const q=useQuery({queryKey:key,queryFn:()=>api("hub/study"),staleTime:30000})
 async function update(kind,id,value){
 if(!q.data)return false
 const rows={...q.data[kind]}
 if(!value)delete rows[id];else rows[id]=value
 return h.perform(async()=>{
 try{client.setQueryData(key,await write("study",{...q.data,[kind]:rows},"PUT"))}
 catch(e){await q.refetch();throw e}
 })
 }
 return {q,update,quotes:Object.entries(q.data?.quotes||{}),reviews:Object.entries(q.data?.reviews||{})}
}
export function returnTo(h,row,query=""){
 h.desk.tray.locate({...row,query})
 if(row.source==="file"){
 h.desk.setBook({id:row.id})
 h.forge.setJump({panel:"자료",section:"파일 · 사진 앨범 · 전자책 · OCR"})
 h.setPanel("자료")
 }else if(row.source==="article")h.openPage(row.id)
 else h.openTool(row.source)
}
function showQueue(h){
 h.forge.setJump({panel:"자료",section:"읽기 대기열과 문장 복습"})
 h.setPanel("자료")
}
export function SpeechBar(){
 const h=useCenter(),s=h.speech
 if(!s?.list.length||h.forge.masked)return null
 return <div className="hz-tray" aria-label={tr("읽어주기 제어")} role="group">
 <button onClick={()=>showQueue(h)} title={s.list[0].title} aria-label={tr("읽기 대기열")}><Volume2 size={14}/>{s.index+1}/{s.parts.length}</button>
 <button aria-label={tr("이전 문단")} onClick={()=>s.move(-1)}><SkipBack size={13}/></button>
 <button disabled={!s.available} onClick={()=>s.play(!s.playing)} aria-label={tr(s.playing?"읽기 일시정지":"이어 듣기")}>{s.playing?<Pause size={15}/>:<Play size={15}/>}</button>
 <button aria-label={tr("다음 문단")} onClick={()=>s.move(1)}><SkipForward size={13}/></button>
 <select aria-label={tr("읽기 속도")} value={s.speed} onChange={e=>s.update({speed:+e.target.value})}>{[.75,1,1.25,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}</select>
 </div>
}
function chunks(text,marks,chosen){
 let last=0
 const parts=[]
 for(const {range,key,row} of marks.filter(m=>m.range).sort((a,b)=>a.range.start-b.range.start)){
 if(range.start<last)continue
 parts.push(text.slice(last,range.start))
 parts.push(<mark key={key} style={{background:colors[row.color],color:"#151522"}} data-current={chosen===key} title={row.note}>{row.quote}</mark>)
 last=range.end
 }
 return [...parts,text.slice(last)]
}
export function TextStudy({id,source,title,text,page=1}){
 const h=useCenter(),s=h.speech,{q,quotes,reviews,update}=useStudy(),root=useRef()
 const [draft,edit]=useState(),[error,fail]=useState(""),[chosen,pick]=useState("")
 const context={id,source,title:title.slice(0,300),page}
 const focus=h.desk.tray.focus
 const marks=quotes.filter(([,r])=>r.id===id&&r.source===source&&r.page===page).map(([key,row])=>({key,row,range:bounds(text,row)}))
 const review=reviews.find(([,r])=>r.id===id&&r.source===source)
 useEffect(()=>{
 if(!q.data||focus?.id!==id||focus?.page!==page||!focus?.key)return
 pick(focus.key)
 },[focus?.key,page,id,!!q.data])
 useEffect(()=>{
 if(!chosen)return
 const mark=root.current?.querySelector('mark[data-current=true]')
 mark?.scrollIntoView({block:"center"})
 },[chosen,text])
 function selectText(){
 const selection=window.getSelection(),quote=selection?.toString().trim()
 if(!quote||!selection.rangeCount||!root.current.contains(selection.getRangeAt(0).commonAncestorContainer)||quote.length>1500){
 fail("아래 본문에서 1~1,500자의 문장을 선택하세요.");return
 }
 const range=selection.getRangeAt(0).cloneRange()
 range.selectNodeContents(root.current)
 const selected=selection.getRangeAt(0)
 range.setEnd(selected.startContainer,selected.startOffset)
 const start=text.indexOf(quote,range.toString().length)
 if(start<0){fail("선택한 문장을 원문에서 다시 확인하세요.");return}
 const end=start+quote.length
 if(marks.some(({range:r})=>r&&r.start<end&&r.end>start)){fail("이미 표시된 문장이 있습니다. 아래 목록에서 편집하세요.");return}
 fail("")
 edit({row:{...context,start,quote,before:text.slice(Math.max(0,start-70),start),after:text.slice(end,end+70),color:"노랑",note:"",at:Math.floor(Date.now()/1000)}})
 }
 return <div className="dk-body">
 <div className="hz-line">
 <button disabled={!q.data} onMouseDown={e=>e.preventDefault()} onClick={selectText}>선택 문장 표시</button>
 <button onClick={()=>s.add(title,text)}>{tr("읽기 대기열에 추가")}</button>
 <button onClick={()=>showQueue(h)}>대기열 {s.list.length}{tr("편")}</button>
 </div>
 {(error||q.error||s.error)&&<small role="alert">{error||q.error?.message||s.error}</small>}
 <pre ref={root} className="fg-reading hz-reading">{chunks(text,marks,chosen)}</pre>
 {draft&&<form className="hz-box" onSubmit={async e=>{
 e.preventDefault();const key=draft.key||newKey()
 if(await update("quotes",key,draft.row)){edit(null);pick(key)}
 }}>
 <strong>{draft.row.quote}</strong><small>선택한 문장과 인접 문맥, 메모를 계정에 저장합니다.</small>
 <select aria-label="표시 색" value={draft.row.color} onChange={e=>edit({...draft,row:{...draft.row,color:e.target.value}})}>{Object.keys(colors).map(c=><option key={c}>{c}</option>)}</select>
 <label>문장 메모<input maxLength={500} value={draft.row.note} onChange={e=>edit({...draft,row:{...draft.row,note:e.target.value}})}/></label>
 <div className="hz-line"><button>표시 저장</button><button type="button" onClick={()=>edit(null)}>{tr("취소")}</button></div>
 </form>}
 {marks.map(({key,row,range})=><div className="hz-box" key={key}>
 <span style={{color:colors[row.color]}}>{range?"":"원문에서 찾을 수 없음 · "}{row.quote}</span>
 {row.note&&<small>{row.note}</small>}
 <div className="hz-line">
 <button onClick={()=>{pick(key);root.current?.querySelectorAll("mark").forEach(el=>{if(el.textContent===row.quote)el.scrollIntoView({block:"nearest"})})}}>위치 보기</button>
 <button onClick={()=>edit({key,row})}>메모 편집</button>
 <button onClick={()=>update("quotes",key,{...row,prompt:row.prompt?"":row.note||"이 위치의 문장을 떠올려 보세요."})}>{row.prompt?"복습에서 빼기":"복습 카드 만들기"}</button>
 <button onClick={()=>update("quotes",key,null)}>표시 삭제</button></div>
 </div>)}
 {q.data&&<ReviewForm entry={review} context={context} update={update}/>}
 </div>
}


function ReviewForm({entry,context,update}){
 const h=useCenter(),[id,r]=entry||[]
 return <details className="hz-box"><summary>{r?(r.due<=h.date?"검토 필요":"검토 예정")+" · "+r.due:"문서 검토일 지정"}</summary>
 <form onSubmit={async e=>{
 e.preventDefault();const el=e.currentTarget,data=new FormData(el),result=data.get("result").trim()
 const history=[...(r?.history||[])]
 if(result)history.unshift({at:Math.floor(Date.now()/1000),result})
 if(await update("reviews",id||newKey(),{...context,assignee:data.get("owner"),due:data.get("due"),history:history.slice(0,50)}))el.elements.result.value=""
 }}>
 <label>문서 담당자<input name="owner" maxLength={80} required defaultValue={r?.assignee}/></label>
 <label>다음 검토일<DateField type="date" name="due" required defaultValue={r?.due}/></label>
 <label>검토 결과<input name="result" maxLength={400}/></label>
 <button>검토 기록 저장</button>
 </form>
 {r&&<><button onClick={()=>update("reviews",id,null)}>검토 관리 해제</button>
 {r.history.map((v,i)=><small key={i}>{stamp(v.at)} · {v.result}</small>)}</>}
 </details>
}
export function StudyHits({term,close}){
 const h=useCenter(),{quotes,reviews}=useStudy(),q=term.trim().toLocaleLowerCase()
 const docs=useQuery({queryKey:["documents",h.owner],queryFn:()=>files(h.owner),enabled:!!q&&!h.forge.masked,staleTime:30000})
 if(!q||h.forge.masked)return null
 const rows=[...quotes,...reviews].filter(([,v])=>wordsOf(v).includes(q)).slice(0,6)
 for(const item of docs.data||[]){
 const page=Object.keys(item.scans||{}).find(k=>item.scans[k].text.toLocaleLowerCase().includes(q))
 if(page)rows.push([item.id,{source:"file",id:item.id,page:+page,title:item.name,quote:"이미지 인식 영역",ocr:true}])
 if(rows.length>=10)break
 }
 return rows.map(([key,row])=><button type="button" key={key} className="portal-search-row" onClick={()=>{close();returnTo(h,{...row,key},row.ocr?term:"")}}>
 <span><strong>{reviews.some(([,d])=>d.id===row.id&&d.due<=h.date)?"검토 필요 · ":""}{row.title} · {row.page}{tr("쪽")}</strong>
 <small>{row.quote?.slice(0,100)||row.assignee+" · "+row.due} {row.note}</small></span>
 </button>)
}
export function Study(){
 const h=useCenter(),{quotes,reviews,update,q}=useStudy(),s=h.speech
 const [value,change]=useState("")
 const due=reviews.slice().sort((a,b)=>a[1].due.localeCompare(b[1].due))
 return <div className="dk-body">
 <strong>이 기기의 읽기 대기열 · {s.list.length}{tr("편")}</strong>
 <small>기기의 음성 합성을 사용합니다. 음성 제공자에 따라 문장이 전송될 수 있습니다. 재생 중인 문장부터 다시 시작합니다.</small>
 {!s.available&&<small>이 브라우저는 음성 합성을 지원하지 않습니다.</small>}
 <SpeechBar/>
 {s.parts[s.index]&&<p>{s.parts[s.index].body}</p>}
 {s.list.map((v,i)=><div className="hz-line" key={i}><span>{v.title}</span><button onClick={()=>s.remove(i)}>대기열에서 빼기</button></div>)}
 <textarea value={value} placeholder="메모나 문서 내용 붙여넣기" onChange={e=>change(e.target.value)} maxLength={50000}/>
 <button disabled={!value.trim()} onClick={()=>{s.add(value.trim().slice(0,24),value);change("")}}>메모 읽기 예약</button>
 {Object.entries(h.extra.notes||{}).filter(([,v])=>typeof v==="string").map(([id,v])=><button key={id} onClick={()=>s.add("북마크 메모",v)}>메모 추가 · {v.slice(0,30)}</button>)}
 {(s.error||q.error)&&<small role="alert">{s.error||q.error.message}</small>}
 <strong>문서 검토 · {due.length}{tr("개")}</strong>
 {due.map(([key,r])=><button key={key} onClick={()=>returnTo(h,r)}>{r.due<=h.date?"검토 필요 · ":""}{r.title} · {r.assignee} · {r.due}</button>)}
 <strong>복습과 인용문</strong>
 {quotes.sort((a,b)=>Number(b[1].last==="retry")-Number(a[1].last==="retry")).map(([key,r])=><details className="hz-box" key={key}>
 <summary>{r.last==="retry"?"다시 복습 · ":r.last==="known"?"완료 · ":""}{r.title} · {r.prompt||r.quote.slice(0,40)}</summary>
 {r.prompt&&<p>{r.before} ☐ {r.after}</p>}
 <details><summary>원문 확인</summary><p>{r.quote}</p></details>
 <div className="hz-line"><button onClick={()=>returnTo(h,{...r,key})}>원문 위치로</button>
 {r.prompt&&<><button onClick={()=>update("quotes",key,{...r,last:"known"})}>기억함</button>
 <button onClick={async()=>{if(await update("quotes",key,{...r,last:"retry"}))returnTo(h,{...r,key})}}>틀림 · 원문으로</button></>}
 <button onClick={()=>update("quotes",key,null)}>인용 삭제</button></div>
 </details>)}
 </div>
}

