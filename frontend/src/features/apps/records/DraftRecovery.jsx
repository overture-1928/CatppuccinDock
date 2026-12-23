import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { FilePenLine, List, Pin, RotateCw, Undo2, X } from "lucide-react";
import { Dialog } from "../../../shared/core/forms";
import { tr } from "../../../shared/lib/locale.js";
import { apps } from "../catalog";
import { useDrafts } from "./drafts";
import { stamp } from "../kit";
import "./draftRecovery.css";

const name = item => String(item.values.title ?? "").trim() || item.row?.title || tr(item.label);
const retention = item => item.pinned ? "이 탭에서 새로고침 후에도 유지" : "새로고침하면 사라집니다";

export function DraftLinks() {
  const { items } = useDrafts();
  if (!items.length) return null;
  const counts = new Map();
  for (const item of items) counts.set(item.app, (counts.get(item.app) || 0) + 1);
  return (
    <nav className="tool-drafts" aria-label="초안이 있는 앱">
      <span><FilePenLine size={14} />이어 쓰기</span>
      {Array.from(counts, ([id, count]) => {
        const app = apps.find(a => a.id === id);
        return app && <Link key={id} to={"?app=" + id}>{tr(app.name)} <b>{count}</b></Link>;
      })}
    </nav>
  );
}

function DraftList({ items, resume, close }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return <Dialog className="editor-dialog ws-modal ws-draft-list" ref={ref} aria-label="초안 목록" blocked={false} onCancel={close}>
    <header className="card-heading">
      <h2>초안 목록</h2>
      <button aria-label="닫기" onClick={close}><X /></button>
    </header>
    <small>최근 초안 3개와 이 탭에 보관한 초안 3개까지 이어 쓸 수 있어요. 로그아웃하면 모두 지워집니다.</small>
    {items.map(item => (
      <button key={item.editorId} className="ws-draft-item" onClick={() => { close(); resume(item); }}>
        {item.pinned ? <Pin /> : <FilePenLine />}
        <span><strong>{name(item)}</strong>
          <small>{item.row ? "수정" : "추가"} · {stamp(item.updated)} · {item.pinned ? "탭에 보관" : "임시"}</small>
        </span>
      </button>
    ))}
  </Dialog>;
}

export function DraftRecovery({ app, resume, busy, notify }) {
  const { items, update, cycle } = useDrafts();
  const [removed, remember] = useState(null);
  const [open, show] = useState(false);
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => remember(null), 8000);
    return () => clearTimeout(timer);
  }, [removed]);
  const drafts = items.filter(d => d.app === app);
  const [first] = drafts;
  function change(previous, next) {
    try {
      update(previous, next);
      remember(next ? null : previous);
      if (previous && next) notify(next.pinned
        ? "이 탭에 보관했습니다. 새로고침해도 남고 로그아웃하면 지워집니다."
        : "보관을 해제했습니다. 새로고침하면 사라집니다.");
    } catch (error) {
      notify(error.message, true);
    }
  }
  return <>
    {first && <div className="ws-drafts" role="group" aria-label="닫은 편집창">
      <button type="button" disabled={busy} className="ws-resume" aria-label="작성 이어가기"
        title={name(first) + " · " + retention(first)} onClick={() => resume(first)}>
        <FilePenLine size={14} /><b>이어 쓰기</b><span>{name(first)}</span>
      </button>
      {drafts.length > 1 && <button type="button" aria-label="다음 초안" title="다음 초안 보기" onClick={() => cycle(first)}>
        <RotateCw size={13} />{drafts.length}{tr("개")}
      </button>}
      <button type="button" disabled={busy} aria-label="초안 목록" title="초안 목록" onClick={() => show(true)}><List /></button>
      <button type="button" aria-label="새로고침 후에도 유지" aria-pressed={first.pinned}
        title={first.pinned ? "탭 보관 해제" : "새로고침 후에도 이 탭에 보관"} onClick={() => change(first, { ...first, pinned: !first.pinned })}>
        <Pin />
      </button>
      <button type="button" aria-label="초안 지우기" title="이 초안 지우기" onClick={() => change(first, null)}><X /></button>
    </div>}
    {removed && <div className="ws-drafts" role="status">
      <span>초안을 지웠습니다.</span>
      <button onClick={() => change(null, removed)}><Undo2 />삭제 취소</button>
    </div>}
    {open && <DraftList items={drafts} resume={resume} close={() => show(false)} />}
  </>;
}
