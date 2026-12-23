import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpToLine, ArrowUpAZ, Check, GripVertical, RotateCcw, Undo2 } from "lucide-react";
import { SortableList } from "../../shared/core/forms";
import { useCenter } from "../dock/center/useHub";
import { favoriteRows, reorderFavorites, stepFavorite } from "./favoriteShelf";
import { readingText } from "./readingQueue";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { region, tr } from "../../shared/lib/locale";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import "./favorite-shelf.css";

const same = (a,b) => a.current_tab === b.current_tab && a.order.join(" ") === b.order.join(" ");

export function FavoriteOrder({ links, back, close }) {
  const hub = useCenter();
  const current = hub.extra.favoriteShelf ?? { order:[], current_tab:false };
  const [original, baseline] = useState(current);
  const [steps, history] = useState([original]);
  const [query, filter] = useState("");
  const [limit, more] = useState(60);
  const [failed, error] = useState(false);
  const root = useRef(null);
  const draft = steps.at(-1);
  const stale = !same(original, current);
  const changed = !same(original, draft);
  const tab = hub.page.tabs.find(t => t.id === hub.activeTab);
  const ranked = favoriteRows(links, draft.order);
  const match = textMatcher(query);
  const visible = ranked.filter(row => (!draft.current_tab || row.tabId===tab?.id) &&
    (!query.trim() || match(readingText(row, row.location))));
  const locked = hub.pending || stale;
  const over = ranked.length > 4000;
  const ids = visible.map(row => row.id);
  const list = () => root.current?.querySelector(".favorite-sort-list");
  function push(next) {
    if (!locked && !same(next,draft)) history([...steps.slice(-20), next]);
    error(false);
  }
  function arrange(sequence) {
    if (!sequence || locked || over) return;
    const order = reorderFavorites(ranked, sequence);
    if (order) push({...draft, order});
  }
  function move(index,key) {
    const next = stepFavorite(ids, index, key);
    if (!next || locked || over) return;
    const position = next.indexOf(ids[index]);
    if (position >= limit) more(position+1);
    arrange(next);
    requestAnimationFrame(() => {
      list()?.querySelectorAll(".reorder-handle")[position]?.focus({preventScroll:true});
      list()?.children[position]?.scrollIntoView({block:"nearest"});
    });
  }
  function resetList() {
    more(60);
    list()?.scrollTo(0,0);
  }
  async function save() {
    if (locked || !changed) return;
    if (await hub.saveExtra({favoriteShelf:draft})) close();
    else error(true);
  }
  return <section ref={root} className="favorite-sort" aria-label={tr("즐겨찾기 순서와 표시")}>
    <div className="favorite-scope" role="group" aria-label={tr("독에 표시할 즐겨찾기")}>
      <button disabled={locked} aria-pressed={!draft.current_tab} onClick={()=>{
        push({...draft,current_tab:false});resetList();
      }}>{tr("모든 탭")}</button>
      <button disabled={locked} aria-pressed={draft.current_tab} onClick={()=>{
        push({...draft,current_tab:true});resetList();
      }}>{tr("현재 탭만")}</button>
    </div>
    <small>{draft.current_tab ? tr("탭을 바꾸면 그 탭의 즐겨찾기만 표시합니다.") : tr("어느 탭에서나 같은 즐겨찾기를 표시합니다.")}</small>
    <label className="shelf-search-label">{tr("즐겨찾기 검색")}
      <input type="search" value={query} maxLength={120} placeholder={tr("이름, 주소, 탭, 카테고리, 태그")}
        onChange={e=>{filter(e.target.value);resetList();}}/>
    </label>
    <div className="favorite-tools">
      <strong>{tr("표시 순서")} · {ids.length}</strong>
      <button disabled={locked || over || ids.length<2} onClick={()=>{
        const sorter = new Intl.Collator(region(),{numeric:true,sensitivity:"base"});
        arrange([...visible].sort((a,b)=>sorter.compare(a.name,b.name)).map(row=>row.id));
        resetList();
      }}><ArrowUpAZ size={15}/>{tr("이름순")}</button>
      <button disabled={locked || !draft.order.length} onClick={()=>{push({...draft,order:[]});resetList();}}>
        <RotateCcw size={14}/>{tr("전체 순서 초기화")}</button>
    </div>
    {over ? <small role="alert">{tr("순서 편집은 즐겨찾기 4,000개까지 지원합니다.")}</small> :
      <small>{query.trim() || draft.current_tab ? tr("보이는 항목끼리만 순서를 바꿉니다.") :
        tr("손잡이를 끌거나 위아래 방향키로 옮기세요. Home과 End로 처음과 끝으로 이동합니다.")}</small>}
    <SortableList className="favorite-sort-list" role="list" order={{kind:"favorite-order",disabled:locked || over}}
      onReorder={(_kind,_parent,sequence)=>arrange(sequence)}>
      {visible.slice(0,limit).map((link,index)=>{
        const label = link.name+" "+tr("순서 변경");
        return <div key={link.id} data-sort-id={link.id} role="listitem" aria-posinset={index+1} aria-setsize={ids.length}>
          <button className="reorder-handle" aria-label={label} title={label} disabled={locked || over}
            onKeyDown={e=>{
              if (!["ArrowUp","ArrowDown","Home","End"].includes(e.key)) return;
              e.preventDefault();e.stopPropagation();move(index,e.key);
            }}><GripVertical size={16}/></button>
          <BookmarkIcon name={link.icon} style={{color:link.displayColor}}/>
          <span className="favorite-sort-name"><strong dir="auto">{link.name}</strong><small>{link.location}</small></span>
          <button title={tr("맨 앞으로")} aria-label={link.name+" "+tr("맨 앞으로")} disabled={locked || over || !index}
            onClick={()=>move(index,"Home")}><ArrowUpToLine size={15}/></button>
          <button title={tr("위로")} aria-label={link.name+" "+tr("위로")} disabled={locked || over || !index}
            onClick={()=>move(index,"ArrowUp")}><ArrowUp size={15}/></button>
          <button title={tr("아래로")} aria-label={link.name+" "+tr("아래로")} disabled={locked || over || index===ids.length-1}
            onClick={()=>move(index,"ArrowDown")}><ArrowDown size={15}/></button>
        </div>;
      })}
    </SortableList>
    {!visible.length && <small role="status">{tr(query.trim() ? "검색 결과가 없습니다." : "표시할 즐겨찾기가 없습니다.")}</small>}
    {ids.length>limit && <button onClick={()=>more(limit+60)}>{tr("더보기")} · {ids.length-limit}</button>}
    {stale ? <div className="favorite-tools" role="alert">
      <small>{tr("다른 화면에서 순서가 바뀌었습니다.")}</small>
      <button onClick={()=>{baseline(current);history([current]);error(false);resetList();}}>{tr("최신 순서 불러오기")}</button>
    </div> : failed && hub.notice?.error && <small role="alert">{tr(hub.notice.message)}</small>}
    <div className="favorite-tools">
      <button disabled={locked || steps.length<2} onClick={()=>{history(steps.slice(0,-1));error(false);}}>
        <Undo2 size={14}/>{tr("실행 취소")}</button>
      <button disabled={hub.pending} onClick={back}>{tr("취소")}</button>
      <button className="favorite-apply" disabled={locked || !changed} onClick={save}>
        <Check size={15}/>{tr("변경 저장")}</button>
    </div>
  </section>;
}
