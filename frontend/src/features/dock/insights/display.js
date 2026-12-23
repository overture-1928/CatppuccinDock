export const triggers = {
  always: "항상",
  alarm: "장애 중",
  healthy: "정상일 때",
  time: "지정 시간",
  active: "음악 재생 중",
  due: "남은 마감이 있을 때",
  offline: "오프라인",
  metric: "지표 기준",
};
export function displayWhen(rule, h, ops, online, surface) {
  if (!rule || (rule.scope !== "both" && rule.scope !== surface)) return true;
  const { trigger, server, start, end, days } = rule;
  const clock = h.clockTime,
    day = new Date(h.date + "T00:00:00Z").getUTCDay();
  const yesterday = trigger === "time" && start > end && clock < end;
  if (days?.length && !days.includes((day + (yesterday ? 6 : 0)) % 7)) return false;
  if (trigger === "time")
    return start === end || (start < end ? clock >= start && clock < end : clock >= start || clock < end);
  if (trigger === "due") return h.today.tasks.some((t) => !t.done && t.due && t.due <= h.date);
  if (trigger === "active") return !!h.music?.playing;
  if (trigger === "offline") return !online;
  if (trigger === "metric") {
    const value = ops?.services?.[server]?.metrics?.[rule.field];
    return Number.isFinite(value) && (rule.above ? value >= rule.threshold : value <= rule.threshold);
  }
  if (["alarm", "healthy"].includes(trigger)) {
    const bad = failure(h, server);
    return trigger === "alarm"
      ? bad
      : !bad &&
          (server ? !!(h.services.find((s) => s.id === server)?.at || ops?.services?.[server]) : online);
  }
  return true;
}
export function failure(h, id) {
  return (
    h.services.some((s) => (!id || s.id === id) && s.error) ||
    h.probes.some((p) => p.state.active && (!id || p.config.server === id)) ||
    (!id && h.monitors.some((m) => m.state === "down"))
  );
}
export function explain(rule,h,ops,online,surface) {
  const show=displayWhen(rule,h,ops,online,surface)
  if(!rule||rule.scope!=="both"&&rule.scope!==surface)return "표시 조건 없음"
  const {trigger,start,end,days,server,field,above,threshold}=rule
  const clock=h.clockTime,day=new Date(h.date+"T00:00:00Z").getUTCDay()
  const previous=trigger==="time"&&start>end&&clock<end
  if(days?.length&&!days.includes((day+(previous?6:0))%7))return "지정한 요일이 아님"+(previous?" · 전날 시작 기준":"")
  if(trigger==="time")return start+"–"+end+" · "+clock
  if(trigger==="metric"){
    const value=ops?.services?.[server]?.metrics?.[field]
    return field+" "+(Number.isFinite(value)?value:"측정값 없음")+" · "+threshold+(above?" 이상":" 이하")
  }
  if(show)return triggers[trigger]
  return ({active:"재생 중인 음악 없음",due:"남은 마감 없음",offline:"온라인 상태",healthy:failure(h,server)?"장애 감지":"정상 상태 미확인",alarm:"감지한 장애 없음"})[trigger]||triggers[trigger]
}
export function sceneColor(mode, clock, weather, bad) {
  if (!mode || mode === "off") return "";
  if (mode === "service" || (mode === "auto" && bad)) return bad ? "red" : "green";
  if (["weather", "auto"].includes(mode) && weather?.available) {
    const c = weather.scale === "F" ? ((weather.temperature - 32) * 5) / 9 : weather.temperature;
    if (Number.isFinite(c)) return c < 5 ? "blue" : c < 20 ? "teal" : c < 28 ? "yellow" : "peach";
  }
  const hour = Number(clock.split(":")[0]);
  return hour < 6 ? "mauve" : hour < 10 ? "peach" : hour < 17 ? "sky" : hour < 20 ? "pink" : "lavender";
}
