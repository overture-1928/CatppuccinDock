import {tr} from "../../../shared/lib/locale.js";
import {History,Pin} from "lucide-react"
import {useCenter} from "../../dock/center/useHub"
import {Sheet} from "../../dock/panels/Shared"
const key=h=>"dock:branches:"+h.owner
function list(h){
 try{return JSON.parse(sessionStorage.getItem(key(h))||"[]").filter(b=>typeof b.query==="string")}catch{return []}
}
function write(h,items){
 try{
 sessionStorage.setItem(key(h),JSON.stringify(items))
 h.desk.tray.branches(items.length)
 return true
 }catch{return false}
}
export function keepBranch(h,query,filters,manual=false){
 if(!query?.trim()||h?.forge.masked||!h?.desk?.tray||!manual&&!h.local.value.branches)return
 const tray=h.desk.tray
 const branch={query:query.slice(0,200),filters,tab:h.activeTab,widgets:tray.widgets,links:tray.links,pinned:tray.pinned,
 article:tray.article,at:Date.now()}
 return write(h,[branch,...list(h).filter(b=>b.query!==query)].slice(0,12))
}
export function SaveBranch({query,filters,close}){
 const h=useCenter()
 if(!query||!h?.ready||h.forge.masked)return null
 return <button type="button" aria-label={tr("이전 작업에 보관")} className="query-clear" title="이 탭의 이전 작업에 보관" onClick={()=>{if(keepBranch(h,query,filters,true)){close();h.desk.tray.open({kind:"branches"})}}}><Pin size={14}/>{tr("보관")}</button>
}
export function Recent(){
 const h=useCenter(),t=h.desk.tray
 if(h.forge.masked||!list(h).length)return null
 return <button aria-label={tr("이전 작업")} title={tr("이전 작업")} className="statusbar-widget" onClick={()=>t.open({kind:"branches"})}><History size={15}/></button>
}
export function Branches(){
 const h=useCenter(),t=h.desk.tray,items=list(h)
 function resume(b,article){
 const valid=new Set((h.board.dashboard.data?.widgets||[]).map(w=>w.id))
 const index=h.raw.tabs.findIndex(x=>x.id===b.tab)
 if(index>=0)h.selectTab(index)
 t.resume({...b,widgets:b.widgets.filter(id=>valid.has(id)),links:b.links.filter(id=>h.raw.tabs.some(t=>t.categories.some(c=>c.links.some(l=>l.id===id)))),pinned:valid.has(b.pinned)?b.pinned:null})
 if(article)h.openPage(b.article.id)
 else h.openSearch(b)
 }
 return <Sheet title={tr("이전 작업")} close={t.close}>
 <small>이 탭에서 최대 12개까지 보관합니다. 북마크와 카드 선택, 마지막 보관 문서 위치도 함께 기억합니다.</small>
 <label className="hz-line"><input type="checkbox" checked={!!h.local.value.branches} onChange={e=>h.local.change({branches:e.target.checked})}/>검색에서 기능을 열 때 자동 보관</label>
 {items.map((b,i)=><div key={b.at} className="hz-box">
 <div className="hz-line"><button onClick={()=>resume(b)}>{b.query}</button><small>{tr("선택")} {b.links.length+b.widgets.length}{tr("개")}</small>
 <button onClick={()=>write(h,items.filter((_,j)=>i!==j))}>{tr("지우기")}</button></div>
 {b.article&&<button onClick={()=>resume(b,true)}>문서 이어보기 · {b.article.title}</button>}
 </div>)}
 <button onClick={()=>{write(h,[]);t.close()}}>보관 내역 비우기</button>
 </Sheet>
}

