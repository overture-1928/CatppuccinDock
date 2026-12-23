import {tr} from "../../../shared/lib/locale.js";
import {useState} from "react"
import {useCenter} from "../../dock/center/useHub"
import {api} from "../../../shared/lib/api"
import {newKey} from "../../studio/core"
import {locateWords,segments} from "../research/reading"

export function Paper({scan,query=""}){
 const [value,search]=useState(query)
 if(!scan)return null
 const hits=locateWords(scan,value)
 return <div className="hz-box">
 <label>인식 영역 검색<input type="search" value={value} onChange={e=>search(e.target.value)}/></label>
 <small>일치하는 단어 영역 {hits.length}개 · 최대 100개 문구</small>
 <div style={{position:"relative",alignSelf:"center",width:"100%"}}>
 <img style={{display:"block",width:"100%"}} src={"data:image/jpeg;base64,"+scan.preview} alt="문자 인식 원본"/>
 {hits.map(([i,j,x,y,w,h])=><mark key={i} className="hz-highlight" title={scan.text.slice(i,j)} style={{position:"absolute",background:"#ffd85866",border:"1px solid #c97a10",left:x*100+"%",top:y*100+"%",width:w*100+"%",height:h*100+"%"}}/>)}
 </div>
 </div>
}
export function Split({item,chapters,put}){
 const h=useCenter()
 const [cuts,edit]=useState(()=>segments(chapters)),[done,set]=useState([])
 async function split(){
 const result=await api("hub/forge/read/split?starts="+cuts.map(c=>c.index).join(","),{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:item.file})
 const names=[]
 for(const [i,b64] of result.chunks.entries()){
 const name=cuts[i].name.slice(0,120)+".pdf"
 const file=new File([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))],name,{type:"application/pdf"})
 await put({id:newKey(),file,name,at:Date.now(),album:item.album,source:item.name,text:chapters.slice(cuts[i].index-1,cuts[i+1]?cuts[i+1].index-1:chapters.length).join("\n")})
 names.push(name);set([...names])
 }
 }
 return <details className="hz-box">
 <summary>스캔 묶음 분류 · {chapters.length}{tr("쪽")}</summary>
 <small>문서 첫머리와 빈 페이지를 이용한 후보입니다. 이미지 문서는 OCR 결과를 확인하세요. 각 문서의 첫 페이지를 선택하세요. 원본을 보존하고 이 기기에 최대 30개로 나눠 저장합니다.</small>
 <div style={{maxHeight:320,overflow:"auto"}}>{chapters.map((text,i)=>{
 const c=cuts.find(c=>c.index===i+1)
 return <div className="hz-line" key={i}>
 <label className="hz-line"><input type="checkbox" checked={!!c} disabled={i===0||!c&&cuts.length===30} onChange={()=>edit(c?cuts.filter(t=>t!==c):[...cuts,{index:i+1,name:"문서 "+(i+1)}].sort((a,b)=>a.index-b.index))}/>{i+1}{tr("쪽 ·")} {text.trim().slice(0,46)||"텍스트 없음"}</label>
 {c&&<input aria-label={i+1+"쪽부터 파일 이름"} value={c.name} maxLength={120} onChange={e=>edit(cuts.map(t=>t===c?{...c,name:e.target.value}:t))}/>}
 </div>
 })}</div>
 <button disabled={cuts.length<2||cuts.some(c=>!c.name.trim())||h.pending} onClick={()=>h.perform(()=>h.desk.tray.track("PDF 분할",split,{file:item.id}))}>PDF 분할 저장</button>
 {!!done.length&&<small>저장됨 · {done.join(" · ")}</small>}
 </details>
}

