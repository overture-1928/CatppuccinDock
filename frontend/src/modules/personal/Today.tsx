import {DateField} from "../../shared/ui/DateField";
import {ask as askUser} from "../../shared/core/confirm";
import {region as displayLocale, language, tr} from "../../shared/lib/locale.js";
import {SharedHome} from "../../features/workspace/teams/SharedHome"
import {Estimation} from "../../features/operations/release/Checkpoint"
import {RuleButton,TimeBlocks,dragType} from "../../features/calendar/meetings/Planning"
import {waiting} from "../../features/dock/panels/logic"
import {useCenter} from "../../features/dock/center/useHub"
import { dueChoices } from "../../shared/lib/calendar.js";
import { Link } from "react-router";
import { apps } from "../../features/apps/catalog";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Activity, Bookmark, BookmarkCheck, ChevronRight, CircleCheck, CircleDashed, ListChecks, Pencil, Plus, Star, Trash2, Undo2, X } from "lucide-react";
import { Dialog, useChange } from "../../shared/core/forms";
import type { StartPage } from "../../shared/core/portal";
import { BookmarkPicker, bookmarkChoices } from "../../features/bookmarks/BookmarkPicker";
import { ReadingQueue } from "./ReadingQueue";
import { ServiceList, ServiceDetail } from "./ServiceList";
import { healthLabels, serviceWhen, serviceState } from "../../shared/lib/serviceHealth.js";
import type { Task, TodayState } from "./useToday";
import { dayAt, taskList } from "../../shared/lib/planner.js";
import { taskView } from "../../features/widgets/taskView.js";
import { TaskTools } from "./TaskTools";
import { TaskDeadline } from "./TaskDeadline";
import "./today.css";
import "./tasks.css";

export const titles = { all:"캘린더", tasks:"할 일", later:"나중에 보기", issues:"서비스 상태" };

export function SaveLater({today, id, name}: {today: TodayState; id:string; name:string}) {
  const saved = today.saved.has(id);
  const caption = name + (saved ? " 나중에 보기에서 빼기" : " 나중에 보기");
  return <button className="save-later" title={caption} aria-label={caption} aria-pressed={saved}
    disabled={today.pending || today.write.isPending} onClick={() => today.toggleSaved(id)}>
    {saved ? <BookmarkCheck size={14}/> : <Bookmark size={14}/>}
  </button>;
}

export function TodayProgress({today}: {today:TodayState}) {
  if (today.section!=="all") return <button className="statusbar-widget task-back" title={tr("캘린더로 돌아가기")} aria-label={tr("캘린더로 돌아가기")} onClick={()=>today.open()}><ArrowLeft size={15}/><span>{tr("캘린더")}</span></button>;
  const total = today.tasks.length, done = total - today.remaining;
  return <button className="today-progress" onClick={() => today.open("tasks")}>
    <span>{tr("완료")} <strong>{done} / {total}</strong></span>
    <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16"/>
      <circle cx="20" cy="20" r="16" pathLength="100" strokeDasharray={(100 * done / (total || 1))+" 100"}/>
    </svg>
  </button>;
}

function Related({ids}:{ids:string[]}) {
  return <div className="calendar-related">{ids.map(id=>{
    const a=apps.find(tool=>tool.id===id)!;
    return <Link key={id} to={"?app="+id} title={tr(a.description)}><a.icon size={14}/>{tr(a.name)}</Link>;
  })}</div>;
}

export function Today({today, page, onLayoutChange, onLocate}: {today:TodayState; page:StartPage; onLayoutChange:()=>void; onLocate:(id:string)=>void}) {
  const center=useCenter()
  const date = dayAt(new Date(), String(page.clock.timezone || "Asia/Seoul"));
  const [picking, setPicking] = useState(false);
  const {tasks, later, issues, services, section, write, checks} = today;
  const ids = (section === "issues" ? services.map(s => s.link.id) : later.map(link => link.id)).join(",");
  useEffect(() => { onLayoutChange(); }, []);
  useChange([ids], onLayoutChange);
  const all = section === "all";
  const byDate=all && today.selectedDate;
  const expanded = section==="tasks";
  const {list:filtered,counts} = expanded ? taskView(tasks,date,today.taskOptions,displayLocale())
    : {list:taskList(byDate ? tasks.filter(t=>t.due===byDate) : tasks,date),counts:{}};
  const issue = issues[0];
  const lastCheck = serviceWhen(issue?.checked_at,page.clock);
  return <><div className={"today-workspace"+(all ? "" : " single")}>
    {(all || expanded) && <section className="task-board">
      {all ? <h2>
        <ListChecks/><button className="task-zoom" aria-label={tr("할 일 목록 열기")} onClick={()=>today.open("tasks",today.selectedDate)}>
          {tr("할 일")} <ChevronRight/>
        </button>
        {byDate ? <button className="reset-date" onClick={()=>today.selectDate("")}>{tr("전체 할 일")}</button> :
          <small>{today.remaining}{language()==="en" ? " left" : "개 남음"}</small>}
        <button className="task-quick-add" aria-label={tr("할 일 추가")} title={tr("할 일 추가")} disabled={write.isPending}
          onClick={()=>today.add("",byDate || "")}><Plus/></button>
      </h2> : <TaskTools today={today} date={date} zone={String(page.clock.timezone || "Asia/Seoul")} list={filtered} counts={counts}/>}
      {today.undoId && <div className="task-undo" role="status">{today.imported ? (language()==="en" ? "Imported tasks · "+today.imported : "할 일 "+today.imported+"개를 가져왔어요.") : tr("휴지통으로 이동했어요.")}
        <button disabled={today.restore.isPending} onClick={() => today.restore.mutate()}><Undo2/>{tr("실행 취소")}</button>
        {today.restore.error && <span role="alert">{today.restore.error.message}</span>}
      </div>}
      {filtered.map((task:Task) => {
        const blocked = task.done ? [] : waiting(center?.desk?.prefs,task,tasks);
        const pending = blocked.length ? tasks.filter(t=>blocked.includes(t.id)).map(t=>t.name).join(", ") || tr("선행 작업 확인 필요") : "";
        return <div className="entry task" draggable={!task.done} onDragStart={e=>e.dataTransfer.setData(dragType,task.id)} key={task.id}>
        <label className={task.done ? "done" : ""} title={pending ? tr("선행 작업 대기")+" · "+pending : task.name}>
          <input type="checkbox" aria-label={task.name} aria-description={pending ? tr("선행 작업 대기")+" · "+pending : undefined} checked={task.done} disabled={write.isPending||!!blocked.length}
            onChange={() => write.mutate({method:"PUT", path:"tasks/"+task.id, body:{done:!task.done}})}/>
          {task.done ? <CircleCheck/> : <CircleDashed/>}
          <span>{task.important && <Star className="task-star" aria-label={tr("중요")}/>}{task.name}
            {pending && <small className="task-waiting">{tr("선행 작업 대기")} · {pending}</small>}
          </span>
        </label>
        <TaskDeadline task={task} today={today} date={date}/>
        <div className="task-row-actions">
          <RuleButton task={task}/>
          <button className="task-edit" title={tr("수정")} aria-label={task.name+" "+tr("수정")} disabled={write.isPending} onClick={() => today.edit(task)}><Pencil/></button>
        <button title={tr("삭제")} aria-label={task.name+" "+tr("삭제")} disabled={write.isPending} onClick={async () => {
          if (await askUser("‘"+task.name+"’ 할 일을 삭제할까요?")) write.mutate({method:"DELETE", path:"tasks/"+task.id});
        }}><Trash2/></button>
        </div>
      </div>})}
      {!filtered.length && !today.pending && !today.error && <p className="task-empty">{tr(byDate ? "이날 마감인 할 일이 없어요." : tasks.length ? "조건에 맞는 할 일이 없어요." : "먼저 할 일을 하나 적어 보세요.")}</p>}
      {expanded && <SharedHome tab="rotation"/>}
      <TimeBlocks/>
      <Related ids={all?["kanban","habits"]:["kanban","habits","time","goals"]}/>
    </section>}
    {(all || section==="later") && <section>
      <ReadingQueue today={today} page={page} onLocate={onLocate} pick={() => setPicking(true)}/>
      <div className="agenda-links">{all && <button className="add" onClick={() => setPicking(true)}><Bookmark/>{tr("북마크에서 고르기")}</button>}
      <Related ids={["feeds","library"]}/></div>
    </section>}
    {section==="issues" && <ServiceList today={today} privateMode={!!(center?.shield || center?.forge?.masked)}>
      <Related ids={["map","runs","incidents","logs"]}/>
    </ServiceList>}
    {all && today.monitoring && <button className="signal" data-alert={!!issue} onClick={() => today.open("issues")}>
      <Activity/><b>{checks.isError ? tr("상태 조회 실패") : issue?.link.name || tr("서비스 상태")}</b>
      <span>{checks.isError ? tr("다시 확인") : issue ? tr(healthLabels[serviceState(issue)]) : checks.isPending ? tr("조회 중") : services.length ?
        services.filter(s => ["up","recovered"].includes(serviceState(s))).length+" / "+services.length+" "+tr("정상") : tr("연결된 모니터 없음")}</span>
      <small>{issue && !checks.isError ? [lastCheck, issues.length+tr("개 점검 필요")].filter(Boolean).join(" · ") : tr("상태 보기")}</small><ChevronRight/>
    </button>}
  </div>
  {picking && <BookmarkPicker links={bookmarkChoices(page)} saved={today.saved}
    busy={today.pending || write.isPending} error={today.error?.message}
    saveMany={today.laterRevision ? today.saveLaterMany : undefined} toggle={today.toggleSaved} close={() => setPicking(false)}/>}
  </>;
}

export function TodayDialog({today, date, onLocate}: {today:TodayState; date:string; onLocate:(id:string)=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const {modal, write} = today;
  const isTask = modal?.type === "task";
  const service = modal?.type === "service" && today.services.find(item => item.link.id===modal.id);
  const task = isTask ? modal.task : undefined;
  const center=useCenter();
  const privateMode=center?.shield || center?.forge?.masked;
  const [name,setName] = useState(isTask ? modal.name : "");
  const form = useRef<HTMLFormElement>(null);
  const [due, setDue] = useState(task?.due ?? (isTask ? modal.due : "") ?? "");
  const title = isTask ? task ? "할 일 수정" : "할 일 추가" : "서비스 상태";
  const close = () => {
    if (write.isPending) return;
    if (isTask && !task && !privateMode && form.current && name.trim()) {
      const fields = new FormData(form.current);
      const estimate = JSON.parse(String(fields.get("estimate-json") || "{}")).estimate;
      const important = fields.has("important");
      if (modal.draft || name!==modal.name || due!==modal.due || important || estimate) {
        today.rememberDraft({name,due,important,estimate});
      }
    }
    write.reset();
    today.setModal(undefined);
  };
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector("input")?.focus();
    return () => el.close();
  }, [isTask]);
  return <Dialog ref={dialog} className="editor-dialog today-dialog" aria-label={tr(title)} blocked={write.isPending} onCancel={close}>
    <div className="card-heading"><h2>{tr(title)}</h2>
      <button className="icon-button" aria-label={tr("닫기")} disabled={write.isPending} onClick={close}><X size={18}/></button>
    </div>
    {isTask ? <form ref={form} className="settings-form" onKeyDown={e=>{
      if (e.nativeEvent.isComposing || e.key!=="Enter" || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      if (name.trim() && !write.isPending) e.currentTarget.requestSubmit();
    }} onSubmit={e => {
      e.preventDefault();
      const fields = new FormData(e.currentTarget);
      const name = String(fields.get("name")).trim();
      if (name && !write.isPending) today.saveTask({name, due:String(fields.get("due")) || null, important:fields.has("important"),...(fields.get("estimate-json")?JSON.parse(String(fields.get("estimate-json"))):{})},task?.id);
    }}>
      {!task && !modal.draft && !privateMode && !name && today.draft && <div className="task-draft">
        <button type="button" onClick={today.restoreDraft}><Undo2 size={15}/>{tr("작성하던 할 일 복원")}</button>
        <button type="button" aria-label={tr("임시 할 일 삭제")} title={tr("임시 할 일 삭제")} onClick={()=>today.rememberDraft(undefined)}><Trash2 size={15}/></button>
      </div>}
      <label className="task-title">{tr("할 일 내용")}
        {name.length>=120 && <small aria-hidden="true">{name.length} / 160</small>}
        <input name="name" aria-label={tr("할 일 내용")} required maxLength={160} value={name} onChange={e=>setName(e.target.value)}
          placeholder={tr("무엇을 할까요?")}/>
      </label>
      <Estimation task={task} initial={modal.draft?.estimate}/>
      <div className="task-properties">
        <label>{tr("기한 (선택)")}<DateField type="date" name="due" max="9999-12-31" value={due}
          onChange={e=>setDue(e.target.value)}/></label>
        <label className="checkbox-label"><input type="checkbox" name="important" defaultChecked={task?.important ?? modal.draft?.important}/><Star size={15}/>{tr("중요")}</label>
      </div>
      <div className="due-choices" role="group" aria-label={tr("날짜 바로 선택")}>
        {dueChoices(date).map(([label, value])=>
          <button type="button" key={label} aria-pressed={due===value} title={value || undefined}
            onClick={()=>setDue(value)}>{tr(label)}</button>)}
      </div>
      {write.error && <p role="alert">{write.error.message}</p>}
      <div className="inline-actions"><button className="primary-button" disabled={write.isPending || !name.trim()}>{tr(write.isPending ? "저장 중…" : task ? "저장" : "추가")}</button></div>
    </form> : service ? <ServiceDetail today={today} service={service} onLocate={onLocate}/> : <p>모니터링 항목을 찾을 수 없습니다.</p>}
  </Dialog>;
}
