import {useEffect,useRef,useState} from "react";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion} from "../../dock/companion/context";
import {endpoints} from "../services/readings";

const colors=["#cba6f7","#94e2d5","#fab387","#89b4fa"];
const stamp=t=>new Date(t*1000).toLocaleString("ko-KR");
const number=v=>Number.isFinite(v)?v.toLocaleString("ko-KR",{maximumFractionDigits:3}):"—";
function download(blob,name){
  if(!blob)return;
  const el=document.createElement("a");
  el.href=URL.createObjectURL(blob);el.download=name;el.click();
  setTimeout(()=>URL.revokeObjectURL(el.href),2000);
}
function csv(rows){
  const cell=v=>{
    const text=String(v??"");
    return '"'+(typeof v==="string"&&/^\s*[=+@-]/.test(text)?"'":"")+text.replaceAll('"','""')+'"';
  };
  download(new Blob(["\uFEFF"+rows.map(r=>r.map(cell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),"dock-metrics.csv");
}
export function Graph({names:all,field,points:source}){
  const h=useCenter();
  const [hidden,toggle]=useState([]),[zoom,range]=useState(null),[hover,point]=useState(null);
  const first=useRef(null);
  const shown=all.map((_,i)=>i).filter(i=>!hidden.includes(i));
  const indices=shown.length?shown:[0];
  const names=indices.map(i=>all[i]);
  const points=source.filter(([t])=>!zoom||t>=zoom[0]&&t<=zoom[1]).map(row=>[row[0],...indices.map(i=>row[i+1])]);
  function locate(e){
    if(!points.length)return;
    const rect=e.currentTarget.getBoundingClientRect();
    const fraction=((e.clientX-rect.left)/rect.width*960-60)/870;
    const stamp=points[0][0]+(points.at(-1)[0]-points[0][0])*fraction;
    return points.reduce((best,r)=>Math.abs(best[0]-stamp)<Math.abs(r[0]-stamp)?best:r);
  }
  const canvas=useRef(null);
  useEffect(()=>{
    const node=canvas.current;
    if(!node||!points.length)return;
    const ctx=node.getContext("2d");
    const values=points.flatMap(r=>r.slice(1)).filter(Number.isFinite);
    const lo=values.length?Math.min(...values):0,delta=values.length?Math.max(...values)-lo||1:1;
    const x=t=>60+870*(t-points[0][0])/(points.at(-1)[0]-points[0][0]||1);
    const theme=getComputedStyle(node);
    const token=(name,fallback)=>theme.getPropertyValue(name).trim()||fallback;
    ctx.fillStyle=token("--surface","#181825");ctx.fillRect(0,0,960,460);
    ctx.fillStyle=token("--text","#cdd6f4");ctx.font="bold 23px sans-serif";ctx.fillText(field,22,34,910);
    ctx.font="18px sans-serif";ctx.fillText(stamp(points[0][0])+" – "+stamp(points.at(-1)[0]),22,450);
    for(let i=0;i<=4;i++){
      ctx.fillStyle=token("--subtext","#a6adc8");ctx.fillText(number(lo+delta*i/4),4,395-i*60,50);
      ctx.fillStyle=token("--control-border","#313244");ctx.fillRect(60,391-i*60,875,1);
    }
    names.forEach((name,j)=>{
      ctx.strokeStyle=ctx.fillStyle=token(["--mauve","--green","--peach","--blue"][indices[j]],colors[j]);ctx.lineWidth=3;
      ctx.fillText(name+" · "+number(points.at(-1)[j+1]),25+465*(j%2),74+32*Math.floor(j/2),448);
      let prev=null;
      for(const row of points){
        const v=row[j+1];
        if(!Number.isFinite(v)){prev=null;continue}
        const px=x(row[0]),py=391-240*(v-lo)/delta;
        if(prev&&row[0]-prev.at<=3600){
          ctx.beginPath();ctx.moveTo(prev.x,prev.y);ctx.lineTo(px,py);ctx.stroke();
        }
        ctx.beginPath();ctx.arc(px,py,4,0,Math.PI*2);ctx.fill();prev={x:px,y:py,at:row[0]};
      }
    });
  },[points,field,names]);
  if(!points.length)return <button onClick={()=>range(null)}>수집 기록 없음 · 전체 구간 보기</button>;
  function print(){
    const win=window.open("about:blank","_blank");
    if(!win)return;
    win.opener=null;
    win.document.title="Dock · "+field;
    const img=win.document.createElement("img");
    img.style.width="100%";img.onload=()=>{win.print()};img.src=canvas.current.toDataURL();
    win.document.body.append(img);
  }
  return <div className="dx-graph">
    <div className="ds-line">{all.map((name,i)=><button key={i} disabled={indices.length===1&&indices.includes(i)} aria-pressed={indices.includes(i)} onClick={()=>{toggle(indices.includes(i)?[...hidden,i]:hidden.filter(v=>v!==i));point(null)}}>{name}</button>)}
      {zoom&&<button onClick={()=>range(null)}>전체 구간</button>}</div>
    <canvas onPointerMove={e=>point(locate(e))} onPointerLeave={()=>point(null)}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);first.current=locate(e)?.[0]}}
      onPointerCancel={()=>{first.current=null}}
      onPointerUp={e=>{const t=locate(e)?.[0],a=first.current;first.current=null;
        if(a&&t&&a!==t)range([Math.min(t,a),Math.max(t,a)]);
        else if(t)h.setChartTime(t===h.chartTime?null:t);
      }} width="960" height="460" ref={canvas} aria-label={field+" · "+names.join(", ")}/>
    <div className="ds-line">
      <select aria-label="그래프 시점 고정" value={h.chartTime||""} onChange={e=>h.setChartTime(+e.target.value||null)}>
        <option value="">실시간 · 드래그로 확대</option>{points.map(([t])=><option value={t} key={t}>{stamp(t)}</option>)}
      </select>
      {h.chartTime&&<button onClick={()=>h.setChartTime(null)}>시점 해제</button>}
    </div>
    <small>{[hover||points.find(r=>r[0]===h.chartTime)||points.at(-1)].map(r=>stamp(r[0])+" · "+names.map((n,i)=>n+" "+number(r[i+1])).join(" / "))}</small>
    <div className="cp-row"><small>{points.length}개 시점 · 빈 값은 미수집</small>
      <button onClick={()=>canvas.current.toBlob(blob=>download(blob,"dock-chart.png"))}>PNG</button>
      <button onClick={()=>csv([["UTC",...names.map(n=>n+" · "+field)],...points.map(([t,...vs])=>[new Date(t*1000).toISOString(),...vs])])}>CSV</button>
      <button onClick={print}>PDF 인쇄</button></div>
  </div>
}
export function Report({server,series,initial=[]}){
  const h=useCenter();
  const options=endpoints(h);
  const [also,select]=useState(initial.filter(id=>id!==server.id).slice(0,3));
  const [pick,key]=useState("");
  const rows=[server,...options.filter(s=>also.includes(s.id))];
  const sets=rows.map(s=>[...(series[s.id]||[]),...(s.at&&s.metrics?[[s.at,s.metrics]]:[])]);
  const fields=sets.map(samples=>new Set(samples.flatMap(([,m])=>Object.keys(m).filter(k=>Number.isFinite(m[k])))));
  const common=[...fields[0]].filter(field=>fields.every(set=>set.has(field)));
  const field=common.includes(pick)?pick:common[0];
  const byTime=new Map();
  if(field)sets.forEach((samples,i)=>samples.forEach(([at,m])=>{
    if(!Number.isFinite(m[field]))return;
    const t=Math.floor(at/3600)*3600;
    const r=byTime.get(t)||[t,...rows.map(()=>null)];
    r[i+1]=m[field];byTime.set(t,r);
  }));
  return <>
    <details open={initial.length>1}><summary>함께 비교할 서버 · 최대 4개</summary><div className="cp-options">
      {options.filter(s=>s.id!==server.id).map(s=><label key={s.id}><input type="checkbox" checked={also.includes(s.id)} disabled={!also.includes(s.id)&&also.length>=3} onChange={e=>select(e.target.checked?[...also,s.id]:also.filter(id=>id!==s.id))}/>{s.name}</label>)}
    </div></details>
    {field?<><select value={field} aria-label="비교 지표 선택" onChange={e=>key(e.target.value)}>{common.map(v=><option key={v}>{v}</option>)}</select>
      <Graph key={field+rows.map(r=>r.id).join()} names={rows.map(s=>s.name)} field={field} points={[...byTime.values()].sort((a,b)=>a[0]-b[0]).slice(-168)}/>
      <small>같은 이름의 수치 지표를 시간별로 비교합니다. 단위와 수집 설정을 확인하세요.</small></>:<small>공통으로 수집한 수치 지표가 없습니다.</small>}
  </>;
}
function diagnose(error){
  const reason=typeof error==="string"?error:JSON.stringify(error);
  if(/401|403|token|인증|권한/i.test(reason))return "인증 정보와 읽기 권한을 확인하세요.";
  if(/timeout|시간 초과|지연/i.test(reason))return "응답이 지연됩니다. 서버 부하와 연결 경로를 확인하세요.";
  if(/json|schema|format|형식/i.test(reason))return "응답 형식과 API 경로를 확인하세요.";
  if(/ssl|tls|certificate/i.test(reason))return "인증서 유효 기간과 호스트 이름을 확인하세요.";
  return "서버 주소와 포트, 최근 연결 기록을 확인하세요.";
}
export function Incident({server,series,comparison}){
  const h=useCenter(),c=useCompanion();
  const [base]=useState(c.data);
  const [draft,set]=useState(()=>{const r=base?.runbooks.find(v=>v.id===server.id);return {steps:r?.steps||"",commands:r?.commands||"",links:r?.links.join("\n")||""}});
  const [at,choose]=useState(0);
  const related=(c.data?.edges||[]).filter(e=>[e.source,e.target].includes(server.id)).flatMap(e=>[e.source,e.target]);
  const names=h.services.filter(s=>related.includes(s.id)).map(s=>s.name);
  const logs=h.events.filter(e=>e.message.includes(server.name)||e.source===server.id||names.some(n=>e.message.includes(n))).concat(comparison?.at?[{kind:"baseline",at:comparison.at,message:"비교 기준 지표 수집"}]:[]).sort((a,b)=>b.at-a.at);
  const alarms=logs.filter(e=>["alarm","warning"].includes(e.kind));
  const time=at||h.chartTime||alarms[0]?.at||server.at||Date.now()/1000;
  const hour=Math.floor(time/3600)*3600;
  const history=(series[server.id]||[]).filter(([t])=>Math.abs(t-hour)<=7200);
  const metrics=[...new Set(history.flatMap(([,data])=>Object.keys(data)))];
  const links=draft.links.split("\n").map(v=>v.trim()).filter(Boolean);
  const invalid=links.length>20||links.some(url=>{try{const u=new URL(url);return !/^https?:\/\/[^\s]+$/.test(url)||!!u.username||!!u.password||url.length>1000}catch{return true}});
  return <>
    {server.error&&<strong role="alert">{diagnose(server.error)}</strong>}
    <details className="dx-group" open={!!server.error}><summary>장애 대응 · 전후 2시간</summary>
      <select aria-label="장애 시점" value={at} onChange={e=>choose(+e.target.value)}>
        <option value={0}>최근 경보 또는 측정 시각</option>{alarms.map((e,i)=><option key={i} value={e.at}>{stamp(e.at)} · {e.message}</option>)}</select>
      <small>{stamp(time)}</small>
      {metrics.map(k=><div className="dx-log" key={k}><b>{k}</b>{[-1,0,1].map(d=><span key={d}>{["이전","당시","이후"][d+1]} {number(history.find(([t])=>t===hour+d*3600)?.[1][k])}</span>)}</div>)}
      {!metrics.length&&<small>이 시간대에 수집한 지표가 없습니다.</small>}
      {logs.filter(e=>Math.abs(e.at-time)<=7200).slice(0,25).map((e,i)=><p key={i}>{stamp(e.at)} · {e.message}</p>)}
      <button onClick={()=>{
        const entries=logs.filter(e=>Math.abs(e.at-time)<=7200).sort((a,b)=>a.at-b.at);
        const body=["# "+server.name+" 장애 분석",stamp(time)+" 전후 2시간", "## 관련 기록",
          ...entries.map(e=>"- "+stamp(e.at)+" "+e.message),"## 관측값",
          ...history.map(([t,m])=>"- "+stamp(t)+" "+metrics.map(k=>k+" "+number(m[k])).join(" · ")),
          "## 복구 절차",draft.steps||"미등록","관측 기록이며 원인이 확정된 것은 아닙니다."];
        download(new Blob([body.join("\n")],{type:"text/plain;charset=utf-8"}),"incident-"+hour+".txt");
      }}>장애 분석 보고서 저장</button>
      <button onClick={()=>{c.close();h.setPanel("운영",server.id)}}>운영 기록 열기</button>
    </details>
    <details className="dx-group"><summary>개인 운영 매뉴얼</summary>
      <small>명령어는 기록용입니다. 비밀번호나 토큰을 넣지 마세요.</small>
      {Object.entries({steps:"복구 절차",commands:"명령어 메모",links:"관리 링크 · 한 줄에 한 주소"}).map(([k,v])=><label key={k}>{v}
        <textarea maxLength={k==="commands"?5000:10000} value={draft[k]} onChange={e=>set({...draft,[k]:e.target.value})}/></label>)}
      {invalid?<small>인증 정보가 없는 HTTP 또는 HTTPS 주소를 최대 20개 입력하세요.</small>:links.map((url,i)=><a key={i} href={url} target="_blank" rel="noreferrer">{url} ↗</a>)}
      <button disabled={h.busy||invalid||!base} onClick={async()=>{if(await c.save({runbooks:[...base.runbooks.filter(r=>r.id!==server.id),{id:server.id,...draft,links}]},base))c.close()}}>매뉴얼 저장</button>
    </details>
  </>
}
