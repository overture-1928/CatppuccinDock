import { useEffect, useRef } from "react";
import { Check, ChevronRight, FolderInput, Globe2, LockKeyhole, Pencil, Plus, UsersRound, X } from "lucide-react";
import { tr } from "../../../shared/lib/locale";
import { ManagePortal } from "../../dock/navigation/Portals";
import { Families } from "../../workspace/teams/Families";
import { useFormState, Dialog } from "../../../shared/core/forms";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { api } from "../../../shared/lib/api";
import BookmarkIcon from "../../../shared/ui/BookmarkIcon";
import IconPicker from "../../bookmarks/IconPicker";
import IconColorPicker from "../../bookmarks/IconColorPicker";
import { bookmarkColor } from "../../bookmarks/bookmarkColors";
import { countLabel, Directory, Reload } from "./Directory";
import LinkAudience from "./LinkAudience";
import {remainingSelection, toggleResults} from "./sharing";

const visibility=link=>!link.published?"비공개":link.access_mode==="restricted"?"대상 지정 공개":"전체 공개";
const limit=1000;
const selectedText=n=>countLabel(n+"개 선택",n+" selected");
function SiteIcon({link}){
  return <div className="roster-icon"><BookmarkIcon name={link.icon} style={{color:bookmarkColor(link)}}/></div>;
}

/** @param {import("../sections").SettingsProps & { manage?: boolean }} props */
export default function SharedLibrary({manage=false}) {
  const dialog=useRef(null);
  const ui=useFormState(()=>({
    links:[], tabs:[], users:[], groups:[], categoryId:"", error:"", notice:"",
    busy:false, loading:true, ready:false, selected:[], pending:[], target:null,
    iconBusy:false, draft:null, sequence:0,
  }));
  const path=manage?"admin/library":"library";
  const busy=ui.busy||ui.loading||ui.iconBusy;
  const picked=new Set(ui.selected);
  const linksById=new Map(ui.links.map(link=>[link.id,link]));
  const destinations=ui.tabs.flatMap(tab=>tab.categories.map(c=>({value:c.id,label:tab.name+" / "+c.name})));
  const destination=destinations.find(option=>option.value===ui.categoryId);
  function replace(links){
    ui.links=links;
    ui.selected=remainingSelection(ui.selected,links);
  }
  async function load(){
    replace(await api(path));
  }
  async function refresh(){
    ui.loading=true;
    ui.error="";
    try {
      if(manage){
        const [links,users,groups]=await Promise.all([api(path),api("admin/users"),api("admin/groups")]);
        ui.users=users;
        ui.groups=groups;
        replace(links);
      }else{
        const [links,portal]=await Promise.all([api(path),api("portal")]);
        ui.tabs=portal.tabs;
        replace(links);
      }
      ui.ready=true;
    }catch(cause){ui.error=cause.message;}
    finally{ui.loading=false;}
  }
  useEffect(()=>{void refresh();},[]);
  function open(){
    ui.error=ui.notice="";
    ui.sequence++;
    dialog.current.showModal();
  }
  function edit(link){
    ui.target=link;
    ui.draft={
      name:link.name, icon:link.icon, icon_color:link.icon_color, published:link.published,
      access_mode:link.access_mode||"all", user_ids:[...(link.user_ids||[])], group_ids:[...(link.group_ids||[])],
    };
    open();
  }
  function review(ids){
    ui.pending=[...ids];
    open();
  }
  async function submit(event){
    event.preventDefault();
    if(busy || (manage ? !ui.draft.name.trim() : !destination || !ui.pending.length || ui.pending.length>limit))return;
    ui.busy=true;
    ui.error="";
    try{
      if(manage){
        const updated=await api(path+"/"+ui.target.id,{method:"PUT",body:JSON.stringify(ui.draft)});
        ui.links=ui.links.map(link=>link.id===updated.id?updated:link);
        ui.notice=tr("공개 링크 설정을 저장했어요.");
      }else{
        const ids=new Set(ui.pending);
        const result=await api("library/add",{method:"POST",body:JSON.stringify({category_id:ui.categoryId,link_ids:ui.pending})});
        ui.selected=ui.selected.filter(id=>!ids.has(id));
        ui.notice=countLabel(destination.label+"에 "+result.added+"개 추가"+(result.duplicates?" · 중복 "+result.duplicates+"개 제외":""),
          "Added "+result.added+" to "+destination.label+(result.duplicates?" · "+result.duplicates+" duplicates skipped":""));
      }
      dialog.current.close();
      if(!manage)await refresh();
    }catch(cause){ui.error=cause.message;}
    finally{ui.busy=false;}
  }
  function selectionActions(results,bottom){
    if(bottom)return ui.selected.length>0 && <button type="button" aria-label={tr("선택한 링크 검토")} className="primary-button" disabled={busy}
      onClick={()=>review(ui.selected)}><FolderInput size={15}/>{selectedText(ui.selected.length)} · {tr("위치 선택")}</button>;
    const available=results.filter(row=>!row.added);
    const included=available.filter(row=>picked.has(row.id)).length;
    const hidden=ui.selected.length-included;
    const all=included===available.length;
    const full=hidden+available.length>limit;
    return <div className="library-actions">
      <div className="roster-buttons">
        <button type="button" disabled={busy || !available.length || (!all&&full)}
          onClick={()=>{ui.selected=toggleResults(ui.selected,available);}}>
          {tr(all&&available.length?"결과 선택 해제":"결과 선택")} · {available.length}
        </button>
        {!!ui.selected.length &&
          <button type="button" disabled={busy} onClick={()=>{ui.selected=[];}}>{tr("모두 선택 해제")}</button>}
      </div>
      {!!ui.selected.length && <button type="button" className="primary-button" disabled={busy} onClick={()=>review(ui.selected)}>
        <FolderInput size={15}/>{selectedText(ui.selected.length)} · {tr("위치 선택")}
      </button>}
      {(!!hidden || full || picked.size>=limit) && <small role="status">
        {hidden>0 && countLabel("검색 밖 선택 "+hidden+"개","Hidden selections "+hidden)}
        {(full || picked.size>=limit) && " "+tr("한 번에 1,000개까지 선택할 수 있습니다.")}
      </small>}
    </div>;
  }
  return <section className="settings-section">
    {ui.error && !dialog.current?.open && <p role="alert" className="form-error">{ui.error}</p>}
    {ui.notice && <p role="status" className="form-notice">{ui.notice}</p>}
    <div className="settings-card roster-card" aria-busy={ui.loading}>
      <div className="card-heading">
        <div>
          <h2>{tr(manage?"공개 링크 관리 목록":"허용된 공개 링크 목록")}</h2>
          <p>{tr(manage?"공개 대상을 변경하거나 링크를 숨길 수 있습니다.":"링크를 선택하고 북마크에 추가할 위치를 정하세요.")}</p>
        </div>
        <Reload busy={busy} onClick={refresh}/>
      </div>
      <Directory rows={ui.links} label="공개 링크 검색" placeholder="이름, 주소 또는 출처 검색" disabled={busy}
        filterLabel={manage?"공개 상태":"추가 상태"} context={item=>[item.name,item.url,item.source_name].join(" ")}
        filters={manage ? [
          ["","전체 링크"],["all","전체 공개",link=>link.published&&link.access_mode!=="restricted"],
          ["restricted","대상 지정 공개",link=>link.published&&link.access_mode==="restricted"],
          ["private","비공개",link=>!link.published],
        ] : [
          ["","전체 링크"],["free","추가 가능",link=>!link.added],["added","추가됨",link=>link.added],
          ["selected","선택만 보기",link=>picked.has(link.id)],
        ]}
        actions={!manage&&ui.links.length?selectionActions:undefined}
        empty={tr(ui.loading?"목록을 불러오는 중…":manage?"API 링크 가져오기에서 공개할 링크를 먼저 등록하세요.":"허용된 공개 링크가 아직 없습니다.")}>
        {link=><article key={link.id} className="roster-row link-row" data-chosen={picked.has(link.id)}>
          {!manage && <input type="checkbox" aria-label={link.name+" "+tr("선택")} checked={picked.has(link.id)}
            disabled={busy||link.added||(!picked.has(link.id)&&picked.size>=limit)}
            onChange={e=>{ui.selected=e.target.checked?[...ui.selected,link.id]:ui.selected.filter(id=>id!==link.id);}}/>}
          <SiteIcon link={link}/>
          <div className="roster-copy">
            <a href={link.url} target="_blank" rel="noopener noreferrer" title={link.name}>
              <strong>{link.name}</strong>
              <small>{link.url}</small>
            </a>
            {link.source_name && <small>{link.source_name}</small>}
          </div>
          {manage ? <div className="roster-buttons">
            <span className="link-scope" data-scope={link.published?link.access_mode:"private"}>
              {!link.published?<LockKeyhole size={13}/>:link.access_mode==="restricted"?<UsersRound size={14}/>:<Globe2 size={13}/>}
              {tr(visibility(link))}</span>
            <button aria-label={link.name+" "+tr("공개 설정")} title={tr("공개 링크 설정")} className="icon-button"
              disabled={busy} onClick={()=>edit(link)}><Pencil size={15}/></button>
          </div> :
          <button type="button" className="icon-button" disabled={busy||link.added}
            aria-label={link.name+" "+tr(link.added?"추가됨":"메인에 추가")} title={tr(link.added?"추가됨":"메인에 추가")}
            onClick={()=>review([link.id])}>{link.added?<Check size={16}/>:<Plus size={16}/>}</button>}
        </article>}
      </Directory>
    </div>
    {ui.ready && manage && <ManagePortal users={ui.users} links={ui.links}/>}
    {ui.ready && <Families manage={manage} links={ui.links} tabs={ui.tabs} reload={load}/>}
    <Dialog ref={dialog} blocked={busy} className="editor-dialog roster-dialog"
      aria-labelledby="shared-dialog-title" onClose={event=>{
        if(event.target!==event.currentTarget)return;
        ui.target=null;ui.draft=null;ui.pending=[];
        if(!ui.notice)ui.error="";
      }}>
      <form key={ui.sequence} className="settings-form" onSubmit={submit}>
        <div className="card-heading">
          <h2 id="shared-dialog-title">{tr(manage?"공개 링크 설정":"북마크에 추가")}</h2>
          <button type="button" className="icon-button" aria-label={tr("닫기")} disabled={busy} onClick={()=>dialog.current.close()}><X size={16}/></button>
        </div>
        <div className="roster-body">
          {manage && ui.target && <>
            <label>{tr("링크 이름")}
              <input value={ui.draft.name} required maxLength={120} disabled={busy}
                onChange={e=>{ui.draft.name=e.target.value;}}/>
            </label>
            <p className="settings-description">{ui.target.url}</p>
            <details className="roster-icon-options" onInvalidCapture={e=>{e.currentTarget.open=true;}}>
              <summary><BookmarkIcon name={ui.draft.icon} style={{color:bookmarkColor(ui.draft)}}/>
                {tr("아이콘과 색상")}<ChevronRight size={15}/></summary>
              <IconPicker value={ui.draft.icon} onValueChange={next=>{ui.draft.icon=next;}} searchTerm={ui.draft.name}
                color={bookmarkColor(ui.draft)} disabled={ui.busy} onBusy={next=>{ui.iconBusy=next;}}/>
              {!ui.draft.icon?.startsWith("upload:") && <IconColorPicker value={ui.draft.icon_color}
                onValueChange={next=>{ui.draft.icon_color=next;}}/>}
            </details>
            <LinkAudience link={ui.target} draft={ui.draft} users={ui.users} groups={ui.groups} disabled={busy}/>
          </>}
          {!manage && <>
            <label>{tr("추가할 위치")}
              <ThemeSelect value={destination?.value||""} label={tr("추가할 위치")} placeholder={tr("탭과 카테고리 선택")}
                onValueChange={id=>{ui.categoryId=id;}} options={destinations} disabled={busy}/>
            </label>
            {!destinations.length && <p className="settings-description">{tr("내 북마크에서 카테고리를 먼저 추가하세요.")}</p>}
            <div className="review-links">
              {ui.pending.map(id=>{
                const link=linksById.get(id);
                return link && <div key={id} className="roster-row">
                  <SiteIcon link={link}/>
                  <div className="roster-copy"><strong>{link.name}</strong><small>{link.url}</small></div>
                  <button type="button" className="icon-button" disabled={busy} aria-label={link.name+" "+tr("추가에서 제외")}
                    onClick={()=>{ui.pending=ui.pending.filter(entry=>entry!==id);}}><X size={15}/></button>
                </div>;
              })}
              {!ui.pending.length && <p className="settings-description">{tr("선택한 항목이 없습니다.")}</p>}
            </div>
          </>}
        </div>
        <div className="roster-foot">
          {ui.error && <p role="alert" className="form-error">{ui.error}</p>}
          {!manage && <span>{selectedText(ui.pending.length)}</span>}
          <button type="button" className="secondary-button" disabled={busy} onClick={()=>dialog.current.close()}>{tr("취소")}</button>
          <button className="primary-button" disabled={busy || (manage?!ui.draft?.name.trim():!destination || !ui.pending.length)}>
            {tr(manage?"공개 설정 저장":"메인에 추가")}
          </button>
        </div>
      </form>
    </Dialog>
  </section>;
}
