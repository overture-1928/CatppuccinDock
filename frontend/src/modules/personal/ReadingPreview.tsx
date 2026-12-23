import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, Undo2, X } from "lucide-react";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import { Dialog } from "../../shared/core/forms";
import { recordBookmarkVisit } from "../../features/bookmarks/bookmarkActivity.js";
import { readingCursor, unchangedSaves } from "../../features/bookmarks/readingQueue.js";
import { tr } from "../../shared/lib/locale.js";
import type { TodayState } from "./useToday";

export type ReadingRun = { ids:string[]; savedAt:Record<string,number> };
type Props = {
  today:TodayState; run:ReadingRun;
  details:Map<string,{location:string; color:string; date:string; site:string}>;
  close:()=>void; marked:()=>void;
};

export function ReadingPreview({today,run,details,close,marked}:Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const [current,show] = useState(run.ids[0]);
  const [last,remember] = useState<{id:string; undo:string}>();
  const [copied,report] = useState<{id:string; success:boolean}>();
  const {later,write,restoreRead,readUndo,laterRevision,savedAt} = today;
  const present = new Set(unchangedSaves(run.ids,run.savedAt,savedAt).filter((id:string)=>details.has(id)));
  const {ids,index} = readingCursor(run.ids,current,present);
  const id = ids[index];
  const item = later.find(row=>row.id===id);
  const row = details.get(id);
  const busy = write.isPending || restoreRead.isPending;
  const undo = last && readUndo?.id===last.undo ? last : undefined;

  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    el.querySelector("a")?.focus({preventScroll:true});
    return ()=>el.close();
  },[]);
  function jump(next:number) {
    if (!busy && ids[next]) {
      report(undefined);
      show(ids[next]);
    }
  }
  function mark() {
    if (!item || busy || !laterRevision) return;
    write.mutate({method:"POST",path:"later/read",body:{ids:[id],revision:laterRevision}},{
      onSuccess:result=>{
        marked();
        if (result.read_undo_id) remember({id,undo:result.read_undo_id});
        show(ids[index+1] || ids[index-1] || id);
        report(undefined);
      },
    });
  }
  async function copy() {
    if (!item) return;
    try {
      await navigator.clipboard.writeText(item.url);
      report({id,success:true});
    } catch {
      if (address.current?.value===item.url) address.current.select();
      report({id,success:false});
    }
  }
  return createPortal(<Dialog ref={dialog} blocked={busy} onCancel={close} className="editor-dialog queue-preview"
    aria-label={tr("한 개씩 보기")} onKeyDown={e=>{
      if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
          e.target instanceof HTMLInputElement) return;
      const keys:Record<string,number>={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:ids.length-1};
      if (Object.hasOwn(keys,e.key)) {e.preventDefault();e.stopPropagation();jump(keys[e.key]);}
    }}>
    <div className="card-heading">
      <h2>{tr("한 개씩 보기")}</h2>
      <button className="icon-button" disabled={busy} aria-label={tr("닫기")} onClick={close}><X size={17}/></button>
    </div>
    {item && row ? <>
      <div className="reading-preview-title" aria-live="polite">
        <BookmarkIcon name={item.icon} style={{color:row.color}}/>
        <div><small>{row.location}</small><h3>{item.name}</h3></div>
      </div>
      <div className="reading-preview-url">
        <input ref={address} aria-label={tr("북마크 주소")} value={item.url} readOnly onFocus={e=>e.currentTarget.select()}/>
        <button className="icon-button" title={tr("주소 복사")} aria-label={tr("주소 복사")} onClick={copy}>
          {copied?.id===id && copied?.success ? <Check size={16}/> : <Copy size={16}/>}
        </button>
      </div>
      {copied?.id===id && <small role="status">{tr(copied?.success?"주소를 복사했습니다.":"선택한 주소를 직접 복사하세요.")}</small>}
      <div className="reading-preview-meta">
        <span>{row.site}</span><time dateTime={row.date}>{tr("저장일")} {row.date}</time>
      </div>
      <div className="reading-preview-actions">
        <a className="primary-button" href={item.url} target="_blank" rel="noopener noreferrer"
          onClick={e=>recordBookmarkVisit(id,e)} onAuxClick={e=>recordBookmarkVisit(id,e)}>
          {tr("새 탭에서 열기")}<ArrowUpRight size={15}/>
        </a>
        <button className="secondary-button" disabled={busy || !laterRevision} onClick={mark}>
          <Check size={15}/>{tr("읽음 처리")}
        </button>
      </div>
      <div className="reading-preview-nav">
        <button className="icon-button" disabled={busy || index===0} aria-label={tr("이전 링크")} onClick={()=>jump(index-1)}><ChevronLeft size={17}/></button>
        <span aria-live="polite">{index+1} / {ids.length}</span>
        <button className="icon-button" disabled={busy || index===ids.length-1} aria-label={tr("다음 링크")} onClick={()=>jump(index+1)}><ChevronRight size={17}/></button>
      </div>
    </> : <p role="status">{tr("목록에 남은 링크가 없습니다.")}</p>}
    {undo && <div className="reading-preview-undo" role="status">
      {tr("읽음 처리했습니다.")}
      <button disabled={busy} onClick={()=>restoreRead.mutate(undo.undo,{onSuccess:()=>show(undo.id)})}>
        <Undo2 size={14}/>{tr("실행 취소")}
      </button>
    </div>}
    {(write.error || (undo && restoreRead.error)) && <p role="alert">{write.error?.message || restoreRead.error?.message}</p>}
  </Dialog>, document.body);
}
