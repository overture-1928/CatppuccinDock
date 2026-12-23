import { useEffect, useRef } from "react";
import { Pencil, Plus, Trash2, UsersRound, X } from "lucide-react";
import { ask } from "../../../shared/core/confirm";
import { useFormState, Dialog } from "../../../shared/core/forms";
import { tr } from "../../../shared/lib/locale";
import { api } from "../../../shared/lib/api";
import { Directory, MemberPicker, Reload, SelectionDiff, countLabel, userStatus, userTitle } from "./Directory";

export default function GroupManager() {
  const dialog=useRef(null);
  const ui=useFormState(()=>({
    groups:[],users:[],busy:false,loading:true,error:"",notice:"",target:null,
    sequence:0,draft:{name:"",user_ids:[]},
  }));
  async function load(){
    ui.loading=true;
    ui.error="";
    try{
      const [groups,users]=await Promise.all([api("admin/groups"),api("admin/users")]);
      ui.groups=groups;
      ui.users=users;
    }catch(error){
      ui.error=error.message;
    }finally{ui.loading=false;}
  }
  useEffect(()=>{void load();},[]);
  function edit(group=null){
    ui.target=group;
    ui.draft={name:group?.name||"",user_ids:[...(group?.user_ids||[])]};
    ui.sequence++;
    ui.error=ui.notice="";
    dialog.current.showModal();
  }
  async function save(event){
    event.preventDefault();
    if(ui.busy || !ui.draft.name.trim())return;
    ui.busy=true;
    ui.error="";
    try {
      await api("admin/groups"+(ui.target?"/"+ui.target.id:""),{
        method:ui.target?"PUT":"POST",body:JSON.stringify(ui.draft),
      });
      dialog.current.close();
      ui.notice=tr("그룹을 저장했어요. 링크 접근 권한에 바로 반영됩니다.");
      await load();
    }catch(error){
      ui.error=error.message;
    }finally{ui.busy=false;}
  }
  async function remove(group){
    if(!await ask(countLabel("‘"+group.name+"’ 그룹을 삭제할까요? 이 그룹을 통해서만 허용된 링크는 구성원에게 숨겨집니다.",
      "Delete ‘"+group.name+"’? Members will lose access to links granted only through this group.")))return;
    ui.busy=true;
    ui.error=ui.notice="";
    try {
      await api("admin/groups/"+group.id,{method:"DELETE"});
      await load();
    }catch(error){
      ui.error=error.message;
    }finally{ui.busy=false;}
  }
  const busy=ui.loading||ui.busy;
  const users=new Map(ui.users.map(user=>[user.id,user]));
  const members=group=>group.user_ids.map(id=>users.get(id)).filter(Boolean);
  const count=n=>countLabel(n+"명",n+" members");
  return <section className="settings-section">
    <div className="management-toolbar">
      <p className="settings-description">{tr("그룹을 만들고 사용자를 배정하세요. 공개 링크 관리에서 그룹별로 허용할 링크를 지정할 수 있습니다. 관리자는 모든 공개 링크를 확인할 수 있습니다.")}</p>
      <div className="inline-actions">
        <Reload busy={busy} onClick={load}/>
        <button className="primary-button" disabled={busy || !ui.users.length} onClick={()=>edit()}><Plus size={15}/>{tr("그룹 추가")}</button>
      </div>
    </div>
    {ui.error && !dialog.current?.open && <p role="alert" className="form-error">{ui.error}</p>}
    {ui.notice && <p role="status" className="form-notice">{ui.notice}</p>}
    <div className="settings-card roster-card" aria-busy={ui.loading}>
      <Directory rows={ui.groups} label="그룹 검색" filterLabel="구성원 필터" placeholder="그룹 이름이나 구성원 검색"
        context={group=>[group.name,...members(group).map(userTitle)].join(" ")}
        filters={[["","전체 그룹"],["empty","빈 그룹",g=>!g.user_ids.length],
          ["inactive","비활성 계정 포함",g=>members(g).some(u=>!u.active)]]}
        empty={tr(ui.loading?"목록을 불러오는 중…":"등록한 그룹이 없습니다.")}>
        {group=>{
          const people=members(group);
          return <article key={group.id} className="roster-row">
            <div className="roster-icon" data-tone="blue"><UsersRound size={18}/></div>
            <div className="roster-copy">
              <strong>{group.name}</strong>
              <small>{count(people.length)}{people.length>0 && " · "+people.slice(0,3).map(userTitle).join(", ")}
                {people.length>3 && " +"+(people.length-3)}</small>
            </div>
            <div className="roster-buttons">
              <button className="icon-button" title={tr("그룹 수정")} aria-label={group.name+" "+tr("그룹 수정")}
                disabled={busy} onClick={()=>edit(group)}><Pencil size={15}/></button>
              <button className="icon-button danger" title={tr("그룹 삭제")} aria-label={group.name+" "+tr("그룹 삭제")}
                disabled={busy} onClick={()=>remove(group)}><Trash2 size={15}/></button>
            </div>
          </article>;
        }}
      </Directory>
    </div>
    <Dialog ref={dialog} blocked={ui.busy} onClose={()=>{if(!ui.notice)ui.error="";}} aria-labelledby="group-editor-title" className="editor-dialog roster-dialog">
      <form className="settings-form" onSubmit={save}>
        <div className="card-heading">
          <h2 id="group-editor-title">{tr(ui.target?"그룹 수정":"그룹 추가")}</h2>
          <button type="button" className="icon-button" aria-label={tr("닫기")} disabled={ui.busy} onClick={()=>dialog.current.close()}><X size={16}/></button>
        </div>
        <div className="roster-body">
          <label>{tr("그룹 이름")}
            <input value={ui.draft.name} required maxLength={80} disabled={ui.busy} onChange={e=>{ui.draft.name=e.target.value;}}/>
          </label>
          <MemberPicker key={ui.sequence} rows={ui.users} name={userTitle} hint={userStatus}
            value={ui.draft.user_ids} change={next=>{ui.draft.user_ids=next;}} limit={1000}
            label="사용자 검색" disabled={ui.busy} empty={tr("표시할 사용자가 없습니다.")}/>
        </div>
        <div className="roster-foot">
          {ui.error && <p role="alert" className="form-error">{ui.error}</p>}
          <span>{count(ui.draft.user_ids.length)} <SelectionDiff before={ui.target?.user_ids||[]} after={ui.draft.user_ids}/></span>
          <button type="submit" className="primary-button" disabled={ui.busy||!ui.draft.name.trim()}>{tr("그룹 저장")}</button>
        </div>
      </form>
    </Dialog>
  </section>;
}
