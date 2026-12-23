import {useReleaseSnapshot} from "../../operations/release/releaseSnapshot"
import {tr} from "../../../shared/lib/locale"
import {useEffect,useState} from "react"
import {createPortal} from "react-dom"
import {useCenter} from "../../dock/center/useHub"
export function Coach(){
 const h=useCenter(),t=h.desk.tray
 useReleaseSnapshot(h)
 return t.coach&&!h.forge.masked?<Walk route={t.coach} close={()=>t.guide(null)} h={h}/>:null
}
function Walk({h,route,close}){
 const [index,step]=useState(h.editing&&route.steps[0][0]==="화면 순서 편집"?1:0),[state,set]=useState(null)
 const [title,label,hint,scope]=route.steps[index]
 function next(){if(index+1===route.steps.length)close();else step(index+1)}
 useEffect(()=>{
 let target,timer,stopped=false
 const escape=e=>{if(e.key==="Escape")close()}
 const done=()=>{if(!stopped)setTimeout(()=>{if(!stopped)next()},45)}
 function detach(){if(!target)return;target.classList.remove("hz-point");target.removeEventListener("click",done)}
 function locate(){
 const el=Array.from(document.querySelectorAll(scope||"[aria-label]")).find(v=>v.getClientRects().length&&(scope===".tile-handle"||v.getAttribute("aria-label")===tr(title)||scope&&v.textContent.trim()===tr(title)))
 if(target===el&&target)return
 detach()
 target=el
 if(el){
 el.classList.add("hz-point")
 el.scrollIntoView({block:"nearest",behavior:"instant"})
 el.addEventListener("click",done)
 }
 set({where:el?.closest("dialog")||document.querySelector("dialog[open]")||document.body,target:el,below:el?.getBoundingClientRect().top<innerHeight/2})
 }
 timer=setTimeout(locate,230)
 const interval=setInterval(locate,650)
 document.addEventListener("keydown",escape,true)
 return ()=>{stopped=true;detach();clearTimeout(timer);clearInterval(interval);document.removeEventListener("keydown",escape,true)}
 },[index])
 if(!state)return null
 return createPortal(<aside className="hz-coach" style={state.below?{bottom:18}:{top:18}} aria-live="polite">
 <strong>{index+1}/{route.steps.length} · {title}</strong>
 <span>{state.target?label:hint||"북마크 화면과 편집 권한을 확인하세요. 필요한 메뉴가 열리면 자동으로 위치를 찾습니다."}</span>
 <div className="hz-line"><button onClick={close}>안내 닫기</button>
 {state.target&&<button onClick={()=>state.target.focus()}>위치로 이동</button>}
 <button onClick={next}>{index+1===route.steps.length?"안내 마침":"다음 단계"}</button></div>
 </aside>,state.where)
}

