import {tr} from "../../../shared/lib/locale.js";
import {useState} from "react"
import {useQuery} from "@tanstack/react-query"
import {useCenter} from "../../dock/center/useHub"
import {newKey} from "../../studio/core"
import {api} from "../../../shared/lib/api"
import {compareFolder} from "../../workspace/transfer/transfer"
import {stamp} from "../../dock/panels/logic"
export function Folder({account}){
 const h=useCenter(),[rows,set]=useState([]),[checked,pick]=useState([])
 const q=useQuery({queryKey:["pending",h.owner],queryFn:()=>api("hub/transfers"),refetchInterval:30000})
 function enqueue(data){h.forge.media.update(old=>[...old,...data.map(r=>({...r,id:newKey(),status:"대기"}))])}
 function compare(e){
 const selected=Array.from(e.target.files)
 e.target.value=""
 if(!selected.length)return
 pick([]);set([])
 h.perform(async()=>{
 if(selected.length>500)throw Error("한 번에 파일 500개까지 비교할 수 있습니다.")
 const latest=await account.refetch()
 if(!latest.data||latest.error)throw Error("계정 보관함을 새로고침해 주세요.")
 set(await compareFolder(selected,latest.data))
 },"")
 }
 function transfer(up){
 enqueue(rows.filter((r,i)=>checked.includes(i)&&(up?r.file:r.server)).map(({file,server})=>up?{upload:true,file,name:file.name,album:(file.webkitRelativePath?.split("/").at(-2)||server?.album||"기본").slice(0,80)}:{remote:server.id,name:server.name,album:server.album}))
 pick([])
 }
 return <>
 {q.data?.map(r=><div className="hz-box" key={r.id}>
 <strong>미완료 · {r.name} · {r.parts.length}/{Math.ceil(r.size/r.chunk)}조각</strong>
 <small>{tr("최근")} {stamp(r.at)} · 같은 파일을 선택하면 받은 조각을 건너뜁니다. 7일 뒤 다음 업로드 때 정리됩니다.</small>
 <label>이어서 전송<input type="file" onChange={e=>{
 const file=e.target.files[0]
 if(!file)return
 if(file.name!==r.name||file.size!==r.size){e.target.setCustomValidity("처음 선택한 원본을 골라 주세요.");e.target.reportValidity();return}
 e.target.setCustomValidity("")
 enqueue([{name:r.name,album:r.album,file,upload:true,expected:r.digest}])
 }}/></label>
 <button onClick={()=>h.perform(async()=>{await api("hub/transfers/"+r.id,{method:"DELETE"});await q.refetch()})}>미완료 전송 폐기</button>
 </div>)}
 <details className="hz-box">
 <summary>기기 폴더와 계정 파일 비교</summary>
 <small>파일 이름과 크기, SHA-256을 확인합니다. 원본 폴더를 변경하지 않습니다. 전송하면 선택한 쪽에 별도 사본을 만듭니다.</small>
 <label>비교할 폴더<input type="file" webkitdirectory="" multiple onChange={compare}/></label>
 <label>여러 파일로 비교<input type="file" multiple onChange={compare}/></label>
 {rows.map((r,i)=><label className="hz-line" key={i}><input type="checkbox" checked={checked.includes(i)} disabled={r.state==="일치"} onChange={()=>pick(checked.includes(i)?checked.filter(n=>n!==i):[...checked,i])}/>{r.name} · {r.state}</label>)}
 <div className="hz-line">
 <button disabled={!checked.some(i=>rows[i]?.file)} onClick={()=>transfer(true)}>선택 파일을 계정에 복사</button>
 <button disabled={!checked.some(i=>rows[i]?.server)} onClick={()=>transfer(false)}>선택 파일을 기기 보관함에 복사</button>
 </div>
 </details>
 </>
}

