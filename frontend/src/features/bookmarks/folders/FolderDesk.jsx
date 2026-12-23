import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpRight, Check, Copy, FolderOpen, ListChecks, Pencil, Search, Trash2, X } from "lucide-react";
import BookmarkIcon from "../../../shared/ui/BookmarkIcon";
import { ask } from "../../../shared/core/confirm";
import { recordBookmarkVisit } from "../bookmarkActivity";
import { bookmarkColor } from "../bookmarkColors";
import { batchSize, destinations, folderSize, launchBatch, planFolder } from "../bookmarkFolders";
import { hostOf } from "../collections";
import { tr } from "../../../shared/lib/locale";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import { selectRange } from "../../search/searchSelection";
import { FolderChanges, saveFolder } from "./FolderChanges";
import { useCenter } from "../../dock/center/useHub";
import "./folder-desk.css";

function filterRows(rows, query) {
  if (!query.trim()) return rows;
  const match = textMatcher(query);
  return rows.filter(row => match([row.name, hostOf(row.url), ...(row.tags || [])].join(" ")));
}

function Filter({ value, change, adding }) {
  const ref = useRef(null);
  return <div className="folder-filter">
    <Search size={15}/>
    <input ref={ref} aria-label={tr("폴더 북마크 검색")} placeholder={tr(adding ? "북마크 찾기" : "폴더 안에서 검색")} title={tr("이름, 사이트, 카테고리, 태그 검색")}
      value={value} onChange={event => change(event.target.value)}/>
    {value && <button aria-label={tr("검색어 지우기")} onClick={() => { change(""); ref.current.focus(); }}><X size={15}/></button>}
  </div>;
}

function LinkText({ row, extra }) {
  if (!row) return <span className="folder-text"><small>{tr("사용할 수 없는 북마크")}</small></span>;
  return <>
    <BookmarkIcon name={row.icon} style={{color:bookmarkColor(row, row.position)}}/>
    <span className="folder-text">
      <strong dir="auto">{row.title}</strong>
      <small>{extra && <b>{extra} · </b>}<bdi>{hostOf(row.url)}</bdi> · {row.location}</small>
    </span>
  </>;
}

function Action({ label, children, ...props }) {
  return <button className="folder-action" aria-label={label} title={label} {...props}>{children}</button>;
}

function FolderEditor({ original, finish }) {
  const h = useCenter();
  const [name, rename] = useState(original?.name || "");
  const [ids, choose] = useState(original?.ids || []);
  const [query, filter] = useState("");
  const [all, include] = useState(false);
  const [limit, more] = useState(40);
  const [adding, expand] = useState(!original);
  const items = new Map(h.links.map(row => [row.id, row]));
  const owners = new Map(h.settings.folders.filter(f => f.name !== original?.name)
    .flatMap(f => f.ids.map(id => [id, f.name])));
  const choices = filterRows(h.links.filter(row => all || !owners.has(row.id)), query);
  const plan = planFolder(h.settings.folders, original, name, ids);
  const stale = original && h.settings.folders.find(f => f.name===original.name)?.ids.join(" ") !== original.ids.join(" ");
  const invalid = ids.some(id => !items.has(id) && !original?.ids.includes(id));
  function move(i, delta) {
    const order = [...ids];
    order.splice(i + delta, 0, ...order.splice(i, 1));
    choose(order);
  }
  async function save() {
    if (invalid || !await saveFolder(h, plan)) return;
    if (original) finish(plan.target);
    else { rename(""); choose([]); filter(""); include(false); more(40); }
  }
  async function dissolve() {
    if (stale) return;
    if (!await ask(tr("폴더를 해제할까요? 북마크는 원래 위치에 남습니다.") + " " + original.name)) return;
    if (await h.save({ folders: h.settings.folders.filter(f => f.name !== original.name) })) h.setFolder(null);
  }
  return <section className="folder-editor" aria-label={tr(original ? "폴더 편집" : "새 폴더")}>
    <div className="folder-line">
      <input placeholder={tr("폴더 이름")} aria-label={tr("폴더 이름")} value={name} maxLength={80} onChange={e => rename(e.target.value)}/>
      <span>{ids.length} / {folderSize}</span>
    </div>
    {ids.length > 0 && <ol className="folder-members" aria-label={tr("폴더 열기 순서")}>
      {ids.map((id, i) => {
        const row = items.get(id);
        const title = row?.title || tr("사용할 수 없는 북마크") + " " + (i + 1);
        return <li key={id}>
          <span>{i + 1}</span>
          <LinkText row={row} extra={owners.get(id)}/>
          <Action label={title+" "+tr("위로")} disabled={!i} onClick={() => move(i,-1)}><ArrowUp size={14}/></Action>
          <Action label={title+" "+tr("아래로")} disabled={i===ids.length-1} onClick={() => move(i,1)}><ArrowDown size={14}/></Action>
          <Action label={title+" "+tr("폴더에서 빼기")} onClick={() => choose(ids.filter(key => key !== id))}><X size={15}/></Action>
        </li>;
      })}
    </ol>}
    {original && <button aria-expanded={adding} onClick={() => expand(!adding)}>
      <ListChecks size={15}/>{tr(adding ? "목록 접기" : "북마크 더 담기")}</button>}
    {adding && <>
      <Filter adding value={query} change={v => {filter(v);more(40);}}/>
      {!!owners.size && <label><input type="checkbox" checked={all} onChange={e => include(e.target.checked)}/>{tr("다른 폴더에 있는 북마크 포함")}</label>}
      <div className="hc-list folder-choices" key={query}>
        {choices.slice(0,limit).map(row => <label key={row.id}>
          <input type="checkbox" checked={ids.includes(row.id)} disabled={!ids.includes(row.id) && ids.length>=folderSize}
            onChange={e => choose(e.target.checked ? [...ids,row.id] : ids.filter(id => id!==row.id))}/>
          <LinkText row={row} extra={owners.get(row.id)}/>
        </label>)}
        {!choices.length && <small>{tr("일치하는 북마크가 없습니다.")}</small>}
        {choices.length>limit && <button onClick={() => more(limit+40)}>{tr("더보기")} · {choices.length-limit}</button>}
      </div>
    </>}
    {invalid ? <small role="alert">{tr("사용할 수 없는 북마크")}</small> :
      (name.trim() || ids.length || original) && <FolderChanges plan={plan}/>}
    <div className="folder-line folder-save">
      {original && <>
        <button className="folder-remove" disabled={stale} onClick={dissolve}><Trash2 size={14}/>{tr("폴더 해제")}</button>
        <button onClick={() => finish(original)}>{tr("취소")}</button>
      </>}
      <button className="hc-main" disabled={!!plan.error || plan.unchanged || invalid} onClick={save}>
        {tr(original ? "변경 저장" : "폴더 만들기")}</button>
    </div>
  </section>;
}

export function FolderSettings() {
  const h = useCenter();
  return <>
    <h3>{tr("폴더와 한 번에 열기")}</h3>
    <small>{tr("원래 탭과 카테고리를 유지하면서 관련 링크를 묶습니다. 폴더를 열면 이름과 순서를 편집할 수 있습니다.")}</small>
    {h.settings.folders.map(f =>
      <button className="folder-entry" key={f.name} onClick={() => h.setFolder(f)}>
        <FolderOpen size={16}/><strong>{f.name} · {f.ids.length}{tr("개")}</strong>{tr("열기")}
      </button>)}
    <FolderEditor/>
  </>;
}

export function FolderLinks() {
  const h = useCenter();
  const [editing, edit] = useState(false);
  const folder = h.folder.smart ? h.folder : h.settings.folders.find(f => f.name === h.folder.name);
  if (!folder) return <small role="alert">{tr("폴더가 변경됐습니다. 다시 열어 주세요.")}</small>;
  if (editing) return <FolderEditor original={h.folder} finish={f => { h.setFolder(f); edit(false); }}/>;
  const byId = new Map(h.links.map(row => [row.id, row]));
  const rows = folder.ids.map(id => byId.get(id)).filter(Boolean);
  return <FolderLaunch key={JSON.stringify(rows.map(r=>[r.id,r.url]))} rows={rows} missing={folder.ids.length-rows.length}
    edit={folder.smart ? null : () => {h.setFolder(folder);edit(true);}}/>;
}

function FolderLaunch({ rows, missing, edit }) {
  const [query, filter] = useState("");
  const [ids, choose] = useState([]);
  const [limit, more] = useState(folderSize);
  const [progress, report] = useState(null);
  const [message, note] = useState("");
  const anchor = useRef(null);
  const valid = rows.filter(row => destinations([row]).links.length);
  const matches = filterRows(valid, query);
  const selected = ids.length ? matches.filter(row => ids.includes(row.id)) : matches;
  const { links, duplicates } = destinations(selected);
  const pending = progress ? progress.remaining : links;
  const displayed = progress ? pending : matches;
  const unavailable = missing + rows.length - valid.length;
  const label = progress?.blocked ? "다시 열기" : progress ? "이어서 열기" :
    ids.length ? "선택 열기" : query.trim() ? "검색 결과 열기" : "모두 열기";
  function reset(value) {
    anchor.current = null;
    more(folderSize);
    choose([]);
    filter(value);
    note("");
    report(null);
  }
  function launch(batch) {
    const { opened, remaining, blocked } = launchBatch(batch);
    for (const row of opened) recordBookmarkVisit(row.id);
    report({ remaining, blocked, total:progress?.total ?? batch.length });
    note("");
  }
  function individual(event, row) {
    if (event.type === "auxclick" && event.button !== 1) return;
    if (event.type === "click" && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (launchBatch([row]).blocked) {
        report(progress ? {...progress, blocked:true} : {total:1, remaining:[row], blocked:true});
        return;
      }
    }
    recordBookmarkVisit(row.id, event);
    if (progress) report({...progress, remaining:pending.filter(item => item.id!==row.id)});
    note("");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(pending.map(r => r.url).join("\n"));
      note(tr("클립보드에 복사했습니다."));
    } catch { note(tr("저장할 수 없습니다. 주소와 클립보드 권한을 확인하세요.")); }
  }
  const done = progress && !pending.length;
  return <section className="folder-launch" aria-label={tr("폴더 북마크")}>
    {progress ? <div className="folder-progress" role="status">
      <div className="folder-line">
        {done && <Check size={16}/>}
        <strong>{tr("새 탭 열기")} · {progress.total - pending.length} / {progress.total}</strong>
        <button onClick={() => reset("")}>{tr("목록으로")}</button>
      </div>
      <progress max={progress.total} value={progress.total-pending.length}/>
      {progress.blocked && !done && <small>{tr("새 탭이 차단됐습니다. 남은 링크를 하나씩 열거나 팝업을 허용한 뒤 다시 시도하세요.")}</small>}
    </div> : <>
      <div className="folder-line folder-find">
        {valid.length>1 ? <Filter value={query} change={reset}/> : <strong>{tr("북마크")} · {valid.length}</strong>}
        {edit && <button onClick={edit}><Pencil size={14}/>{tr("폴더 편집")}</button>}
      </div>
      {unavailable>0 && <small>{tr("사용할 수 없는 북마크")} · {unavailable}</small>}
    </>}
    {displayed.length>0 ? <div className="folder-items" key={progress ? "pending" : "results-"+query}>
      {displayed.slice(0,limit).map(row => <div key={row.id} data-selected={!progress && ids.includes(row.id)}>
        {!progress && valid.length>1 && <label title={tr("Shift로 범위 선택")}>
          <input type="checkbox" aria-label={row.title+" "+tr("선택")} checked={ids.includes(row.id)}
            onChange={event => {
              choose(selectRange(ids, matches, anchor.current, row.id, event.nativeEvent.shiftKey, matches.length).ids);
              anchor.current = row.id;
              note("");
            }}/>
        </label>}
        <a className="hc-link" href={row.url} rel="noopener noreferrer" target="_blank" title={row.url}
          onClick={e => individual(e,row)} onAuxClick={e => individual(e,row)}>
          <LinkText row={row}/><ArrowUpRight size={16}/>
        </a>
      </div>)}
      {displayed.length>limit && <button onClick={()=>more(limit+folderSize)}>{tr("더보기")} · {displayed.length-limit}</button>}
    </div> : !progress && !!valid.length && <small role="status">{tr("일치하는 북마크가 없습니다.")}</small>}
    {!progress && duplicates>0 && <small>{tr("같은 주소는 한 번만 엽니다.")} · {duplicates}</small>}
    {!!pending.length && <div className="folder-line folder-controls">
      {ids.length>0 && !progress ? <button onClick={() => reset(query)}>{tr("선택 해제")} · {ids.length}</button> :
        <small>{progress ? tr("남은 링크") : tr("열 주소")} · {pending.length}</small>}
      <Action label={tr(progress ? "남은 주소 복사" : "주소 복사")} onClick={copy}><Copy size={15}/></Action>
      <button className="hc-main" onClick={() => launch(pending)}>
        {tr(pending.length>batchSize ? "10개씩 열기" : label)}<ArrowUpRight size={16}/>
      </button>
    </div>}
    {message && <small role="status">{message}</small>}
  </section>;
}
