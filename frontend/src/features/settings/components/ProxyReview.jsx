import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CircleCheck, Clock3, EyeOff, Globe2, ListChecks, LockKeyhole, X } from "lucide-react";
import { Dialog } from "../../../shared/core/forms";
import { PageSelector } from "../../../shared/core/PageSelector";
import { tr } from "../../../shared/lib/locale";
import { Directory, Reload, countLabel } from "./Directory";
import { toggleResults } from "./sharing";
import { alreadyLinked } from "./proxySelection";
import "./proxy-review.css";

const status = { added:"신규", removed:"삭제됨", changed:"이름 변경", existing:"이미 등록됨", published:"공개 중" };
const actions = { private:"링크 가져오기", library:"링크 공개", apply:"선택한 변경 승인", ignore:"반영 없이 확인 처리" };
const effects = {
  private:"선택한 링크를 내 북마크에만 추가합니다.",
  library:"선택한 링크를 공개 목록에 등록합니다. 일반 사용자가 내 북마크로 가져갈 수 있습니다.",
  apply:"신규 링크를 공개하고 이름 변경을 반영합니다. 삭제된 링크는 공개 목록에서 숨깁니다.",
  ignore:"공개 목록은 그대로 유지됩니다. 선택한 변경은 다음 검사부터 승인 대기 목록에 표시되지 않습니다.",
};

export function Countdown({until, onExpire}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (t >= until) onExpire();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [until, onExpire]);
  const seconds = Math.max(0, Math.ceil((until-now)/1000));
  return <span className="proxy-clock" role="timer" data-ending={seconds<=60}>
    <Clock3 size={14}/>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,"0")}</span>;
}

function LinkIdentity({row, kind}) {
  return <>
    <span className="roster-copy">
      <strong>{kind==="changed" && <><span className="proxy-old">{row.previous_name}</span> → </>}{row.name}</strong>
      <small dir="ltr">{row.url}</small>
    </span>
    <span className="proxy-kind" data-kind={kind}>{tr(status[kind])}</span>
  </>;
}

function Confirmation({rows, action, target, busy, blocked, error, submit, close}) {
  const modal = useRef(null);
  const body = useRef(null);
  const [page, jump] = useState(0);
  const size = 8;
  const part = n => rows.slice(n*size, (n+1)*size);
  const sync = action==="apply" || action==="ignore";
  const Icon = action==="private" ? LockKeyhole : action==="ignore" ? EyeOff : Globe2;
  useLayoutEffect(() => {modal.current.showModal();}, []);
  return <Dialog ref={modal} className="editor-dialog roster-dialog proxy-confirm" blocked={busy}
    aria-labelledby="proxy-confirm-title" onClose={close}>
    <div className="settings-form">
      <div className="card-heading">
        <h2 id="proxy-confirm-title">{tr("선택한 링크 검토")} · {rows.length}</h2>
        <button type="button" className="icon-button" aria-label={tr("닫기")} disabled={busy}
          onClick={()=>modal.current.close()}><X size={16}/></button>
      </div>
      <div className="roster-body" ref={body}>
        <strong className="proxy-target"><Icon size={17}/>{target}</strong>
        <p className="settings-description">{tr(effects[action])}</p>
        {sync && <div className="proxy-totals">
          {["added","changed","removed"].map(kind=>{
            const n=rows.filter(row=>row.kind===kind).length;
            return n ? <span key={kind} className="proxy-kind" data-kind={kind}>{tr(status[kind])} · {n}</span> : null;
          })}
        </div>}
        <PageSelector name={tr("선택한 링크 검토")} page={page} total={Math.ceil(rows.length/size)}
          jump={n=>{jump(n);body.current.scrollTop=0;}}
          preview={n=>({start:n*size,count:rows.length,labels:part(n).map(row=>row.name)})}/>
        <div>{part(page).map(row=><div className="proxy-item" key={row.id}>
          <LinkIdentity row={row} kind={row.kind || "added"}/>
        </div>)}</div>
      </div>
      <div className="roster-foot">
        {(blocked || error) && <p role="alert" className="form-error">{blocked || error}</p>}
        <button type="button" className="secondary-button" disabled={busy} onClick={()=>modal.current.close()}>{tr("돌아가기")}</button>
        <button type="button" className="primary-button" disabled={busy || !!blocked}
          onClick={async()=>{if(await submit(action)) close();}}>
          <CircleCheck size={15}/>{tr(actions[action])}
        </button>
      </div>
    </div>
  </Dialog>;
}

export default function ProxyReview({rows, selected, change, destination, target, busy, blocked, error, submit, refresh, meta, children}) {
  const [action, review] = useState("");
  const sync = destination==="sync";
  const picked = new Set(selected);
  const chosen = row=>picked.has(row.id);
  const locked = row=>alreadyLinked(row, destination);
  const kind = row=>row.kind || (locked(row) ? destination==="private" ? "existing" : "published" : "added");
  const filters = [
    ["all","전체"],
    ["selected","선택한 링크",chosen],
    ["added","신규",row=>kind(row)==="added"],
    ...(sync ? [["changed","이름 변경",row=>row.kind==="changed"],["removed","삭제됨",row=>row.kind==="removed"]]
      : [["locked",destination==="private" ? "이미 등록됨" : "공개 중",locked]]),
  ];
  const controls = (results, bottom) => {
    const available=results.filter(row=>!locked(row));
    const all=available.length>0 && available.every(chosen);
    const hidden=picked.size-results.filter(chosen).length;
    return <div className="proxy-choices">
      {!bottom && <div className="proxy-toggles">
        <button type="button" disabled={busy || !available.length} onClick={()=>change(toggleResults(selected, available))}>
          {tr(all ? "결과 선택 해제" : "결과 전체 선택")} · {available.length}
        </button>
        {!!picked.size && <button type="button" disabled={busy} onClick={()=>change([])}>{tr("모두 해제")}</button>}
      </div>}
      {hidden>0 && <span role="status">{countLabel("필터 밖 선택 "+hidden,hidden+" selected outside filter")}</span>}
      <button type="button" className="primary-button" disabled={busy || !picked.size || !!blocked || !target}
        onClick={()=>review(sync ? "apply" : destination)}>
        <ListChecks size={16}/>{tr("선택 검토")} · {picked.size}
      </button>
      {sync && <button type="button" className="secondary-button" disabled={busy || !picked.size || !!blocked}
        onClick={()=>review("ignore")}>{tr("반영 없이 확인")}</button>}
    </div>;
  };
  return <div className="settings-card roster-card proxy-review">
    <div className="card-heading">
      <div>
        <h2>{tr(sync ? "승인 대기 변경" : "가져올 링크 선택")} · {rows.length}</h2>
        {meta}
      </div>
      <Reload busy={busy} onClick={refresh}/>
    </div>
    {children}
    {(blocked || error) && <p className="form-error" role="alert">{blocked || error}</p>}
    {rows.length ? <Directory rows={rows} filters={filters} label="링크 검색" filterLabel="링크 상태"
      placeholder={sync ? "이름, 이전 이름 또는 주소 검색" : "이름 또는 주소 검색"} disabled={busy}
      context={row=>[row.name,row.previous_name,row.url].join(" ")} actions={controls}>
      {row=><label key={row.id} className="proxy-item" data-chosen={chosen(row)} data-locked={locked(row)}>
        <input type="checkbox" checked={chosen(row)} disabled={busy || locked(row)}
          aria-label={row.url} onChange={()=>change(toggleResults(selected,[row]))}/>
        <LinkIdentity row={row} kind={kind(row)}/>
      </label>}
    </Directory> : <p className="settings-empty">{tr(sync ? "새로운 변경이 없습니다." : "가져올 수 있는 호스트가 없습니다.")}</p>}
    {action && !!picked.size && <Confirmation action={action} rows={rows.filter(chosen)} target={target} busy={busy}
      blocked={blocked} error={error} close={()=>review("")} submit={submit}/>}
  </div>;
}
