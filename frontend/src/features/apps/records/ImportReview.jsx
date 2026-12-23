import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { Dialog } from "../../../shared/core/forms";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import { compareRecords, differences, importProblem, mergeRecords } from "./importRecords";
import "./importReview.css";

const labels = {added:"신규",changed:"변경",retained:"현재만",same:"동일"};
const names = { title:"제목", day:"날짜", time:"시간", minutes:"분", place:"장소", repeat:"반복", exceptions:"회차",
  body:"내용", text:"내용", done:"완료", shop:"판매처", quantity:"수량", amount:"금액", category:"분류", kind:"종류",
  note:"메모", stage:"단계", project:"프로젝트", due:"기한", tags:"태그", url:"주소", aliases:"별칭" };
function value(v) {
  if (v === undefined) return "없음";
  if (v === true || v === false) return v ? "예" : "아니요";
  return typeof v === "string" ? v || "(빈 값)" : JSON.stringify(v);
}
function Diff({before, row}) {
  const [open, set] = useState(false);
  return <details onToggle={e => set(e.currentTarget.open)}>
    <summary>변경 내용</summary>
    {open && differences(before, row).map(k => <div className="import-value" key={k}>
      <strong>{Object.hasOwn(names,k) ? names[k] : k}</strong>
      <span>현재</span><code>{value(Object.hasOwn(before,k) ? before[k] : undefined)}</code>
      <span>파일</span><code>{value(Object.hasOwn(row,k) ? row[k] : undefined)}</code>
    </div>)}
  </details>;
}

export function ImportReview({ file, source, busy, app, close, save, error }) {
  const dialog = useRef(null);
  const incoming = file.records;
  const current = source.records;
  const diff = useMemo(() => compareRecords(current, incoming), [current,incoming]);
  const refreshed = source.revision !== file.revision;
  const [selected, select] = useState(() => new Set(refreshed ? [] : diff.added.map(r=>r.id)));
  const [group, switchGroup] = useState(() => Object.keys(labels).find(k => diff[k].length) || "same");
  const [query, search] = useState("");
  const [limit, more] = useState(40);
  const [replace, setReplace] = useState(false);
  const [approved, approve] = useState(false);
  const list = useRef(null);
  useLayoutEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    list.current.scrollTop = 0;
    more(40);
  }, [group, query]);
  const matches = textMatcher(query);
  const rows = diff[group].filter(r => matches(r.title + " " + (diff.before.get(r.id)?.title || "")));
  const records = replace ? incoming : mergeRecords(current,incoming,selected);
  const problem = importProblem(records, app.id);
  const canSelect = !replace && (group === "added" || group === "changed");
  const checked = rows.every(r => selected.has(r.id));
  function toggle(items, enabled) {
    const next = new Set(selected);
    for (const item of items) {
      if (enabled) next.add(item.id);
      else next.delete(item.id);
    }
    select(next);
  }
  async function apply() {
    if (await save(records, false, source, () => {})) close();
  }
  return <Dialog className="editor-dialog ws-modal import-review" ref={dialog} blocked={busy} aria-label="가져오기 검토" onCancel={close}>
    <header className="card-heading">
      <div><small>{app.name} · {file.name}</small><h2>가져오기 검토</h2></div>
      <button aria-label="닫기" disabled={busy} onClick={close}><X/></button>
    </header>
    <fieldset disabled={busy}>
      {refreshed && <p role="alert">다른 화면에서 저장해 최신 기록으로 다시 비교했습니다. 가져올 항목을 다시 선택하세요.</p>}
      <div role="group" aria-label="가져올 항목 구분">
        {Object.keys(labels).map(k => <button key={k} disabled={!diff[k].length} onClick={() => {switchGroup(k);search("");}}
          aria-pressed={group===k}>{labels[k]} {diff[k].length}</button>)}
      </div>
      <div className="import-tools">
        <input type="search" placeholder="제목 검색" aria-label="가져올 제목 검색" value={query} onChange={e => search(e.target.value)}/>
        {canSelect && <button disabled={!rows.length} onClick={() => toggle(rows,!checked)}>
          {query ? "결과 " : "전체 "}{rows.length && checked ? "해제" : "선택"} · {rows.length}
        </button>}
      </div>
      <div className="import-list" ref={list}>
        {!rows.length && <p>{query ? "일치하는 제목이 없습니다." : "비어 있는 파일입니다."}</p>}
        {rows.slice(0,limit).map(r => <div className="import-row" key={r.id}>
          {canSelect ? <label><input type="checkbox" checked={selected.has(r.id)} onChange={e => toggle([r],e.target.checked)}/>{r.title}</label>
            : <span>{r.title}</span>}
          {group==="changed" && <Diff before={diff.before.get(r.id)} row={r}/>}
        </div>)}
        {limit<rows.length && <button onClick={() => more(limit+40)}>더 보기 · {rows.length-limit}개 남음</button>}
      </div>
      <p role="status">{diff.identical ? "현재 기록과 같습니다." : replace ?
        "파일 순서로 교체합니다. 현재 기록 중 " + diff.retained.length + "개가 삭제됩니다." :
        selected.size + "개 선택 · 선택하지 않은 기존 기록은 유지합니다."}</p>
      {!diff.identical && <label><input type="checkbox" checked={replace} onChange={e => {setReplace(e.target.checked);approve(false);}}/>파일로 전체 교체</label>}
      {replace && <label className="import-danger"><input type="checkbox" checked={approved} onChange={e => approve(e.target.checked)}/>
        기존 기록 변경과 {diff.retained.length}개 삭제 확인</label>}
      {(problem || error) && <p role="alert">{problem || error}</p>}
      <footer>
        <strong>{current.length}개 → {records.length}개</strong>
        <button onClick={close}>취소</button>
        <button className="primary" disabled={diff.identical || !!problem || (replace ? !approved : !selected.size)}
          onClick={apply}><Upload/>{busy ? "저장 중…" : replace ? "전체 교체" : "선택 반영"}</button>
      </footer>
    </fieldset>
  </Dialog>;
}
