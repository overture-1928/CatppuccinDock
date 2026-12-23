import {RecordText} from "./records/RecordText";
import {DateField} from "../../shared/ui/DateField";
import {ask as askUser} from "../../shared/core/confirm";
import {tr,language} from "../../shared/lib/locale.js";
import {Cinema} from "../workspace/media/MediaLinks"
import {parsePlace} from "../calendar/meetingPreparation"
import {SharedHome} from "../workspace/teams/SharedHome"
import {ProjectReview} from "../workspace/teams/Projects"
import {usePlan} from "../workspace/usePlan"
import {Planning} from "../workspace/personal/Calendar"
import {MeetingButton, PlaceLinks} from "../calendar/meetings/Meeting"
import { OccurrenceEditor } from "../calendar/OccurrenceEditor";
import { SchedulePreview } from "../calendar/SchedulePreview";
import { busyRanges, minuteOf, clockAt } from "../calendar/calendarSlots";
import { CalendarImport } from "../../modules/personal/CalendarImport";
import {Jobs} from "../operations/hosts/Operations"
import {useCenter} from "../dock/center/useHub"
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Play, Square } from "lucide-react";
import { api } from "../../shared/lib/api.js";
import { daysUntil } from "../../shared/lib/planner.js";
import {
  useApp,
  Edit,
  Bar,
  Card,
  List,
  Stats,
  Bars,
  Meter,
  useFilter,
  Tools,
  title,
  field,
  num,
  opt,
  area,
  uid,
  dated,
  duration,
} from "./kit";
import { shift, occurs, matchesRecurrence, onDay, streak, sum, totalBy, kr } from "./math";
export default function Plans({ id }) {
  const App = { kanban: Board, calendar: Calendar, habits: Habits, time: Tracker, goals: Goals }[id];
  return <App />;
}
const stages = ["대기", "진행", "검토", "완료"];
function Board() {
  const { rows, owner, patch, put,today } = useApp();
  const plan=usePlan(owner)
  const limits=plan.data?.limits||{}
  const full=stage=>!!limits[stage]?.count&&rows.filter(v=>v.stage===stage).length>=limits[stage].count
  const move=(r,stage)=>patch(r,{stage,entered:today})
  const [items, filters, project, clear] = useFilter(rows, "project", "프로젝트");
  const [source, set] = useState("");
  const tasks = useQuery({ queryKey: ["today", owner], queryFn: () => api("today?reading_version=true") });
  const spec = {
    label: "카드 추가",
    prepare:(r,before)=>before&&r.stage===before.stage?r:{...r,entered:today},
    fields: [
      title("작업"),
      field("project", "프로젝트", "text", project || "개인"),
      field("stage", "진행 단계", stages, "대기"),
      field("due", "마감일", "date", "", { required: false }),
      area("body", "내용", false),
    ],
  };
  return (
    <>
      <Bar spec={spec}>{filters}</Bar>
      <ProjectReview plan={plan} project={project} stages={stages}/>
      {!!tasks.data?.tasks.some((t) => !t.done) && (
        <div className="ws-inline">
          <select value={source} aria-label="할 일에서 가져오기" onChange={(e) => set(e.target.value)}>
            <option value="">할 일을 카드로 복사</option>
            {tasks.data.tasks
              .filter((t) => !t.done)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
          <button
            disabled={!source}
            onClick={async () => {
              const t = tasks.data.tasks.find((t) => t.id === source);
              if (
                t &&
                (await put({
                  id: uid(),
                  title: t.name,
                  due: t.due || "",
                  project: project || "개인",
                  stage: "대기",entered:today,
                }))
              )
                set("");
            }}
          >
            {tr("복사")}
          </button>
        </div>
      )}
      {!items.length && !!rows.length && <List items={items} reset={clear}/>}
      <div className="ws-board" hidden={!items.length && !!rows.length}>
        {stages.map((stage) => {
          const list = items.filter((r) => r.stage === stage);
          return (
            <section
              key={stage}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const r = listOf(e);
                if (r && r.stage !== stage) move(r,stage);
              }}
            >
              <h3>
                {stage} · {list.length} {limits[stage]?.count>0&&" / "+limits[stage].count} {full(stage)&&" · 가득 참"}
              </h3>
              {list.map((r) => (
                <Card
                  key={r.id}
                  row={r}
                  spec={spec}
                  sub={[r.project, r.due].filter(Boolean).join(" · ")}
                  attrs={{
                    draggable: true,
                    onDragStart: (e) => e.dataTransfer.setData("application/x-dock-card", r.id),
                  }}
                >
                  <RecordText>{r.body}</RecordText>
                  {plan.data?.work[r.id]?.blocked&&<small>막힘 · {plan.data.work[r.id].blocked}</small>}
                  {r.entered&&limits[stage]?.days>0&&shift(r.entered,limits[stage].days)<=today&&<small>체류 기한 도달 · {r.entered}부터</small>}
                  <select
                    aria-label={r.title + " 단계"}
                    value={r.stage}
                    onChange={(e) => move(r,e.target.value)}
                  >
                    {stages.map((s) => (
                      <option key={s} disabled={s!==r.stage&&full(s)}>{s}</option>
                    ))}
                  </select>
                </Card>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
  function listOf(e) {
    return items.find((r) => r.id === e.dataTransfer.getData("application/x-dock-card"));
  }
}
import {DeployCalendar} from "../workspace/research/Journal"
import Agenda from "../calendar/agenda/Agenda";
function Calendar() {
  const [located,locate]=useState(null);
  const hub=useCenter()
  const { rows, today, schedule, embedded, reading, save, zone, busy, reload, openForm } = useApp();
  const {agendaView:view="목록",setAgendaView:setView}=schedule;
  const target = reading.row;
  const requestedDay = new URLSearchParams(location.search).get("day");
  // A link to a day need not name an event. Reject dates that JS normalizes
  // into a different month, and keep a linked occurrence tied to its series.
  const validDay = /^\d{4}-\d{2}-\d{2}$/.test(requestedDay || "") && Number.isFinite(Date.parse(requestedDay))
    && new Date(requestedDay).toISOString().slice(0,10) === requestedDay;
  const focusDay = validDay && (!target || occurs(target, requestedDay)) ? requestedDay : target?.day;
  const currentEvent = useRef(null);
  useEffect(() => {
    if (!focusDay || embedded) return;
    locate(null);
    setView("목록");
    schedule.selectDate(focusDay);
    const frame = requestAnimationFrame(() => currentEvent.current?.scrollIntoView({block:"nearest"}));
    return () => cancelAnimationFrame(frame);
  }, [focusDay, target?.id, embedded, schedule.selectDate]);
  const day = schedule.selectedDate || today;
  const selectedId=located?.day===day?located.id:target?.id;
  useEffect(()=>{
    if(!located||view!=="목록"||day!==located.day)return;
    const frame=requestAnimationFrame(()=>currentEvent.current?.scrollIntoView({block:"nearest"}));
    return ()=>cancelAnimationFrame(frame);
  },[located,view,day]);
  const items = rows.map((r) => onDay(r, day)).filter(Boolean).sort(dated("time", true));
  const originals = new Map(rows.map((r) => [r.id,r]));
  const skipped = rows.filter((r) => r.exceptions?.[day] === null);
  const spec = {
    label: "일정 추가",
    preview: SchedulePreview,
    async prepare(next) {
      if (!next.exceptions) return next;
      const entries = Object.entries(next.exceptions);
      const valid = entries.filter(([key]) => next.repeat !== "한 번" && matchesRecurrence(next,key));
      const lost = entries.length - valid.length;
      if (lost && !await askUser("반복 규칙을 바꾸면 따로 수정하거나 건너뛴 날짜 " + lost + "개가 제외됩니다. 변경할까요?"))
        throw Error("반복 규칙 변경을 취소했습니다.");
      if (valid.length) next.exceptions = Object.fromEntries(valid);
      else delete next.exceptions;
      return next;
    },
    fields: [
      title("일정 이름"),
      field("day", "시작 날짜", "date", day),
      field("time", "시작 시간", "time", "09:00"),
      num("minutes", "소요 시간 (분)", 60, 1, 1440),
      field("repeat", "반복", ["한 번", "매주", "매월"], "한 번"),
      opt("place", "장소"),
    ],
    after: (r, original) => {
      if (!original || !occurs(r, day)) schedule.selectDate(r.day);
    },
  };
  function addAt(slot){
    const fields=spec.fields.map(field=>{
      if(!Object.hasOwn(slot,field[0]))return field;
      const copy=field.slice();
      if(copy.length===2)copy.push("text");
      copy[3]=slot[field[0]];
      return copy;
    });
    openForm({...spec,fields});
  }
  function jump(result){
    schedule.selectDate(result.day);
    if(result.task)return schedule.edit(result.task);
    locate({id:result.event.id,day:result.day});
    setView("목록");
  }
  const ranges = busyRanges(rows,day,undefined,true);
  function conflict(r) {
    const start = minuteOf(r.time);
    return ranges.some(t=>t.event.id!==r.id && t.from<start+r.minutes && t.to>start);
  }
  const overnight=ranges.filter(t=>t.from<0&&t.to>0);
  return (
    <>
      <Bar spec={spec}>
        {embedded ? <DateField aria-label={tr("일정 날짜")} type="date" value={day} onChange={e=>schedule.selectDate(e.target.value)}/> :
          <h2>{language()==="en"?new Date(day+"T12:00:00Z").toLocaleDateString("en-US",{month:"long",day:"numeric",timeZone:"UTC"}):Number(day.slice(5,7))+"월 "+Number(day.slice(8))+"일 일정"}</h2>}
        <DeployCalendar day={day} items={items} zone={zone}/>
        {!items.length && !skipped.length && !overnight.length && <small>{tr("개인 일정이 없어요.")}</small>}
        {!embedded && <CalendarImport events={rows} zone={zone} saving={busy} onEvents={async selected=>{
          const incoming=selected.map(r=>({id:uid(),title:r.name,day:r.due,time:r.time,minutes:r.minutes,repeat:"한 번",place:""}));
          const ok=await save([...incoming,...rows]);
          if(ok)schedule.selectDate(incoming[0].day);
          else await reload();
          return ok;
        }}/>}
      </Bar>
      {!embedded&&<Agenda {...{rows,day,today,items,schedule,save,reload,busy,view,setView,addAt,jump}}/>}
      {(embedded||view==="목록")&&overnight.map(({event,date})=>
        <button key={date+event.id} type="button" className="ag-carry" onClick={()=>jump({event,day:date})}>
          <span>↳ {tr("전날부터 계속")}</span>{event.title} · {event.time} – {clockAt((minuteOf(event.time)+event.minutes)%1440)}
        </button>
      )}
      {(embedded||view==="목록")&&(!!items.length || !!skipped.length) && (
        <div className="day-events">
          {items.map((r) => {
            const place=parsePlace(r.place);
            return <div className="day-event" ref={selectedId===r.id ? currentEvent : undefined} data-selected={selectedId===r.id} key={r.id}>
              <time>{r.time}</time>
              <div>
                <strong>{r.title}</strong>
                <small>
                  {[r.minutes + tr("분"),place.text,r.repeat==="한 번"?"":language()==="en"?tr(r.repeat):r.repeat+" 반복",r.exceptions?.[day]&&tr("이번만 변경")]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                <div className="meeting-quick">
                  {!hub.shield && !hub.forge?.masked && <PlaceLinks links={place.links}/>}
                  <MeetingButton event={r} day={day} summary/>
                </div>
                {conflict(r) && <small className="warn">{tr("시간이 겹치는 일정이 있습니다.")}</small>}
              </div>
              <Tools row={originals.get(r.id)} spec={spec}>
                <MeetingButton event={r} day={day}/>{r.repeat !== "한 번" && <OccurrenceEditor key={day} series={originals.get(r.id)} day={day} />}
              </Tools>
            </div>;
          })}
          {skipped.map((r) => (
            <div key={r.id} className="day-event skipped">
              <time>{r.time}</time>
              <div><strong>{r.title}</strong><small>이날 건너뜀</small></div>
              <div className="ws-actions"><OccurrenceEditor series={r} day={day} /></div>
            </div>
          ))}
        </div>
      )}
      <details className="ds-planning"><summary>예약·투표와 일정 도구</summary><div className="cx-agenda-extras"><Planning day={day} items={items}/><SharedHome tab="bookings"/>{hub?.ready&&!hub.forge.masked&&<details className="hz-plan"><summary>{tr("공동 상영 투표")}</summary><Cinema/></details>}
      {!embedded&&hub?.ready&&<button onClick={()=>{hub.forge.setJump({panel:"운영",section:"여행 전 홈랩 점검"});hub.setPanel("운영")}}>{tr("여행 전 홈랩 점검")}</button>}
      {!embedded&&hub?.plus?.admin&&<><button onClick={()=>{hub.plus.setJobDate(day);hub.forge.setJump({panel:"운영",section:"서버 작업 예약"});hub.setPanel("운영")}}>{tr("서버 작업 예약")}</button><Jobs day={day}/></>}</div></details>
    </>
  );
}
function Habits() {
  const { rows, today, patch } = useApp();
  const dates = Array.from({ length: 28 }, (_, i) => shift(today, i - 27));
  const spec = { label: "습관 추가", fields: [title("습관"), num("target", "일주일 목표 횟수", 5, 1, 7)] };
  return (
    <>
      <Bar spec={spec}>
        <small>날짜를 눌러 실천 여부를 기록하세요.</small>
      </Bar>
      <Stats
        items={[
          ["오늘 실천", rows.filter((r) => r.days.includes(today)).length + " / " + rows.length],
          [
            "최근 7일 성공",
            rows.filter((r) => r.days.filter((d) => d >= dates[21] && d <= today).length >= r.target).length +
              "개",
          ],
        ]}
      />
      <List items={rows} grid>
        {(r) => (
          <Card row={r} spec={spec} sub={streak(r.days, today) + "일 연속 · 누적 " + r.days.length + "회"}>
            <div className="ws-days">
              {dates.map((d) => (
                <button
                  key={d}
                  title={d}
                  aria-label={r.title + " " + d}
                  aria-pressed={r.days.includes(d)}
                  onClick={() =>
                    patch(r, { days: r.days.includes(d) ? r.days.filter((v) => v !== d) : [...r.days, d] })
                  }
                >
                  {d === today ? "오늘" : +d.slice(8)}
                </button>
              ))}
            </div>
            <Meter
              n={dates.slice(-7).filter((d) => r.days.includes(d)).length}
              total={r.target}
              label={"지난 7일 · 목표 " + r.target + "회"}
            />
          </Card>
        )}
      </List>
    </>
  );
}
function Tracker() {
  const { rows, today, patch } = useApp();
  const running = rows.find((r) => r.start);
  const [now, set] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [running]);
  const [filtered, filters, project, clear] = useFilter(rows, "project", "프로젝트");
  const [range, choose] = useState("전체");
  const items = filtered.filter(
    (r) => range === "전체" || (r.day <= today && r.day >= shift(today, range === "오늘" ? 0 : -6)),
  );
  const seconds = (r, t = now) => r.seconds + (r.start ? Math.max(0, Math.floor((t - r.start) / 1000)) : 0);
  const spec = {
    label: "기록 추가",
    fields: [
      title("작업"),
      field("project", "프로젝트", "text", project || "개인"),
      field("day", "날짜", "date", today),
      num("seconds", "기록 시간 (초)", 0),
    ],
  };
  return (
    <>
      <Bar spec={spec}>
        {filters}
        <select aria-label="집계 범위" value={range} onChange={(e) => choose(e.target.value)}>
          {["전체", "오늘", "최근 7일"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Bar>
      <div className="ws-feature">
        <small>
          {running ? running.project + " · " + running.title : "측정을 시작하거나 시간을 직접 기록하세요."}
        </small>
        <strong>{running ? duration(seconds(running)) : "00:00:00"}</strong>
        {running ? (
          <button onClick={() => patch(running, { start: 0, seconds: seconds(running, Date.now()) })}>
            <Square />
            {tr("정지")}
          </button>
        ) : (
          <Edit
            label="측정 시작"
            fields={spec.fields.slice(0, 2)}
            prepare={(r) => ({ ...r, day: today, seconds: 0, start: Date.now() })}
          />
        )}
      </div>
      {!!items.length && <>
      <h2>누적 {duration(sum(items, (r) => seconds(r)))}</h2>
      <Bars
        items={totalBy(
          items,
          (r) => r.project,
          (r) => seconds(r),
        )}
        format={duration}
      />
      </>}
      <List items={items.sort(dated())} scope={range==="전체"?"":range} reset={()=>{choose("전체");clear(true);}}>
        {(r) => (
          <Card
            row={r}
            spec={r.start ? null : spec}
            sub={r.day + " · " + r.project + " · " + duration(seconds(r))}
            actions={
              !running && (
                <button aria-label={r.title + " 이어서 측정"} onClick={() => patch(r, { start: Date.now() })}>
                  <Play />
                </button>
              )
            }
          />
        )}
      </List>
    </>
  );
}
function Goals() {
  const { rows, today, patch } = useApp();
  const spec = {
    label: "목표 추가",
    fields: [
      title("목표"),
      num("target", "목표 수치", 100, 1, 1000000),
      field("unit", "단위", "text", "회"),
      field("due", "목표일", "date", shift(today, 30)),
    ],
  };
  return (
    <>
      <Bar spec={spec} />
      <List items={rows} grid>
        {(r) => {
          const total = sum(Object.values(r.progress), (n) => n),
            left = Math.max(0, r.target - total),
            days = daysUntil(r.due, today) + 1;
          return (
            <Card
              row={r}
              spec={spec}
              sub={
                r.due +
                " · " +
                (!left
                  ? "달성 완료"
                  : days > 0
                    ? "하루 " + Math.ceil(left / days) + r.unit + "씩 필요"
                    : "기한 지남")
              }
            >
              <Meter n={total} total={r.target} label={kr(total) + " / " + kr(r.target) + r.unit} />
              <Bars items={Object.entries(r.progress).sort().slice(-7)} />
              <form
                className="ws-inline"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.target);
                  patch(r, { progress: { ...r.progress, [f.get("date")]: Number(f.get("count")) } });
                }}
              >
                <DateField
                  type="date"
                  required
                  name="date"
                  onChange={(e) => {
                    e.target.form.elements.namedItem("count").value = r.progress[e.target.value] ?? 1;
                  }}
                  aria-label="기록 날짜"
                  max={today}
                  defaultValue={today}
                />
                <input
                  type="number"
                  required
                  min="0"
                  name="count"
                  aria-label="해당 날짜 총량"
                  defaultValue={r.progress[today] ?? 1}
                />
                <button>일별 기록</button>
              </form>
            </Card>
          );
        }}
      </List>
    </>
  );
}
