import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {Atelier} from "./Atelier";
import {DraftReview} from "./Widgets";
import Refresh from "../../operations/monitoring/Refresh";
import {safeRead} from "../../dock/companion/changes";
import {remember} from "../../../shared/core/storage";
import {Placement} from "./Manager";
import {useState} from "react";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion, hidden} from "../../dock/companion/context";

export default function TileOptions({id,server,close,name,returnTo}){
  const h=useCenter(), c=useCompanion();
  const key="dock:view-draft:"+h.owner+":"+id;
  const [initial]=useState(c.data);
  const [saved]=useState(()=>safeRead(key,null));
  const original={id,hide:[],duration:180,motion:"fade",...initial?.tiles.find(t=>t.id===id)};
  const [draft,set]=useState(()=>({...original,...saved?.patch,id}));
  const [hasDraft,restore]=useState(!!saved);
  const clear=()=>{remember(key,"null");restore(false)};
  const [minutes,time]=useState(saved?.minutes||0);
  const fields=id==="music"?{artist:"아티스트",level:"음량",next:"다음 곡",cover:"앨범 커버",extra:"셔플과 반복",lyrics:"가사 탭"}:
    {title:"제목",actions:"새 창 버튼",...(server?{trend:"추이 그래프"}:{})};
  const patch=(p,m=minutes)=>{
    const next={...draft,...p};
    set(next);
    const diff=Object.fromEntries(Object.entries(next).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(original[k])));
    remember(key,JSON.stringify({patch:diff,minutes:m}));
  };
  async function apply(resume=false){
    const t={...draft,expires:minutes?Date.now()+minutes*60000:draft.expires};
    const base=initial||c.data;
    if(await c.save({tiles:[...base.tiles.filter(v=>v.id!==id),t]},base)){clear();if(resume&&returnTo)c.show(returnTo);else close()}
  }
  return <>
    {hasDraft&&<div className="cp-row"><small>이 기기의 임시 설정을 불러왔습니다.</small><button onClick={()=>{clear();set(original);time(0)}}>임시 설정 버리기</button></div>}
    <div className="cc-placement"><Placement draft={draft} patch={patch}/></div>
    <details className="dx-group">
      <summary>위젯 연결 및 장애 시 자동 교체</summary>
      {id.startsWith("widget-")&&<>
        <label>서버 전환 그룹<SuggestInput maxLength={32} placeholder="같은 그룹의 위젯이 함께 바뀝니다" items={c.data.tiles.map(t=>t.group)} value={draft.group||""} onValueChange={next =>patch({group:next})}/></label>
        <div className="ds-line">{[...new Set(c.data.tiles.map(t=>t.group).filter(Boolean))].map(k=><button type="button" key={k} aria-pressed={k===draft.group} onClick={()=>patch({group:k===draft.group?"":k})}>{k}</button>)}</div>
        <small>같은 서비스 종류의 위젯에 동일한 그룹 이름을 입력하세요. {c.data.tiles.filter(t=>t.id!==id&&t.group&&t.group===draft.group).length}개 연결됨</small>
      </>}
      <label>장애 감지 서버<select value={draft.watch||""} onChange={e=>patch({watch:e.target.value,...(!e.target.value?{fallback:""}:{})})}><option value="">자동 교체 안 함</option>{h.services.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      {draft.watch&&<label>대신 표시할 위젯<select value={draft.fallback||""} onChange={e=>patch({fallback:e.target.value})}><option value="">위젯 선택</option>
        {h.board.dashboard.data?.widgets.filter(w=>w.enabled&&"widget-"+w.id!==id).map(w=><option key={w.id} value={"widget-"+w.id}>{w.title||w.widget_type}</option>)}</select></label>}
    </details>
    <Atelier {...{draft,patch,fields}}/>
    <div className="cp-row"><button className="dx-trial" aria-label="현재 화면에 30초 미리 적용" onClick={()=>{c.tryView({draft,name,server});close()}}>30초 미리보기</button>
    {id.startsWith("widget-")&&<label><input type="checkbox" checked={!!draft.adaptive_refresh} onChange={e=>patch({adaptive_refresh:e.target.checked})}/>정상 시 2배 간격 · 오류 시 절반 간격</label>}
    {id!=="music"&&<label>갱신 주기 <Refresh value={draft.refresh} onChange={refresh=>patch({refresh})}/></label>}</div>
    <h4>표시 요소</h4>
    <div className="cp-options">{Object.entries(fields).map(([k,v])=>
      <label key={k}><input type="checkbox" checked={!hidden(draft,k)}
        onChange={e=>patch({hide:e.target.checked?draft.hide.filter(a=>a!==k):[...draft.hide,k]})}/>{v}</label>)}
      {id==="music"&&<label><input type="checkbox" checked={!!draft.tint} onChange={e=>patch({tint:e.target.checked})}/>앨범 색상 사용</label>}

    </div>
    {server&&<>
      <label><input type="checkbox" checked={draft.adaptive!==false} onChange={e=>patch({adaptive:e.target.checked})}/>오류나 임계값 초과 시 상세 지표 표시</label>
      <div className="cp-row">
        <SuggestInput items={Object.keys(server.metrics || {})} placeholder="지표 이름" aria-label="상태 지표" maxLength={180} value={draft.metric||""} onValueChange={next =>patch({metric:next})}/>
        <select value={draft.below?"under":"over"} onChange={e=>patch({below:e.target.value==="under"})}><option value="over">이상</option><option value="under">이하</option></select>
        <input type="number" step="any" aria-label="지표 임계값" placeholder="기준값" value={draft.limit??""} onChange={e=>patch({limit:e.target.value===""?null:+e.target.value})}/>
      </div>
    </>}
    <details className="dx-group"><summary>고급 설정 · 전환과 임시 표시</summary>
    <h4>뒷면 전환</h4>
    <div className="cp-row">
      <select aria-label="위젯 전환 효과" value={draft.motion} onChange={e=>patch({motion:e.target.value})}>
        <option value="slide">슬라이드</option><option value="fade">페이드</option><option value="zoom">확대</option><option value="none">없음</option>
      </select>
      <input type="range" aria-label="전환 시간" min="0" max="800" step="20" value={draft.duration} onChange={e=>patch({duration:+e.target.value})}/><small>{draft.duration}ms</small>
    </div>
    <h4>임시 표시</h4>
    <div className="cp-row">
      <select aria-label="위젯 표시 기간" value={minutes|| (draft.until_tab?"tab":draft.expires?"keep":"0")} onChange={e=>{
        const v=e.target.value;
        time(Number(v)||0);
        if(v!=="keep")patch({until_tab:v==="tab"?h.activeTab:"",expires:0},Number(v)||0);
      }}>
        <option value="0">항상 표시</option>
        {draft.expires>0&&<option value="keep">{draft.expires<Date.now()?"만료됨":new Date(draft.expires).toLocaleString()} · 편집에서 복원</option>}
        {[1,15,30,60,180].map(m=><option key={m} value={m}>{m}분 동안</option>)}
        <option value="tab">현재 탭 작업 중에만</option>
      </select>
    </div>
    <small>표시가 끝나도 데이터는 유지됩니다. 편집 모드에서 다시 표시할 수 있습니다.</small>
    </details>
    <DraftReview original={original} draft={draft} reset={k=>patch({[k]:original[k]})}/>
    <div className="at-actions"><button onClick={()=>{clear();close()}}>취소</button>{returnTo&&<button disabled={!c.data||h.busy} onClick={()=>apply(true)}>저장 후 목록으로</button>}<button className="cp-primary" disabled={!c.data||h.busy} onClick={()=>apply()}>{h.busy?"저장 중…":"위젯 설정 저장"}</button></div>
  </>;
}
