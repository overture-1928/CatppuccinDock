import {useState,useLayoutEffect,useRef} from "react";
import {useCenter} from "../../dock/center/useHub";
import {apps} from "../../apps/catalog";
import {useCompanion} from "../../dock/companion/context";
import {changesFor} from "../../operations/monitoring/signals";
import {replaceRule} from "../../dock/companion/views";

export function LayoutDiff({before,after}){
  const h=useCenter(),diff=changesFor(before,after);
  const name=id=>apps.find(a=>a.id===id)?.name||h.board.dashboard.data?.widgets.find(t=>"widget-"+t.id===id)?.title||id;
  const text=t=>t?(t.x+1)+","+(t.y+1)+" · "+t.w+"×"+t.h:"새 배치";
  const [max]=[Math.max(3,...before.concat(after).map(t=>t.y+t.h))];
  return <div className="ds-stack"><div className="ds-grids">{[before,after].map((list,i)=><div key={i}><small>{i?"적용 후":"기존 배치"}</small>
    <div className="ds-map">{list.map(t=><span key={t.i} title={name(t.i)+" "+text(t)} data-diff={diff.some(d=>d.id===t.i)} style={{left:t.x*100/12+"%",width:t.w*100/12+"%",top:t.y*100/max+"%",height:t.h*100/max+"%"}}>{name(t.i)}</span>)}</div></div>)}</div>
    {diff.length?diff.map(d=><small key={d.id}>{name(d.id)} · {text(d.before)} → {text(d.after)}</small>):<small>위치와 크기가 같습니다.</small>}</div>
}

export const labels={adaptive_refresh:"상태별 갱신",watch:"장애 감지 서버",fallback:"교체 위젯",group:"서버 전환 그룹",format:"하단바 표시",priority:"우선순위",rail:"오른쪽",top:"상단바",parts:"화면별 구성",height:"오른쪽 높이",accent:"강조색",home:"북마크",library:"위젯 탭",footer:"하단바",rail_level:"오른쪽 크기",level:"북마크 크기",favorite:"즐겨찾기",pinned:"고정",refresh:"갱신 주기",duration:"전환 시간",motion:"전환 효과",hide:"감춘 요소",screens:"표시 화면",apps:"대상 앱",expires:"만료",until_tab:"제한 탭",adaptive:"상태 강조",metric:"지표",limit:"임계값",below:"미만 조건",follow_date:"날짜 연동",tint:"앨범 색상"};
function pretty(val){
  if(Array.isArray(val))return val.map(pretty).join(", ")||"없음";
  if(val&&typeof val==="object")return Object.keys(val).join(", ")||"기본";
  if(val==null||val==="")return "기본";
  return ({true:"켜기",false:"끄기",summary:"요약",normal:"일반",full:"확장",icon:"아이콘",auto:"자동",today:"캘린더",widgets:"위젯",tools:"앱",rail:"오른쪽",title:"제목",actions:"버튼",none:"없음",fade:"페이드",slide:"슬라이드",zoom:"확대"})[val]||String(val);
}
export function DraftReview({original,draft,reset}){
  const h=useCenter(),c=useCompanion();
  const fields=Object.keys(labels).filter(k=>JSON.stringify(original[k])!==JSON.stringify(draft[k]));
  if(!fields.length)return null;
  const id=draft.id,slot=h.board.bookmarks.query.data?.tiles.find(t=>t.i===id);
  const names=(h.modes?.data?.modes||[]).filter(m=>m.tiles?.some(t=>t.id===id)).map(m=>m.name);
  const fallbacks=(c.data?.tiles||[]).filter(t=>t.fallback===id).map(t=>apps.find(a=>a.id===t.id)?.name||h.board.dashboard.data?.widgets.find(w=>"widget-"+w.id===t.id)?.title||t.id);
  const locations=[
    slot&&draft.home!==false&&"북마크", (draft.rail??slot?.side??!!slot)&&!draft.hide?.includes("rail")&&"오른쪽",
    draft.top&&"상단바",(draft.footer??slot?.footer)&&"하단바"
  ].filter(Boolean);
  return <section className="ds-stack"><h4>변경 내용 · {fields.length}</h4>
    <div className="fc-record">
      <strong>기본 배치 · {locations.join(" · ")||"독에 표시되는 위치 없음"}</strong>
      {names.length>0&&<small>별도 설정을 쓰는 작업 환경 · {names.join(", ")}</small>}
      {fallbacks.length>0&&<small>장애 시 이 위젯으로 대체 · {fallbacks.join(", ")}</small>}
      {(draft.expires||draft.until_tab||draft.apps?.length>0||draft.screens?.length<3)?<small>기한과 화면별 표시 조건이 적용됩니다.</small>:null}
    </div>
    {fields.map(k=><div className="ds-line" key={k}>
    <span>{labels[k]}<small>{pretty(original[k])} → {pretty(draft[k])}</small></span>
    <button title={labels[k]+" 되돌리기"} onClick={()=>reset(k)}>되돌리기</button></div>)}</section>
}

export function Visibility({rows,slots}){
  const h=useCenter(),c=useCompanion();
  const clear={ "북마크 숨김":{home:true},"화면 제한":{screens:["today","widgets","tools"]},"앱 제한":{apps:[]},
    "탭 제한":{until_tab:""},"표시 기한":{expires:0},"위젯 탭 숨김":{library:true}};
  const problems=rows.map(row=>{
    const t=c.tile(row.id),reasons=[];
    const placed=slots.some(s=>s.i===row.id);
    if(placed&&t.home===false)reasons.push("북마크 숨김");
    if(placed||t.rail){
      if(t.hide?.includes("rail")||t.rail===false)reasons.push("오른쪽 숨김");
      if(t.screens?.length<3)reasons.push("화면 제한");
      if(t.apps?.length)reasons.push("앱 제한");
    }
    if(t.until_tab)reasons.push("탭 제한");
    if(t.expires)reasons.push("표시 기한");
    if(t.library===false&&row.item)reasons.push("위젯 탭 숨김");
    if(row.item&&!row.item.enabled)reasons.push("사용 중지됨");
    return {...row,t,reasons};
  }).filter(r=>r.reasons.length);
  if(!problems.length&&!c.mode)return null;
  return <details className="dx-group"><summary>표시 제한 확인 · {problems.length}개</summary>
    {c.mode&&<button onClick={()=>c.changeMode("base")}>{c.mode.name} 해제하고 기본 설정 보기</button>}
    {problems.map(({id,name,reasons,t,item})=><div key={id} className="ds-line">
      <span>{name}<small>{reasons.join(" · ")}</small></span>
      {reasons.length>1&&reasons.filter(r=>r!=="사용 중지됨").map(r=><button key={r} disabled={h.busy||!!c.mode} onClick={()=>c.update(id,clear[r]||{rail:true,hide:(t.hide||[]).filter(k=>k!=="rail")})}>{r}만 해제</button>)}
      {item&&!item.enabled?<button onClick={()=>{c.close();h.board.showWidgets(true)}}>위젯 열기</button>:
        <button disabled={h.busy||!!c.mode} onClick={()=>c.save({tiles:replaceRule(c.data.tiles,id,{...t,id,home:true,rail:t.rail===false?true:t.rail,library:t.library===false&&item?true:t.library,apps:[],screens:["today","widgets","tools"],expires:0,until_tab:"",hide:(t.hide||[]).filter(k=>k!=="rail")})})}>제한 해제</button>}
    </div>)}
  </details>
}

export function WindowList({rows,children,restore,filters}){
  const ref=useRef(null),first=useRef(true);
  const [top,set]=useState(restore?.offset||0);
  useLayoutEffect(()=>{
    const el=ref.current;
    if(first.current&&restore){
      el.scrollTop=restore.offset;
      el.closest(".cp-sheet").scrollTop=restore.scroll;
      const row=Array.from(el.children).find(n=>n.dataset.widget===restore.id);
      const target=row?.querySelector('[data-action="'+restore.action+'"]')||el.closest(".cp-sheet").querySelector(".ca-filters input");
      target?.focus({preventScroll:true});
    }else{
      el.scrollTop=0;
      set(0);
    }
    first.current=false;
  },[filters,restore]);
  const large=rows.length>70;
  const index=large?Math.max(0,Math.min(rows.length-14,Math.floor(top/58)-4)):0;
  return <div ref={ref} className="cx-manager" data-windowed={large} onScroll={e=>{if(large)set(e.currentTarget.scrollTop)}}>
    {large&&<div style={{height:index*58}}/>}
    {(large?rows.slice(index,index+18):rows).map(children)}
    {large&&<div style={{height:Math.max(0,rows.length-index-18)*58}}/>}
  </div>
}
