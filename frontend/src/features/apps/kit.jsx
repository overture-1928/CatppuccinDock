import {RecordText} from "./records/RecordText";
import {RecordList} from "./records/RecordList";
import {searchableRecord} from "./records/records";
import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js";
import {mentionsWiki,renameWiki} from "../workspace/research/reading"
import { createContext, useContext, useState, useRef, useEffect, useLayoutEffect } from "react";
import { Plus, Pencil, Trash2, X, Copy, Check, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import { compareEdit } from "./records/recordChanges";
import {EntryField} from "./records/EntryField";
import {entryFields, fieldIssue, initialFieldValue} from "./records/entry";
import { EditReview } from "./records/EditReview";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { months, unique } from "./math";

export const Context = createContext(null);
export const useApp = () => useContext(Context);
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, "0")).join("");
export const dated =
  (field = "day", asc = false) =>
  (a, b) =>
    (asc ? 1 : -1) * String(a[field]).localeCompare(b[field]);
export const stamp = (n) => new Date(n).toLocaleString(displayLocale(), { dateStyle: "short", timeStyle: "short" });
export const duration = (n) =>
  [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n % 60)]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
export const percent = (n, total) => (total ? Math.min(100, Math.round((n * 100) / total)) : 0);
export const title = (label = "이름") => ["title", label];
export const field = (id, label, type = "text", value = "", options = {}) => [
  id,
  label,
  type,
  value,
  options,
];
export const area = (id, label, required = true, placeholder = "") =>
  field(id, label, "area", "", { required, placeholder });
export const num = (id, label, value = 1, min = 0, max = 1000000000000) =>
  field(id, label, "number", value, { min, max });
export const opt = (id, label, placeholder = "") =>
  field(id, label, "text", "", { required: false, placeholder });
export function Edit({
  label,
  fields,
  row,
  defaults = {},
  prepare,
  after,
  children,
  plain = false,
  preview,
}) {
  const { openForm, editors } = useApp();
  // A resumed draft must use the mounted page's handlers and current defaults.
  useLayoutEffect(() => {
    if (row) return;
    const registry = editors.current;
    registry.set(label, { label, fields, defaults, prepare, after, preview });
    return () => registry.delete(label);
  }, [editors, row, label, fields, defaults, prepare, after, preview]);
  return (
    <button
      type="button"
      className={row || plain ? "" : "primary"}
      onClick={() => openForm({ label, fields, row, defaults, prepare, after, preview })}
      title={row && !children ? tr("수정") : undefined}
      aria-label={row && !children ? row.title + " 수정" : undefined}
    >
      {children ||
        (row ? (
          <Pencil />
        ) : (
          <>
            <Plus />
            {tr(label)}
          </>
        ))}
    </button>
  );
}
export function Form({
  label,
  fields,
  row: original,
  defaults,
  prepare,
  after,
  close,
  preview: Preview,
  source,
  snapshot,
}) {
  const [base, rebase] = useState(snapshot ?? { doc: source, row: original, values: original });
  const { doc, row, values } = base;
  const [review, setReview] = useState(snapshot?.review ?? null);
  const manual = useRef(!!snapshot?.review);
  const [expanded, expand] = useState("");
  const [issues, setIssues] = useState({});
  const formRef = useRef(null);
  function validate(name, issue) {
    setIssues(prev=>({...prev,[name]:issue}));
  }
  function applyReview(edited) {
    manual.current = true;
    rebase({ doc: review.latest, row: review.current, values: { ...values, ...edited }, adopted: true });
    titleChange(edited.title || "");
    setReview(null);
  }
  const { put,save,app,busy,message }=useApp()
  const [proposed,titleChange]=useState(values?.title || "")
  const renaming=app?.id==="wiki"&&row&&proposed.trim()&&row.title!==proposed.trim()
  const references=renaming?doc.records.filter(r=>mentionsWiki(r.body,[row.title])):[]
  const [error, setError] = useState("");
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!review) {
      const form = formRef.current;
      const first = form.elements.namedItem("title") || form.querySelector("input, textarea, select");
      first?.focus({preventScroll:true});
    }
  }, [review]);
  function dismiss() { stash(false); }
  function stash(pin) {
    if (busy) return;
    if (review) return close({ doc, row, values, review });
    const input = new FormData(ref.current.querySelector("form"));
    // Compare raw strings even for empty inputs. A draft can be incomplete.
    const changed = fields.some(field=>initialFieldValue(field,row)!==input.get(field[0]));
    if (pin && !changed) {
      setError("변경한 내용이 없습니다.");
      return;
    }
    close(changed ? { doc, row, values: Object.fromEntries(input) } : undefined, pin);
  }
  async function submit(e) {
    e.preventDefault();
    setError("");
    if (busy) return;
    const problems = {};
    let first;
    for (const el of e.currentTarget.querySelectorAll(".entry-field [name]")) {
      const problem=fieldIssue(el);
      if (problem) {
        problems[el.name]=problem;
        first ??= el;
      }
    }
    setIssues(problems);
    if (first) {
      if (expanded!==first.name) expand("");
      requestAnimationFrame(()=>{
        first.focus({preventScroll:true});
        first.closest(".entry-field")?.scrollIntoView({block:"nearest"});
      });
      return;
    }
    const data = new FormData(e.currentTarget);
    const next = { id: uid(), ...defaults, ...row };
    try {
      for (const [id, name, type, , options = {}] of fields) {
        const raw = String(data.get(id) ?? "");
        const v = type === "area" ? raw : raw.trim();
        if (options.required !== false && !v.trim()) throw Error(name + " 항목을 입력하세요.");
        next[id] = type === "number" ? Number(v) : v;
      }
      let source=doc, before=row, draft=next
      for(let attempt=0;attempt<2;attempt++){
        const record=prepare?await prepare(draft,before):draft
        let merged
        const review=latest=>{
          const check=compareEdit(fields,before,draft,latest)
          if(attempt===0 && before && !manual.current && check.current && !check.conflicts.length) merged=check
          else {
            rebase({ doc: source, row: before, values: { ...draft, "old-title": data.get("old-title") } });
            expand("");
            setReview(check);
          }
        }
        const rename=app?.id==="wiki"&&before&&before.title!==record.title
        const result=rename?await save(renameWiki(source.records,before,record,data.get("old-title")==="alias"),false,source,review):await put(record,source,review)
        if(result){after?.(record,before);close();return}
        if(!merged)return
        // Retry once with the new revision, carrying forward hidden fields and history.
        source=merged.latest
        before=merged.current
        draft={...before,...merged.values}
      }
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <Dialog
      className="editor-dialog ws-modal ws-entry"
      data-writing={!!expanded}
      data-tool={app.id}
      onKeyDown={e=>{
        if(expanded && e.key==="Escape" && !e.defaultPrevented && !e.nativeEvent.isComposing && e.keyCode!==229) {
          e.preventDefault();e.stopPropagation();
          const target = formRef.current.elements.namedItem(expanded);
          expand("");
          requestAnimationFrame(()=>{target?.focus({preventScroll:true});target?.scrollIntoView({block:"nearest"});});
        }
      }}
      ref={ref}
      aria-label={tr(row ? "항목 수정" : label)}
      blocked={busy}
      onCancel={dismiss}
    >
      <header className="card-heading">
        <span className="entry-symbol"><app.icon size={19} aria-hidden="true"/></span>
        <h2>{tr(row ? "항목 수정" : label)}</h2>
        <button disabled={busy} aria-label={tr("닫기")} onClick={dismiss}>
          <X />
        </button>
      </header>
      {review ? (
        <EditReview
          review={review}
          apply={applyReview}
          choose={(choices) => setReview({ ...review, choices })}
        />
      ) : (
        <form ref={formRef} noValidate onSubmit={submit}
          onKeyDown={(event) => {
            if (
              (event.key === "Enter" || event.key.toLowerCase()==="s") &&
              (event.ctrlKey || event.metaKey) &&
              !event.nativeEvent.isComposing && event.keyCode!==229 &&
              !event.repeat &&
              !busy
            ) {
              event.preventDefault();
              event.currentTarget.requestSubmit();
            }
          }}
        >
          <div className="entry-body">
          {snapshot && !base.adopted && doc === source && (
            <p className="edit-merged" role="status">
              닫기 전 입력을 불러왔습니다. 아직 저장되지 않았습니다.
            </p>
          )}
          {(base.adopted || doc !== source) && (
            <p className="edit-merged" role="status">
              변경 사항을 반영했습니다. 내용을 확인한 뒤 저장하세요.
            </p>
          )}
          {row?.repeat && row.repeat !== "한 번" && (
            <p>
              변경 사항이 반복 일정 전체에 적용됩니다.
              {row.exceptions && " 따로 수정하거나 건너뛴 날짜는 유지됩니다."}
            </p>
          )}
          <div className="entry-fields">
            {entryFields(fields).map(({field,paired})=>
              <EntryField key={field[0]} field={field} paired={paired} row={row} values={values}
                issue={issues[field[0]]} validate={validate} onTitle={titleChange}
                expanded={expanded} expand={expand}/>)}
          </div>
          {renaming&&<div className="hz-box"><strong>기존 참조 · {references.length}{tr("건")}</strong>
          {references.map(r=><small key={r.id}>{r.title} · {r.section}</small>)}
          <label>옛 이름 처리<select name="old-title" defaultValue={values?.["old-title"] ?? "update"}><option value="update">연결을 새 제목으로 일괄 갱신</option><option value="alias">옛 이름을 별칭으로 유지</option></select></label></div>}
          {Preview && <Preview row={row} />}
          </div>
          <div className="entry-footer">
          {(error || message?.bad) && <p role="alert">{error || message?.text}</p>}
          <div className="ws-draft-actions">
            <button type="button" disabled={busy} onClick={() => { setError(""); stash(true); }}
              title="이 브라우저 탭에만 임시 보관하고 닫기 · 로그아웃 시 삭제">
              {tr("탭에 보관")}
            </button>
            <button className="primary" disabled={busy} aria-keyshortcuts="Control+Enter Meta+Enter Control+s Meta+s" title="Ctrl / ⌘ + Enter">
              {tr(busy ? "저장 중…" : "저장")}
            </button>
          </div>
          </div>
        </form>
      )}
    </Dialog>
  );
}
export function Tools({ row, spec, children }) {
  const { remove } = useApp();
  return (
    <div className="ws-actions">
      {children}
      {spec && <Edit row={row} {...spec} />}
      <button className="danger" title={tr("삭제")} aria-label={row.title + " 삭제"} onClick={() => remove(row)}>
        <Trash2 />
      </button>
    </div>
  );
}
export function Card({ row, spec, sub, children, actions, attrs }) {
  const {last}=useApp();
  return (
    <article className="ws-card" data-resumed={last?.selected===row.id} onPointerDownCapture={e=>{
      if(!last)return;
      e.currentTarget.closest(".ws")?.querySelectorAll("[data-resumed=true]").forEach(n=>n.dataset.resumed="false");
      last.selected=row.id;e.currentTarget.dataset.resumed="true";
    }} {...attrs}>
      <header>
        <div>
          <RecordText heading lines={2}>{row.title}</RecordText>
          {sub && <small>{sub}</small>}
        </div>
        <Tools row={row} spec={spec}>
          {actions}
        </Tools>
      </header>
      {children}
    </article>
  );
}
export function CopyText({ text, label = "복사" }) {
  const { notify, compact } = useApp();
  const [copied, mark]=useState(null);
  useEffect(()=>{
    if(copied===null)return;
    const timer=setTimeout(()=>mark(null),1800);
    return ()=>clearTimeout(timer);
  },[copied]);
  const done=compact && copied===text;
  return (
    <button
      aria-live={compact?"polite":undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          if(compact)mark(text);
          notify("복사했습니다.");
        } catch {
          notify("클립보드 권한을 확인하세요.", true);
        }
      }}
    >
      {done ? <Check/> : <Copy/>}
      {done?tr("복사됨"):label}
    </button>
  );
}
export function CheckRow({ checked, action, children }) {
  return (
    <button className="ws-check" aria-pressed={checked} onClick={action}>
      <i>{checked && <Check />}</i>
      <span>{children}</span>
    </button>
  );
}
export function List(props) {
  const {app, owner, rows, last, notify}=useApp();
  return <RecordList {...props} {...{app,owner,rows,last,notify}}/>;
}
export function Bar({ spec, children }) {
  return (
    <div className="ws-bar">
      {children}
      {spec && <Edit {...spec} />}
    </div>
  );
}
export function Meter({ n, total, label }) {
  return (
    <div className="ws-meter">
      <small>
        {label} · {percent(n, total)}%
      </small>
      <progress max={Math.max(total, 1)} value={n} />
    </div>
  );
}
export function Stats({ items }) {
  return (
    <div className="ws-stats">
      {items.map(([key, value]) => (
        <div key={key}>
          <small>{key}</small>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function Bars({ items, format = String }) {
  const max = Math.max(1, ...items.map(([, v]) => Math.abs(v)));
  return (
    <section className="ws-bars">
      {items.map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <progress value={Math.abs(value)} max={max} />
          <b>{format(value)}</b>
        </div>
      ))}
    </section>
  );
}
export function Tabs({ items, value, set }) {
  return (
    <div className="ws-tabs">
      {items.map((item) => (
        <button aria-pressed={value === item} key={item} onClick={() => set(item)}>
          {item}
        </button>
      ))}
    </div>
  );
}
export function useFilter(rows, property, label = "구분") {
  const {last, app}=useApp();
  const params = new URLSearchParams(location.search);
  const target = params.get("app") === app.id && params.get("record");
  const [query, set] = useState(target ? "" : last?.query || ""),
    [group, select] = useState(target ? "" : last?.group || "");
  const input = useRef(null);
  function clear(focus=false) {
    set("");
    select("");
    if(focus)input.current?.focus();
  }
  useEffect(() => { if (target) clear(); }, [target]);
  useEffect(()=>{if(last)Object.assign(last,{query,group})},[last,query,group]);
  const match = textMatcher(query);
  const groups = property ? unique(rows.map((r) => r[property])).sort() : [];
  const active = groups.includes(group) ? group : "";
  const filtered = rows.filter(
    (r) =>
      (!active || active === r[property]) &&
      (!query || match(searchableRecord(r))),
  );
  const toolbar = (
    <>
      <label className="ws-find">
        <Search />
        <input
          type="search"
          ref={input}
          aria-label="항목 검색"
          placeholder={tr("검색")}
          value={query}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {property && (
        <select aria-label={label} value={active} onChange={(e) => select(e.target.value)}>
          <option value="">모든 {label}</option>
          {groups.filter(Boolean).map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      )}
      {(active || query) && (
        <button type="button" className="ws-reset-filter" aria-label="검색 및 분류 초기화"
          title="검색 및 분류 초기화" onClick={() => clear(true)}>
          <span role="status">{filtered.length ? filtered.length + " / " + rows.length + "개" : "검색 결과 없음"}</span>
          <X />
        </button>
      )}
    </>
  );
  return [filtered, toolbar, active, clear];
}
export function useMonth() {
  const { today } = useApp();
  const {last}=useApp();
  const [month, set] = useState(last?.month||today.slice(0, 7));
  useEffect(()=>{if(last)last.month=month},[last,month]);
  const step = (n) => set(months(month + "-01", n).slice(0, 7));
  return [
    month,
    <div key="month" className="ws-actions">
      <button aria-label={tr("이전 달")} onClick={() => step(-1)}>
        <ChevronLeft />
      </button>
      <button onClick={() => set(today.slice(0, 7))}>{month}</button>
      <button aria-label={tr("다음 달")} onClick={() => step(1)}>
        <ChevronRight />
      </button>
    </div>,
    (day) => set(day.slice(0, 7)),
  ];
}
export function Trigger({ label, action }) {
  const [value, set] = useState("");
  return (
    <form
      className="ws-inline"
      onSubmit={async (e) => {
        e.preventDefault();
        if (value.trim() && (await action(value.trim()))) set("");
      }}
    >
      <input
        aria-label={label}
        placeholder={label}
        required
        maxLength={1000}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      <button aria-label={label + " 추가"}>
        <Plus />
      </button>
    </form>
  );
}
