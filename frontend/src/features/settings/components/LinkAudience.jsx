import {useState} from "react";
import {ChevronRight, UsersRound} from "lucide-react";
import {tr} from "../../../shared/lib/locale";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import {countLabel, FindField, MemberPicker, SelectionDiff, rowTitle, userStatus, userTitle} from "./Directory";
import {audience} from "./sharing";

function Preview({people}) {
  const [query,search]=useState("");
  const [limit,extend]=useState(30);
  const match=textMatcher(query);
  const results=people.filter(person=>match([person.name,...person.via].join(" ")));
  return <div className="audience-preview">
    <FindField label="공개 대상 검색" placeholder="아이디 또는 그룹 검색" value={query}
      change={v=>{search(v);extend(30);}}/>
    <div className="member-list">
      {results.slice(0,limit).map(person=>{
        const reasons=person.admin ? [tr("관리자")] : person.all ? [tr("전체 공개")] :
          [person.direct && tr("직접 지정"),...person.via].filter(Boolean);
        return <div className="audience-person" key={person.id}>
          <strong>{person.name}</strong>
          <small>{reasons.join(" · ")}</small>
        </div>;
      })}
      {results.length>limit && <button type="button" className="secondary-button" onClick={()=>extend(limit+30)}>{tr("더 보기")}</button>}
      {!results.length && <p className="settings-description">{tr("조건에 맞는 항목이 없습니다.")}</p>}
    </div>
  </div>;
}

export default function LinkAudience({link, draft, users, groups, disabled}) {
  const [tab,select]=useState("users");
  const before=audience(link,users,groups);
  const people=audience(draft,users,groups);
  const limited=draft.access_mode==="restricted";
  const preview=tab==="preview" && draft.published;
  const byId=person=>person.id;
  const tabs=[
    ["users",tr("사용자"),draft.user_ids.length],
    ["groups",tr("그룹"),draft.group_ids.length],
  ];
  return <div className="link-audience">
    <div className="audience-rule">
      <label className="checkbox-label">
        <input type="checkbox" checked={draft.published} disabled={disabled}
          onChange={e=>{draft.published=e.target.checked;select("users");}}/>
        {tr("일반 사용자에게 공개")}
      </label>
      <ThemeSelect value={draft.access_mode} label={tr("공개 대상")} disabled={disabled}
        onValueChange={v=>{draft.access_mode=v;select("users");}}
        options={[{value:"all",label:tr("모든 사용자")},{value:"restricted",label:tr("선택한 사용자·그룹만")}]}/>
    </div>
    <button type="button" className="audience-summary" disabled={!draft.published}
      aria-expanded={preview} onClick={()=>select(preview?"users":"preview")}>
      <UsersRound size={16}/>
      <span>{draft.published ? countLabel("공개 예상 "+people.length+"명",people.length+" recipients") : tr("비공개")}</span>
      <SelectionDiff before={before.map(byId)} after={people.map(byId)}/>
      {draft.published && <ChevronRight size={15}/>}
    </button>
    {preview ? <Preview people={people}/> : limited && <>
      <div className="member-tabs" role="group" aria-label={tr("공개 대상")}>
        {tabs.map(([key,title,n])=><button key={key} type="button" aria-pressed={tab===key}
          onClick={()=>select(key)}>{title} · {n}</button>)}
      </div>
      {tab==="groups"
        ? <MemberPicker key="groups" rows={groups} name={rowTitle}
            hint={group=>countLabel(group.user_ids.length+"명",group.user_ids.length+" members")}
            value={draft.group_ids} change={v=>{draft.group_ids=v;}}
            limit={200} label="그룹 검색" disabled={disabled} empty={tr("그룹 관리에서 그룹을 먼저 추가하세요.")}/>
        : <MemberPicker key="users" rows={users} name={userTitle} hint={userStatus}
            value={draft.user_ids} change={v=>{draft.user_ids=v;}}
            limit={1000} label="사용자 검색" disabled={disabled} empty={tr("표시할 사용자가 없습니다.")}/>}
    </>}
    <p className="settings-description">{tr(!draft.published ? "공개를 해제하면 이미 추가된 링크도 숨겨집니다." :
      limited && !people.some(p=>!p.admin) ? "현재 활성 관리자만 이 링크를 볼 수 있습니다." :
      "활성 계정 기준입니다. 관리자를 포함하고 겹치는 대상은 한 번만 셉니다.")}</p>
  </div>;
}
