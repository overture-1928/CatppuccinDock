import {useState} from "react";
import {labels} from "./Widgets";
import {surface} from "./atelier";
import {useCompanion} from "../../dock/companion/context";
import {useCenter} from "../../dock/center/useHub";

export const colors={"":"기본",mauve:"보라",blue:"파랑",peach:"살구",green:"초록",pink:"분홍",teal:"청록"};
const defaults={adaptive_refresh:false,watch:"",group:"",fallback:"",accent:"",height:0,format:"auto",priority:0,parts:{},motion:"fade",duration:180,
  level:"auto",rail_level:"summary",tint:false,adaptive:true,hide:[],limit:null,metric:"",below:false,refresh:0,
  home:true,footer:null,top:false,library:null,rail:null,apps:[],screens:["today","widgets","tools"],until_tab:"",expires:0,pinned:false,favorite:false,follow_date:false};
const portable=["accent","height","format","parts","motion","duration","level","rail_level","tint","hide","adaptive","below","limit"];
export function exportFile(name,obj){
  const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download=name+".json";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function readFile(input,kind){
  const file=input.files[0];input.value="";
  if(!file||file.size>64000)throw Error("64KB 이하의 설정 파일을 선택하세요.");
  const doc=JSON.parse(await file.text());
  if(doc.kind!==kind||doc.version!==1)throw Error("지원하지 않는 설정입니다.");
  return doc;
}
export function Color({value,set}){
  return <label>강조색<select value={value||""} onChange={e=>set(e.target.value)}>{Object.entries(colors).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
}

export function Atelier({draft,patch,fields}){
  const [where,select]=useState("home"),[search,filter]=useState(""),[error,fail]=useState("");
  const parts=draft.parts||{}, hide=surface(draft,where).hide.filter(k=>k!=="rail");
  const music=draft.id==="music";
  const here=Object.entries(fields).filter(([k])=>where==="top"?k==="artist":where==="expanded"&&music?["artist","level"].includes(k):true);
  const [matches,index]=useState([]);
  const changes=Object.keys(defaults).filter(k=>JSON.stringify(draft[k]??defaults[k])!==JSON.stringify(defaults[k]));
  const design=Object.fromEntries(portable.filter(k=>draft[k]!==undefined).map(k=>[k,k==="hide"?draft[k].filter(p=>p!=="rail"):draft[k]]));
  async function load(input){
    try{
      const {style}=await readFile(input,"dock-style");
      const next=Object.fromEntries(portable.filter(k=>Object.hasOwn(style,k)).map(k=>[k,style[k]]));
      if(!next.parts&&next.parts!==undefined||!Array.isArray(next.hide)||!next.hide.every(v=>typeof v==="string")||
        Object.entries(next).some(([k,v])=>v!==null&&typeof v!==typeof defaults[k]&&k!=="limit")||
        Object.values(next.parts||{}).some(v=>!Array.isArray(v)||v.some(t=>typeof t!=="string"))||
        (next.limit!=null&&!Number.isFinite(next.limit))||!(next.accent==null||Object.hasOwn(colors,next.accent)))throw Error();
      next.hide=next.hide.filter(k=>k!=="rail");
      if(draft.hide.includes("rail"))next.hide.push("rail");
      patch(next);fail("");
    }catch{fail("위젯 디자인 파일을 확인하세요.")}
  }
  function jump(e,name){
    const sheet=e.currentTarget.closest(".cp-sheet");
    const label=[...sheet.querySelectorAll("label,summary")].find(n=>n.textContent.includes(name)&&!n.closest(".at-find"));
    if(!label){
      const control=[...sheet.querySelectorAll("input,select,button,h4")].find(n=>[n.getAttribute("aria-label"),n.getAttribute("placeholder"),n.tagName==="H4"?n.textContent:null].some(t=>t?.includes(name)));
      if(control){control.scrollIntoView({block:"center"});control.focus({preventScroll:true})}
      return;
    }
    for(let p=label;p;p=p.parentElement)if(p.tagName==="DETAILS")p.open=true;
    label.scrollIntoView({block:"center"});
    label.querySelector("input,select")?.focus({preventScroll:true});
    label.animate([{background:"var(--surface2)"},{background:"transparent"}],{duration:1700});
  }
  return <>
    <div className="at-find ds-line"><input placeholder="표시 설정 검색" value={search} onChange={e=>{
        const query=e.target.value;filter(query);
        const sheet=e.currentTarget.closest(".cp-sheet");
        const terms=[...sheet.querySelectorAll("label,summary,[aria-label],input[placeholder]")].filter(node=>!node.closest(".at-find,.at-actions"))
          .map(node=>node.getAttribute("aria-label")||node.getAttribute("placeholder")||[...node.childNodes].filter(x=>x.nodeType===3).map(x=>x.textContent).join("").trim());
        index([...new Set(terms.filter(v=>v&&v.toLowerCase().includes(query.toLowerCase().trim())))]);
      }}/>
      {search&&!matches.length&&<small>일치하는 설정 없음</small>}
      {search&&matches.map(v=><button key={v} onClick={e=>jump(e,v)}>{v}</button>)}</div>
    <div className="ds-line">
      <Color value={draft.accent} set={accent=>patch({accent})}/>
      <label>오른쪽 높이<select value={draft.height||0} onChange={e=>patch({height:+e.target.value})}>{[0,110,160,220,320,420].map(n=><option key={n} value={n}>{n?n+"px":"자동"}</option>)}</select></label>
      <label>하단바 표시<select value={draft.format||"auto"} onChange={e=>patch({format:e.target.value})}>{Object.entries({auto:"기본",icon:"아이콘",summary:"요약",full:"상세"}).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label>우선순위<select value={draft.priority||0} onChange={e=>patch({priority:+e.target.value})}>{Array.from({length:10},(_,n)=><option key={n}>{n}</option>)}</select></label>
    </div>
    <details className="dx-group"><summary>화면별 구성 · 작은 위젯과 확장 화면</summary>
      <div className="cp-tabs">{Object.entries({home:"북마크",rail:"오른쪽",expanded:"확장",...(music?{top:"상단바"}:{})}).map(([k,v])=>
        <button key={k} aria-pressed={k===where} onClick={()=>select(k)}>{v}</button>)}</div>
      <small>{parts[where]?"이 화면만 적용":"공통 설정 사용 중"} · 공통 설정과 다른 요소 {here.filter(([k])=>hide.includes(k)!==draft.hide.includes(k)).map(([,v])=>v).join(", ")||"없음"}</small>
      <div className="ds-line">{here.map(([k,v])=><label key={k}><input type="checkbox" checked={!hide.includes(k)} onChange={e=>patch({parts:{...parts,[where]:e.target.checked?hide.filter(x=>x!==k):[...hide,k]}})}/>{v}</label>)}
        <button disabled={!parts[where]} onClick={()=>{const next={...parts};delete next[where];patch({parts:next})}}>공통 설정 사용</button></div>
      <small>이 화면에서만 변경됩니다. 재생 중인 YouTube 영상은 항상 표시됩니다.</small>
    </details>
    <details className="dx-group"><summary>기본값과 다른 설정 · {changes.length}</summary>
      {changes.map(k=><div className="ds-line" key={k}><span>{labels[k]}</span><button onClick={()=>patch({[k]:defaults[k]})}>기본값 복원</button></div>)}
    </details>
    <details className="dx-group"><summary>위젯 디자인 공유</summary><small>계정, 연결 주소, 배치 정보는 제외합니다. 가져온 설정은 저장 전에 미리 볼 수 있습니다.</small>
      <div className="ds-line"><button onClick={()=>exportFile("dock-style",{version:1,kind:"dock-style",style:design})}>디자인 내보내기</button>
      <input aria-label="디자인 가져오기" type="file" accept=".json" onChange={e=>load(e.target)}/></div>{error&&<small role="alert">{error}</small>}</details>
  </>
}

export function WidgetWizard(){
  const h=useCenter(),c=useCompanion();
  return <button onClick={()=>c.show({tab:"서비스 분석",metrics:true})} disabled={!h.ready}>지표 위젯 만들기</button>
}
