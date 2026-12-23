import {ask} from "../../../shared/core/confirm";
import {useState} from "react";
import {LayoutDiff} from "../../widgets/layout/Widgets";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion} from "../../dock/companion/context";
import {arrangement} from "../../dock/companion/changes";
import {levels,replaceRule} from "../../dock/companion/views";
import {SummaryCard} from "../../dock/companion/Rail";
import Refresh from "../../operations/monitoring/Refresh";
import {api} from "../../../shared/lib/api";

export default function Batch({rows}){
  const h=useCenter(),c=useCompanion(),client=useQueryClient();
  const [keys,choose]=useState([]),[changes,set]=useState({}),[device,target]=useState("mobile");
  const [result,inform]=useState("");
  const [name,search]=useState(""),[persist,toggle]=useState(c.resume.enabled);
  const selection=rows.filter(row=>keys.includes(row.id));
  const shown=rows.filter(r=>r.name.toLowerCase().includes(name.toLowerCase()));
  const services=[...new Set(selection.map(r=>r.server?.id).filter(Boolean))];
  const slots=h.board.bookmarks.query.data?.tiles||[];
  const [show,preview]=useState(false),[opened,expand]=useState(false);
  const other=useQuery({queryKey:["bookmark-grid",h.owner,device],enabled:show&&!!keys.length&&device!==h.device,queryFn:()=>api("dashboard/bookmarks?device="+device)});
  function common(k,label,options){
    const values=selection.map(row=>{
      const t=c.tile(row.id);
      if(k==="rail")return (t.rail??slots.find(s=>s.i===row.id)?.side??slots.some(s=>s.i===row.id))&&!t.hide?.includes("rail");
      return t[k]??({level:"auto",rail_level:"summary",home:true,library:!!row.item,footer:!!slots.find(t=>t.i===row.id)?.footer})[k];
    });
    return label+" · "+(new Set(values).size>1?"혼합":options[values[0]]||"기본");
  }
  async function save(){
    let tiles=c.data.tiles;
    const update=Object.fromEntries(Object.entries(changes).filter(([,v])=>v!==""));
    for(const {id} of selection){
      const {rail,...rest}=update;
      const next={...c.tile(id),...rest,id};
      if(rail!==undefined)next.rail=rail;
      if(rail!==undefined)next.hide=[...(next.hide||[]).filter(v=>v!=="rail"),...(rail?[]:["rail"])];
      tiles=replaceRule(tiles,id,next);
    }
    if(await c.save({tiles})){choose([]);set({})}
  }
  async function copy(){
    const source=slots.filter(t=>keys.includes(t.i));
    if(!source.length)return;
    inform("");
    const path="dashboard/bookmarks?device="+device;
    await h.perform(async()=>{
      const {revision,base_revision,tiles}=await api(path);
      const next=arrangement(tiles,source,keys);
      if(!await ask(source.length+"개를 선택한 기기에 복사할까요? 기존 "+tiles.length+"개에서 "+next.length+"개로 변경됩니다."))return;
      await api(path,{method:"PUT",body:JSON.stringify({revision,base_revision,tiles:next})});
      await client.invalidateQueries({queryKey:["bookmark-grid",h.owner,device]});
      inform(({desktop:"데스크톱",tablet:"태블릿",mobile:"모바일"})[device]+"에 "+source.length+"개 배치를 복사했습니다.");
    });
  }
  function field(k,label,options){
    return <label><span title={common(k,label,options)}>{label}</span><select aria-label={label} value={changes[k]??""} onChange={e=>set({...changes,[k]:e.target.value==="true"?true:e.target.value==="false"?false:e.target.value})}>
      <option value="">유지 · {common(k,label,options).split(" · ")[1]}</option>{Object.entries(options).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>;
  }
  const flags={true:"표시",false:"숨김"};
  return <>
    <details className="dx-group dx-batch" onToggle={e=>expand(e.currentTarget.open)}><summary>여러 위젯 편집 · 비교 · 기기에 복사</summary>
      {opened&&<div className="dx-batch-body">
      <div className="dx-batch-top">
      <input aria-label="함께 편집할 위젯 검색" placeholder="함께 편집할 위젯 검색" value={name} onChange={e=>search(e.target.value)}/>
        <button disabled={!selection.length} onClick={()=>choose([])}>선택 해제{selection.length?" · "+selection.length:""}</button>
      </div>
      {!shown.length&&<small>일치하는 위젯이 없습니다.</small>}
      {shown.length>150&&<small>앞 150개 표시 · 이름으로 검색하세요.</small>}
      <div className="cp-options dx-select">{shown.slice(0,150).map(r=><label key={r.id}>
        <input type="checkbox" checked={keys.includes(r.id)} onChange={e=>choose(e.target.checked?[...keys,r.id]:keys.filter(id=>id!==r.id))}/>{r.name}</label>)}</div>
      {!!selection.length&&<>
        <div className="dx-batch-fields">{field("level","북마크 크기",{auto:"자동",...levels})}{field("rail_level","오른쪽 크기",levels)}
          {field("home","북마크",flags)}{field("rail","오른쪽",flags)}{field("library","위젯 탭",flags)}{field("footer","하단바",flags)}
          {field("top","상단바",flags)}{field("accent","강조색",{mauve:"보라",blue:"파랑",peach:"살구",green:"초록",pink:"분홍",teal:"청록"})}
          {field("motion","전환 효과",{slide:"슬라이드",fade:"페이드",zoom:"확대",none:"없음"})}
          <label>갱신 주기 <Refresh value={changes.refresh??""} mixed onChange={v=>set({...changes,refresh:v})}/></label>
        </div>
        <small>북마크 표시는 배치된 위젯에 적용됩니다. 갱신 주기는 주기적 조회를 지원하는 항목에 적용됩니다.</small>
        <button className="cp-primary" disabled={h.busy||!Object.values(changes).some(v=>v!=="")} onClick={save}>{selection.length}개 설정 적용</button>
        <h4>선택 항목 비교</h4>
        <div className="dx-compare">{selection.slice(0,6).map(r=><div key={r.id}><strong>{r.name}</strong>
          <SummaryCard row={r} rule={c.tile(r.id)}/></div>)}</div>
        {!!services.length&&<button onClick={()=>c.show({tab:"서비스 분석",report:services.slice(0,4),server:services[0]})}>공통 지표 비교 및 내보내기</button>}
        <h4>기기별 배치</h4>
        <button disabled={device===h.device} onClick={()=>preview(!show)}>{show?"배치 비교 닫기":"변경 전후 배치 확인"}</button>
        {show&&device!==h.device&&(other.data?<LayoutDiff before={other.data.tiles} after={arrangement(other.data.tiles,slots,keys)}/>:<small>{other.isError?"대상 배치를 가져오지 못했습니다.":"조회 중…"}</small>)}
        <div className="dx-batch-top"><select aria-label="복사 대상 기기" value={device} onChange={e=>target(e.target.value)}>
          <option value="desktop">데스크톱</option><option value="tablet">태블릿</option><option value="mobile">모바일</option></select>
          <button disabled={h.busy||device===h.device||!slots.some(t=>keys.includes(t.i))} onClick={copy}>선택한 배치 복사</button></div>
        {result&&<small role="status">{result}</small>}
        <small>같은 계정의 기기별 배치에 복사합니다. 겹치는 항목은 아래로 밀어 넣습니다.</small>
      </>}
      </div>}
    </details>
    <details className="dx-group"><summary>작업 복원과 오른쪽 위젯</summary>
    <label><input type="checkbox" checked={persist} onChange={e=>{toggle(e.target.checked);c.resume.toggle(e.target.checked)}}/>이 기기에서 재접속 시 작업 위치와 검색어 복원</label>
    <label><input type="checkbox" checked={!!c.data.smart_rail} disabled={h.busy} onChange={e=>c.save({smart_rail:e.target.checked})}/>오른쪽에서 장애와 마감 항목 우선 펼치기</label></details>
  </>;
}
