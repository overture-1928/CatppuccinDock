import {useLayoutEffect,useMemo,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Check, RotateCcw, SlidersHorizontal, X} from "lucide-react";
import {Dialog} from "../../shared/core/forms";
import {tr} from "../../shared/lib/locale";
import {scopeOptions,withinScope,type ShelfLink,type ShelfScope} from "./shelfScope";
import {DateField} from "../../shared/ui/DateField";
import "./shelf-scope.css";

type Props = {
  links:ShelfLink[];
  value:ShelfScope;
  apply:(value:ShelfScope)=>void;
  candidates?:ShelfLink[];
  zone?:string;
  disabled?:boolean;
};

export function ScopeControl(props:Props){
  const [open,show]=useState(false);
  const count=Object.values(props.value).filter(Boolean).length;
  return <>
    <button type="button" className="scope-open" data-active={count>0} aria-haspopup="dialog"
      aria-label={tr("북마크 필터")} title={tr("북마크 필터")} disabled={props.disabled}
      onClick={()=>show(true)}>
      <SlidersHorizontal size={16}/>{count>0 && <b>{count}</b>}
    </button>
    {open && createPortal(<ScopeDialog {...props} close={()=>show(false)}/>,document.body)}
  </>;
}

function ScopeDialog({links,candidates=links,value,apply,zone,close}:Props & {close:()=>void}){
  const [draft,edit]=useState(value);
  const dialog=useRef<HTMLDialogElement>(null);
  const {tabs,categories,sites,tags}=useMemo(()=>scopeOptions(links,draft.tab),[links,draft.tab]);
  const invalid=!!(draft.from && draft.until && draft.from>draft.until);
  const total=invalid ? 0 : candidates.filter(row=>withinScope(row,draft)).length;
  useLayoutEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  function field(label:string,key:"tab"|"category"|"site"|"tag",options:Map<string,string>|string[]){
    const pairs=options instanceof Map ? [...options] : options.map(v=>[v,v]);
    return <label>{tr(label)}
      <select value={draft[key] || ""} onChange={e=>{
        const next={...draft,[key]:e.target.value};
        if(key==="tab")delete next.category;
        edit(next);
      }}>
        <option value="">{tr("전체")}</option>
        {pairs.map(([id,name])=><option value={id} key={id}>{name}</option>)}
      </select>
    </label>;
  }
  return <Dialog ref={dialog} blocked={false} className="editor-dialog scope-dialog"
    aria-label={tr("북마크 필터")} onClose={e=>{e.stopPropagation();if(!e.currentTarget.open)close();}}
    onKeyDown={e=>e.stopPropagation()}>
    <header className="card-heading">
      <h2><SlidersHorizontal size={18}/>{tr("북마크 필터")}</h2>
      <button type="button" aria-label={tr("닫기")} className="icon-button" onClick={()=>dialog.current?.close()}><X size={16}/></button>
    </header>
    <form onSubmit={e=>{
      e.preventDefault();e.stopPropagation();
      if(!invalid){apply(draft);dialog.current?.close();}
    }}>
      <div className="scope-fields">
        {field("탭","tab",tabs)}
        {field("카테고리","category",categories)}
        {field("사이트","site",sites)}
        {!!tags.length && field("태그","tag",tags)}
        {zone && <>
          <small>{tr("마지막 방문일")} · {zone}</small>
          <label>{tr("시작일")}
            <DateField type="date" aria-label={tr("시작일")} value={draft.from || ""}
              onChange={e=>edit({...draft,from:e.target.value})}/>
          </label>
          <label>{tr("종료일")}
            <DateField type="date" aria-label={tr("종료일")} value={draft.until || ""}
              onChange={e=>edit({...draft,until:e.target.value})}/>
          </label>
          {invalid && <small role="alert">{tr("종료일을 시작일과 같거나 늦게 선택하세요.")}</small>}
        </>}
      </div>
      <footer>
        <button type="button" className="secondary-button" onClick={()=>edit({})}><RotateCcw size={14}/>{tr("초기화")}</button>
        <button type="submit" disabled={invalid} className="primary-button">
          <Check size={14}/>{tr("필터 적용")} <span aria-live="polite">{total}</span>
        </button>
      </footer>
    </form>
  </Dialog>;
}

export function ScopeSummary({links,value,apply,disabled}:Props){
  if(!Object.values(value).some(Boolean))return null;
  const row=links.find(r=>r.category_id===value.category);
  const label=[value.tab && links.find(r=>r.tabId===value.tab)?.tabName,
    row && (!value.tab?row.tabName+" / ":"")+row.categoryName,
    value.site,value.tag && "#"+value.tag,value.from || value.until ? (value.from||"…")+" – "+(value.until||"…") : ""]
    .filter(Boolean).join(" · ");
  return <button type="button" className="scope-summary" title={label} disabled={disabled}
    aria-label={tr("북마크 필터 해제")} onClick={()=>apply({})}>
    <span>{label || tr("북마크 필터")}</span><X size={14}/>
  </button>;
}
