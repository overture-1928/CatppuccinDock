import { useEffect, useState } from "react";
import { useListSearch } from "./useListSearch";
import { FileDown, Copy, ListRestart, Plus, Search, Trash2, X } from "lucide-react";
import { ask } from "../../shared/core/confirm";
import ThemeSelect from "../../shared/ui/ThemeSelect";
import { itemCount, tr } from "../../shared/lib/locale.js";
import { taskFilters, taskMarkdown } from "../../features/widgets/taskView.js";
import { downloadText } from "../../features/bookmarks/collections.js";
import { taskCalendar } from "../../shared/lib/planner.js";
import { shift } from "../../shared/lib/calendar.js";
import { CalendarImport } from "./CalendarImport";
import type { Task, TodayState } from "./useToday";

type Props = { today: TodayState; date: string; zone:string; list:Task[]; counts:Record<string,number> };

export function TaskTools({today,date,zone,list,counts}:Props) {
  const {write,taskOptions,resetTasks,selectedDate} = today;
  const {query,status,scope,sort} = taskOptions;
  const [message,notify] = useState("");
  const search = useListSearch();
  const completed = today.tasks.length-today.remaining;
  const filtered = !!query.trim() || !!scope || status!=="all";
  const cannotClear = !!query.trim() || !!scope || !["all","done"].includes(status);
  const exportable = list.filter(t=>t.due && !t.done).length;
  const dates = [
    {value:"",label:tr("모든 기한")},
    ...(selectedDate ? [{value:selectedDate,label:selectedDate}] : []),
    {value:"overdue",label:tr("기한 지남")}, {value:"today",label:tr("오늘")},
    {value:"tomorrow",label:tr("내일")}, {value:"week",label:tr("오늘부터 7일")},
    {value:"undated",label:tr("기한 없음")},
  ];
  const suggestedDate = scope==="today" ? date : scope==="tomorrow" ? shift(date,1) : scope===selectedDate ? scope : "";
  function update(changes:Partial<typeof taskOptions>) {
    search.current?.closest("section")?.scrollTo(0,0);
    today.setTaskOptions(current=>({...current,...changes}));
    notify("");
  }
  useEffect(()=>{
    if (!message) return;
    const id = window.setTimeout(()=>notify(""),4000);
    return ()=>window.clearTimeout(id);
  },[message]);
  async function copy() {
    const markdown = taskMarkdown(list);
    try {
      await navigator.clipboard.writeText(markdown);
      notify(tr("Markdown으로 복사했습니다."));
    } catch {
      downloadText(markdown,"text/markdown;charset=utf-8","tasks.md");
      notify(tr("Markdown 파일로 저장했습니다."));
    }
  }
  async function clear() {
    if (cannotClear) return notify(tr("검색과 필터를 해제하고 전체 완료 항목을 확인하세요."));
    if (await ask(tr("완료한 할 일을 모두 휴지통으로 옮길까요?")+" · "+itemCount(completed))) {
      write.mutate({method:"DELETE",path:"tasks"});
    }
  }
  return <>
    <div className="task-controls">
      <div className="task-search">
        <Search/>
        <input ref={search} value={query} type="search" maxLength={180}
          placeholder={tr("할 일 검색")} aria-label={tr("할 일 검색")}
          onChange={e=>update({query:e.currentTarget.value})}
          onKeyDown={e=>{
            if (e.nativeEvent.isComposing) return;
            if (e.key==="ArrowDown") {
              const first = e.currentTarget.closest("section")?.querySelector<HTMLInputElement>(".task input:enabled");
              if (first) { e.preventDefault(); first.focus(); }
              return;
            }
            if (e.key!=="Escape") return;
            e.preventDefault(); e.stopPropagation();
            if (query) update({query:""}); else e.currentTarget.blur();
          }}/>
        {query && <button aria-label={tr("검색어 지우기")} onClick={()=>{update({query:""});search.current?.focus();}}><X/></button>}
      </div>
      <ThemeSelect label={tr("기한 필터")} value={scope} options={dates} onValueChange={value=>update({scope:value})}/>
      <ThemeSelect label={tr("할 일 정렬")} value={sort}
        options={[{value:"priority",label:tr("중요도순")},{value:"date",label:tr("기한순")},{value:"name",label:tr("이름순")}]}
        onValueChange={value=>update({sort:value})}/>
      <button className="task-new" aria-label={tr("할 일 추가")} disabled={write.isPending}
        onClick={()=>today.add("",suggestedDate)}><Plus/>{tr("추가")}</button>
    </div>
    <div className="task-bar">
      <div className="task-filter" role="group" aria-label={tr("할 일 필터")}>
        {Object.entries(taskFilters).map(([key,label]) =>
          <button key={key} aria-pressed={status===key} aria-label={tr(label)} title={tr(label)+" · "+itemCount(counts[key])}
            onClick={()=>update({status:key})}><span>{tr(label)}</span><small>{counts[key]}</small></button>)}
      </div>
      <div className="task-commands">
        <CalendarImport today={today} zone={zone} onImported={()=>resetTasks()}/>
        <button aria-label={tr("할 일 목록 복사")} title={tr("현재 목록을 Markdown으로 복사")+" · "+itemCount(list.length)}
          disabled={!list.length} onClick={copy}><Copy/></button>
        <button aria-label={tr("캘린더 저장")} disabled={!exportable}
          title={tr("기한이 있는 미완료 항목 저장")+" · "+itemCount(exportable)}
          onClick={()=>downloadText(taskCalendar(list),"text/calendar;charset=utf-8","tasks.ics")}><FileDown/></button>
        {completed>0 && <button className="clear-tasks" aria-label={tr("완료 항목 정리")}
          title={cannotClear ? tr("검색과 필터를 해제하고 전체 완료 항목을 확인하세요.") : tr("완료 항목 정리")+" · "+itemCount(completed)}
          disabled={write.isPending} aria-disabled={cannotClear} onClick={clear}><Trash2/></button>}
      </div>
    </div>
    {(filtered || message) && <div className="task-notice">
      <span role="status">{message || tr("검색 결과")+" · "+itemCount(list.length)}</span>
      {filtered && <button onClick={()=>{resetTasks();notify("");}}><ListRestart/>{tr("전체 보기")}</button>}
    </div>}
  </>;
}
