import { useLayoutEffect } from "react";
import { CalendarPlus, Check, ChevronDown, Pencil } from "lucide-react";
import { usePicker, usePickerPanel, type Picker } from "../../shared/hooks/usePicker";
import { dueChoices } from "../../shared/lib/calendar.js";
import { dueLabel, daysUntil } from "../../shared/lib/planner.js";
import { language, tr } from "../../shared/lib/locale.js";
import type { Task, TodayState } from "./useToday";

type Props = { task: Task; today: TodayState; date: string };

function QuickDates({task, today, date, picker}:Props & {picker:Picker}) {
  const panel = usePickerPanel(picker, picker.button, 150);
  useLayoutEffect(() => { panel.current?.querySelector("button")?.focus({preventScroll:true}); }, [panel]);
  function change(due:string) {
    if (due === (task.due || "")) return picker.close(true);
    today.write.mutate({
      method:"PUT", path:"tasks/"+task.id,
      body:{name:task.name,important:task.important,due:due || null},
    }, {onSuccess:()=>picker.close(true)});
  }
  return <div ref={panel} id={picker.id} popover="manual" className="task-dates" role="group"
    aria-label={tr("기한 변경")} onKeyDown={e=>{
      if (e.nativeEvent.isComposing) return;
      if (e.key==="Escape") { e.stopPropagation(); e.preventDefault(); picker.close(true); }
      if (["ArrowDown","ArrowUp","Home","End"].includes(e.key)) {
        e.preventDefault();
        const options = Array.from(e.currentTarget.querySelectorAll("button"));
        const next = options.indexOf(e.target as HTMLButtonElement)+(e.key==="ArrowUp"?-1:1);
        options[e.key==="Home"?0:e.key==="End"?options.length-1:(next+options.length)%options.length]?.focus();
      }
    }}>
    <strong>{task.name}</strong>
    {dueChoices(date).map(([label,value])=>
      <button key={label} type="button" disabled={today.write.isPending} onClick={()=>change(value)}
        aria-label={tr(label)} aria-pressed={value===(task.due||"")}>
        {tr(label)}<small>{value}</small>{value===(task.due||"") && <Check/>}
      </button>)}
    <button type="button" disabled={today.write.isPending} onClick={()=>{picker.close(true);today.edit(task);}}>
      <Pencil/>{tr("날짜 직접 선택")}
    </button>
  </div>;
}

export function TaskDeadline(props: Props) {
  const {task, today, date} = props;
  const picker = usePicker();
  const {due} = task;
  const late = !!due && !task.done && due<date;
  const delta = late ? daysUntil(date,due) : 0;
  const caption = late && language()==="en" ? delta+(delta===1?" day late":" days late") : due && tr(dueLabel(due,date));
  const label = due ? <time dateTime={due} title={due} data-late={late}>{task.done ? due : caption}</time> : null;
  if (task.done || today.section!=="tasks") return label;
  return <>
    <button className="task-deadline" ref={picker.button} type="button" aria-controls={picker.open?picker.id:undefined}
      aria-expanded={picker.open} aria-label={task.name+" "+tr("기한 변경")+" · "+(due || tr("기한 없음"))}
      title={tr("기한 변경")} disabled={today.write.isPending && !picker.open}
      onClick={()=>picker.setOpen(!picker.open)}>
      {label || <><CalendarPlus/>{tr("기한 없음")}</>}<ChevronDown/>
    </button>
    {picker.open && <QuickDates {...props} picker={picker}/>}
  </>;
}
