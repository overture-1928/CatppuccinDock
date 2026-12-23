import LinkRecovery from "../../bookmarks/LinkRecovery";
import { History, RefreshCw, Trash2, Clock3, Undo2, ListChecks, ArrowLeft } from "lucide-react";
import {ask} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {language,tr} from "../../../shared/lib/locale.js";
import { trashView, recoverable, soon } from "./trashView";
import { PageSelector } from "../../../shared/core/PageSelector";
import "./restore.css";
import { useEffect, useRef } from "react";
import { useFormState } from "../../../shared/core/forms";
import { api } from "../../../shared/lib/api.js";
export default function TrashManager() {
  const ui = useFormState(() => ({
    query:"", kind:"", expiring:false, recovery:null, sort:"", reviewing:false, index:0, previous:0,
    items: [], run:null,
    error: "",
    notice: "", incomplete:false,
    busy: false, ready: false, selected: [], failures: [],
  }));
  const labels = {
    tab: "탭", tasks:"할 일", "task-import":"할 일 가져오기", "read-later":"나중에 보기",
    category: "카테고리",
    bookmark: "북마크",
    order: "순서 변경",
    replace: "덮어쓰기 복원",
    bookmarks: "북마크 일괄 삭제",
    "bookmark-import": tr("북마크 가져오기"),
    "bookmark-edit": "북마크 일괄 편집",
  };
  const mounted = useRef(false);
  const list = useRef(null);
  const progress=useRef(null);
  function jump(i) {
    ui.index = i;
    requestAnimationFrame(() => list.current?.scrollIntoView({block:"start"}));
  }
  function review(next) {
    if (next) ui.previous = page;
    ui.index = next ? 0 : ui.previous;
    ui.reviewing = next;
  }
  function pick(ids) {
    ui.selected = ids;
    if (ui.reviewing && !ids.length) review(false);
  }
  async function load(signal) {
    ui.busy = true;
    ui.error = "";
    try {
      const items = await api("trash", {signal});
      if (signal?.aborted) return;
      ui.items = items;
      pick(ui.selected.filter(id => items.some(item => item.id === id && recoverable(item))));
      ui.failures = ui.failures.filter(f => items.some(item => item.id === f.id));
      ui.ready = true;
    } catch(e) {
      if (!signal?.aborted) ui.error = "목록을 갱신하지 못했습니다. " + e.message;
    } finally {
      if (!signal?.aborted) ui.busy = false;
    }
  }
  function removeItem(id) {
    ui.items = ui.items.filter(item => item.id !== id);
    pick(ui.selected.filter(key => key !== id));
    ui.failures = ui.failures.filter(f => f.id !== id);
  }
  async function restoreSelected(target, retry=false) {
    if(ui.busy || !target.length)return;
    const hidden=target.filter(item=>!eligible.has(item.id)).length;
    const prompt=language()==="en"
      ? (retry ? "Retry restoring " : "Restore ")+target.length+" selected items?"+
        (hidden ? "\nIncludes "+hidden+" outside this search." : "")+
        "\nTabs and categories are restored first. Failed items remain in the trash."
      : (retry ? "선택한 실패 항목 " : "선택한 ")+target.length+"건을 복원할까요?"+
        (hidden ? "\n검색 밖 선택 "+hidden+"건도 포함합니다." : "")+
        "\n탭과 카테고리부터 복원하며 실패한 항목은 휴지통에 남습니다.";
    if(!await ask(prompt) || !mounted.current || ui.busy)return;
    ui.busy=true;
    ui.error="";
    ui.notice="";
    const requested=new Set(target.map(item=>item.id));
    ui.failures=ui.failures.filter(f=>!requested.has(f.id));
    let count=0, failed=0;
    ui.run={total:target.length,index:0,label:"",stop:false};
    requestAnimationFrame(()=>progress.current?.scrollIntoView({block:"nearest"}));
    for(const [index,item] of target.entries()) {
      if(!mounted.current)return;
      if(ui.run.stop)break;
      ui.run.index=index+1;
      ui.run.label=item.label;
      try {
        await api("trash/"+item.id+"/restore",{method:"POST"});
        removeItem(item.id);
        count++;
      } catch(e) {
        failed++;
        ui.failures.push({id:item.id,label:item.label,message:e.message});
        if(!e.status || e.status>=500 || e.status===401 || e.status===429)break;
      }
    }
    if(!mounted.current)return;
    const left=target.length-count-failed;
    const stopped=ui.run.stop && left>0;
    ui.run=null;
    ui.incomplete=!!(left || failed);
    ui.notice=language()==="en"
      ? (stopped?"Stopped · ":"")+count+" restored"+(failed?" · "+failed+" failed":"")+(left?" · "+left+" pending":"")
      : (stopped?"중단됨 · ":"")+count+"건 복원 완료"+(failed?" · "+failed+"건 실패":"")+(left?" · "+left+"건 미처리":"");
    await load();
  }
  async function act(item, restore) {
    if (restore && item.kind === "bookmark-import" && !await ask(tr("가져온 북마크를 목록에서 지우고 가져오기를 취소할까요?"))) return;
    if (restore && item.kind === "task-import" && !await ask("가져온 할 일을 목록에서 지우고 가져오기를 취소할까요?")) return;
    if (!restore && !await ask(`‘${item.label}’ 항목을 영구 삭제할까요?`)) return;
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    ui.incomplete = false;
    try {
      await api(`trash/${item.id}${restore ? "/restore" : ""}`, {
        method: restore ? "POST" : "DELETE",
      });
      removeItem(item.id);
      ui.notice = restore && item.kind === "bookmark-import" ? tr("북마크 가져오기를 취소했습니다.") : restore && item.kind === "task-import" ? "할 일 가져오기를 취소했습니다." : restore ? "복원했습니다." : "영구 삭제했어요.";
      await load();
    } catch (e) {
      ui.error = e.message;
    } finally {
      ui.busy = false;
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    mounted.current = true;
    void load(controller.signal);
    return () => {mounted.current = false; controller.abort();};
  }, []);
  const now = Date.now()/1000;
  const {rows,results,eligible,outside,review:checking,visible,all,page,total,preview} = trashView(ui,now);
  const failedIds=new Set(ui.failures.map(row=>row.id));
  const retryRows=rows.filter(row=>failedIds.has(row.id));
  const pageIds=visible.filter(recoverable).map(row=>row.id);
  const pageSelected=pageIds.filter(id=>ui.selected.includes(id)).length;
  const filtered = !!(ui.query || ui.kind || ui.expiring);
  return (
    <section className="settings-section trash-section">
      {ui.error ? (
        <p role="alert" className="form-error">
          {ui.error} <button className="secondary-button" disabled={ui.busy} onClick={()=>load()}>다시 시도</button>
        </p>
      ) : null}
      {ui.run && <div className="trash-progress" ref={progress}>
        <div role="status">
          <strong>{tr(ui.run.stop?"현재 항목 처리 후 중단합니다.":"복원 중")} · {ui.run.index} / {ui.run.total}</strong>
          <span title={ui.run.label}>{ui.run.label}</span>
        </div>
        {ui.run.index<ui.run.total && <button type="button" className="secondary-button" disabled={ui.run.stop}
          onClick={()=>{ui.run.stop=true;}}>{tr("여기까지 복원")}</button>}
        <progress aria-label={tr("복원 진행률")} max={ui.run.total} value={Math.max(0,ui.run.index-1)}/>
      </div>}
      {ui.notice ? (
        <p role="status" className="form-notice" data-incomplete={ui.incomplete}>
          {ui.notice}
        </p>
      ) : null}
      {!!ui.failures.length && !ui.run && <div className="trash-retry">
        <ul className="form-error trash-failures" role="alert">
          {ui.failures.map(f=><li key={f.id}><strong>{f.label}</strong> · {f.message}</li>)}
        </ul>
        {!!retryRows.length && <button type="button" className="secondary-button" disabled={ui.busy}
          onClick={()=>restoreSelected(retryRows,true)}><RefreshCw size={14}/>{tr("선택한 실패 항목 재시도")} · {retryRows.length}</button>}
      </div>}
      <div className="trash-head">
        <small>{tr("30일 보관 · 최대 100건")}</small>
        <button type="button" className="secondary-button" disabled={ui.busy} onClick={()=>{ui.recovery="";}}>
          <History size={15}/>{tr("북마크 복구")}
        </button>
        <button type="button" className="secondary-button" disabled={ui.busy}
          aria-label={tr("휴지통 새로고침")} title={tr("휴지통 새로고침")} onClick={()=>load()}><RefreshCw size={14}/></button>
      </div>
      {!ui.ready && ui.busy && <p role="status">{tr("휴지통을 불러오는 중…")}</p>}
      {ui.ready && <div className="settings-card trash-list" ref={list} aria-busy={ui.busy}>
        {!checking && <>
          <div className="trash-filters">
            <input type="search" aria-label={tr("휴지통 검색")} placeholder={tr("휴지통 검색")}
              disabled={ui.busy} value={ui.query} onChange={e=>{ui.index=0;ui.query=e.target.value;}}/>
            <select aria-label={tr("작업 종류")} disabled={ui.busy} value={ui.kind} onChange={e=>{ui.index=0;ui.kind=e.target.value;}}>
              <option value="">{tr("모든 작업")}</option>
              {Object.entries(labels).map(([id,label])=><option key={id} value={id}>{tr(label)}</option>)}
            </select>
            <select aria-label={tr("휴지통 정렬")} disabled={ui.busy} value={ui.sort} onChange={e=>{ui.index=0;ui.sort=e.target.value;}}>
              <option value="">{tr("최신순")}</option>
              <option value="expiry">{tr("만료 임박순")}</option>
              <option value="name">{tr("이름순")}</option>
            </select>
          </div>
          <div className="trash-options">
            <span role="status">{results.length} / {ui.items.length}</span>
            <label><input type="checkbox" disabled={ui.busy} checked={ui.expiring}
              onChange={e=>{ui.index=0;ui.expiring=e.target.checked;}}/>
              {tr("7일 내 만료 (")}{ui.items.filter(item=>soon(item,now)).length})</label>
            {filtered && <button disabled={ui.busy} onClick={()=>{ui.index=0;ui.query="";ui.kind="";ui.expiring=false;}}>
              {tr("필터 초기화")}
            </button>}
          </div>
        </>}
        <div className="trash-nav">
        {(!!eligible.size || !!rows.length) && <div className="trash-actions">
          {checking ? <button className="secondary-button" disabled={ui.busy} onClick={()=>review(false)}>
            <ArrowLeft size={14}/>{tr("목록으로")}</button> :
            !!eligible.size && <button className="secondary-button" disabled={ui.busy}
              aria-label={tr(all?"선택 해제":"복원 가능 항목 선택")} onClick={()=>{
                pick(all ? ui.selected.filter(id=>!eligible.has(id)) : [...new Set([...ui.selected,...eligible])]);
              }}>{tr(all?"선택 해제":"결과 선택")} · {eligible.size}</button>}
          {!!rows.length && <>
            {!checking && <button className="secondary-button" disabled={ui.busy} onClick={()=>review(true)}>
              <ListChecks size={15}/>{tr("선택 검토")}</button>}
            {outside>0 && <button className="secondary-button" disabled={ui.busy}
              onClick={()=>pick(ui.selected.filter(id=>eligible.has(id)))}>
              {tr("검색 밖 선택 해제")} · {outside}</button>}
            {checking && <button className="secondary-button" disabled={ui.busy} onClick={()=>pick([])}>{tr("선택 초기화")}</button>}
            <button className="primary-button" disabled={ui.busy} onClick={()=>restoreSelected(rows)}>
              {tr("선택 복원")} · {rows.length}</button>
          </>}
        </div>}
        {!checking && total>1 && pageIds.length>0 && <label className="trash-page-select">
          <input type="checkbox" disabled={ui.busy} checked={pageSelected===pageIds.length}
            ref={el=>{if(el)el.indeterminate=pageSelected>0&&pageSelected<pageIds.length;}}
            onChange={e=>pick(e.target.checked?[...new Set([...ui.selected,...pageIds])]:ui.selected.filter(id=>!pageIds.includes(id)))}/>
          {tr("이 페이지 선택")} <span>{pageSelected} / {pageIds.length}</span>
        </label>}
        {total>1 && <div className="trash-page">
          <PageSelector name={tr("휴지통 페이지")} {...{page,total,preview,jump}}/>
        </div>}
        </div>
        {checking && <p className="trash-tip">{tr("복원 순서입니다. 제외할 항목은 체크를 해제하세요.")}</p>}
        {visible.map(item=>{
          const undo=["order","replace","bookmark-edit","task-import","bookmark-import"].includes(item.kind);
          const picked=ui.selected.includes(item.id);
          const expiry=new Date(item.expires_at*1000);
          return <article key={item.id} className="trash-row" data-picked={picked} data-failed={failedIds.has(item.id)}>
            <div className="trash-name">
              {recoverable(item) && <label className="trash-check">
                <input type="checkbox" disabled={ui.busy} aria-label={item.label+" "+tr("복원 선택")} checked={picked}
                  onChange={e=>pick(e.target.checked?[...ui.selected,item.id]:ui.selected.filter(id=>id!==item.id))}/>
              </label>}
              <div>
                <strong>{item.label}</strong>
                {failedIds.has(item.id)&&<small className="trash-failed">{tr("복원 실패")}</small>}
                <small>{tr(labels[item.kind] || item.kind)} · {new Date(item.created_at * 1000).toLocaleString(displayLocale(),{dateStyle:"short",timeStyle:"short"})}</small>
              </div>
            </div>
            <time dateTime={expiry.toISOString()} data-soon={soon(item,now)} title={expiry.toLocaleString(displayLocale())}>
              <Clock3 size={13}/> {expiry.toLocaleDateString(displayLocale())} {tr("만료")}
            </time>
            {checking ? <span className="outside-result">{!eligible.has(item.id) && tr("검색 범위 밖")}</span> :
              <div className="trash-row-actions">
                {["tab","category","bookmarks","bookmark","read-later"].includes(item.kind) &&
                  <button className="trash-link-pick" disabled={ui.busy} aria-label={item.label+" "+tr("링크 고르기")}
                    onClick={()=>{ui.recovery=item.id;}}>{tr("링크 고르기")}</button>}
                <button aria-label={item.label+" "+tr(["bookmark-import","task-import"].includes(item.kind)?"취소":"복원")}
                  disabled={ui.busy} className="secondary-button" onClick={()=>act(item,true)}>
                  <Undo2 size={14}/>{tr(undo?"되돌리기":"복원")}
                </button>
                <button aria-label={item.label+" "+tr("영구 삭제")} title={tr("영구 삭제")} disabled={ui.busy}
                  className="secondary-button danger" onClick={()=>act(item,false)}><Trash2 size={15}/></button>
              </div>}
          </article>;
        })}
        {!visible.length && <p className="settings-empty">{ui.items.length ? tr("해당하는 항목이 없습니다.") : tr("휴지통이 비어 있습니다.")}</p>}
        {total>1 && <div className="trash-page">
          <PageSelector name={tr("휴지통 하단 페이지")} {...{page,total,preview,jump}}/>
        </div>}
        {!!ui.items.length && <small className="trash-tip">{tr("상위 탭과 카테고리가 먼저 복원됩니다. 덮어쓰기는 이후 편집이 없을 때만 되돌릴 수 있습니다.")}</small>}
      </div>}
      {ui.recovery!==null && <LinkRecovery initialEntry={ui.recovery} onClose={()=>{ui.recovery=null;}}
        onRestored={async ({count,entries})=>{
          ui.recovery=null;
          ui.incomplete=false;
          ui.notice=count+tr("개 링크를 복구했습니다.");
          pick(ui.selected.filter(id=>!entries.includes(id)));
          ui.failures=ui.failures.filter(item=>!entries.includes(item.id));
          await load();
        }}/>}
    </section>
  );
}
