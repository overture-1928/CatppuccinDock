import {ListDiff} from "../../music/queue/PlaylistReview";
import {ask} from "../../../shared/core/confirm";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useCenter} from "../center/useHub";
import {api} from "../../../shared/lib/api";

export default function Versions({book,name,title}){
  const h=useCenter(),[open,toggle]=useState(false);
  const path="hub/wave/versions/"+name;
  const history=useQuery({queryKey:["versions",h.owner,name,book.data?.revision],enabled:!!open&&!!book.data,
    queryFn:({signal})=>api(path,{signal}),gcTime:1000});
  async function restore(row){
    const data=row.values;
    if(!await ask(title+"을 이 시점으로 복원할까요? 현재 설정은 이전 버전으로 남습니다."))return;
    if(await book.save(data,"이전 버전을 복원했습니다."))toggle(false);
  }
  return <>{book.unsaved&&<div className="ds-line"><small role="alert">이 창에 저장되지 않은 {title} 변경이 남아 있습니다.</small><button disabled={h.busy} onClick={book.recover}>저장 재시도</button><button onClick={book.discard}>초안 버리기</button></div>}<details className="dx-group" open={open} onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>{title} 이전 버전</summary>
    {open&&<div className="ds-stack"><small>변경 전 기록을 최대 12개까지 보관합니다.</small>
    {history.isError?<button onClick={()=>history.refetch()}>다시 불러오기</button>:history.isPending?<small>조회 중…</small>:
      !history.data.length?<small>복원할 이전 버전이 없습니다.</small>:<>
      {history.data.map(row=>{
        if(row.invalid)return <small key={row.revision} role="alert">{new Date(row.at*1000).toLocaleString("ko-KR")} · 현재 설정과 호환되지 않아 복원을 보류했습니다.</small>;
        const v=row.values;
        return <div className="ds-line" key={row.revision}>
          <span>{new Date(row.at*1000).toLocaleString("ko-KR")}<small>{v.lists?"목록 "+v.lists.length+"개 · "+v.lists.reduce((n,r)=>n+r.tracks.length,0)+"곡":v.modes?"조합 "+v.modes.length+"개 · 지표 "+(v.formulas?.length||0)+"개":"위젯 "+v.tiles?.length+"개"}</small></span>
          {v.lists&&<ListDiff book={book} prior={v.lists}/>}
          <button disabled={h.busy} onClick={()=>restore(row)}>버전 복원</button>
        </div>
      })}
      <button disabled={h.busy} onClick={async()=>{if(await ask("저장된 이전 버전을 모두 삭제할까요? 현재 설정은 유지됩니다."))h.perform(async()=>{await api(path,{method:"DELETE"});await history.refetch()},"기록을 삭제했습니다.")}}>이전 버전 지우기</button>
      </>}
    </div>}
  </details></>
}
