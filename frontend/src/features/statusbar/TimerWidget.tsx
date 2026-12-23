import {tr} from "../../shared/lib/locale.js"
import { useEffect, useState } from "react";
import { Check, ChevronDown, Pause, Play, RotateCcw, Timer } from "lucide-react";
import WidgetPanel from "./WidgetPanel";

type TimerState = { duration: number; remaining: number; end: number | null };
const durations = [5, 15, 25, 45, 60];
function valid(minutes: number) {
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 180;
}
function fresh(minutes: number): TimerState {
  return {duration: minutes, remaining: minutes * 60, end: null};
}
function restore(key: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved && valid(saved.duration) && Number.isInteger(saved.remaining) &&
        saved.remaining >= 0 && saved.remaining <= saved.duration * 60 &&
        (saved.end === null || Number.isFinite(saved.end))) return saved as TimerState;
  } catch { /* Session-only timer. */ }
  return fresh(25);
}

function timerKey(owner: string) {
  return "dock:focus:" + owner;
}

export function forgetTimer(owner: string) {
  try { localStorage.removeItem(timerKey(owner)); } catch { /* Session-only timer. */ }
}

function Duration({minutes, apply}: {minutes:number; apply:(n:number)=>void}) {
  const [value, change] = useState(String(minutes));
  return <div className="timer-duration">
    <div className="widget-panel-heading">
      <strong>{tr("타이머 시간")}</strong>
      <small>1–180 {tr("분")}</small>
    </div>
    <div className="timer-presets">
      {durations.map(n => <button type="button" key={n} aria-pressed={minutes===n}
        onClick={() => apply(n)}>{n}{tr("분")}</button>)}
    </div>
    <form onSubmit={e => {
      e.preventDefault();
      if (valid(Number(value))) apply(Number(value));
    }}>
      <label>{tr("직접 입력")}
        <input type="number" min={1} max={180} inputMode="numeric" required
          value={value} aria-label={tr("타이머 직접 입력 (분)")} onChange={e=>change(e.target.value)}/>
        {tr("분")}
      </label>
      <button type="submit" disabled={!valid(Number(value))}><Check size={14}/>{tr("적용")}</button>
    </form>
  </div>;
}

export function TimerWidget({ owner }: { owner: string }) {
  const key = timerKey(owner);
  const [timer, setTimer] = useState(() => restore(key));
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    function sync(e: StorageEvent) { if (e.key === key) { setNow(Date.now()); setTimer(restore(key)); } }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  const seconds = timer.end ? Math.max(0, Math.min(timer.duration * 60, Math.ceil((timer.end - now) / 1000))) : timer.remaining;
  const running = !!timer.end && seconds > 0;
  useEffect(() => {
    if (!running) return;
    const sync = () => setNow(Date.now());
    const tick = window.setInterval(sync, 500);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [running]);
  function update(next: TimerState) {
    setNow(Date.now());
    setTimer(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* No persistent storage. */ }
  }
  const time = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
  const readout = <span role="timer">{seconds ? time : tr("완료")}</span>;
  return <div className="footer-timer" role="group" aria-label={tr("타이머")} data-finished={!seconds}>
    <Timer size={14}/>
    {running ? <span className="timer-face" title={tr("남은 시간")}>
      {readout}<i style={{width: 100 * seconds / (timer.duration * 60) + "%"}}/>
    </span> :
      <WidgetPanel label={tr("타이머 시간")} clickOnly
        trigger={({open,togglePin})=><button type="button" className="timer-face" title={tr("시간 선택")}
          aria-label={tr("타이머 시간")} aria-expanded={open} aria-haspopup="dialog" onClick={togglePin}>
          {readout}<ChevronDown size={12}/>
        </button>}>
        {dismiss => <Duration key={timer.duration} minutes={timer.duration} apply={n=>{
          update(fresh(n));
          dismiss();
        }}/>}
      </WidgetPanel>}
    <button type="button" aria-label={tr(running ? "타이머 일시 정지" : "타이머 시작")} onClick={() => update(running
      ? {...timer, remaining:Math.max(0, Math.ceil((timer.end! - Date.now())/1000)), end:null}
      : {...timer, end:Date.now() + (seconds || timer.duration * 60) * 1000})}>
      {running ? <Pause size={13}/> : <Play size={13}/>}
    </button>
    <button type="button" aria-label={tr("타이머 초기화")} onClick={() => update(fresh(timer.duration))}><RotateCcw size={13}/></button>
  </div>;
}
