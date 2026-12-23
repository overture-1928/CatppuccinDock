import { csv } from '../bookmarks/collections.js';
import { textMatcher } from "../../shared/lib/textMatcher.js";

export const states = {all:'전체', down:'응답 없음', up:'정상', pending:'확인 대기', paused:'중지'};
export function monitorState(item) {
  return !item.enabled ? 'paused' : item.state === 'up' || item.state === 'auth' ? 'up' : item.state === 'down' ? 'down' : 'pending';
}
// Keep recovery and latency signals aligned with the dock's change_summary.
export function monitorSignal(item) {
  const state = monitorState(item);
  const history = item.history || [];
  const latest = history.at(-1);
  if (state === "down") {
    let streak = 0;
    for (let i=history.length-1; i>=0 && history[i].state==="down"; i--) streak++;
    return streak >= 2 ? {change:"repeated", streak} : {};
  }
  if (state !== "up" || latest?.state !== "up") return {};
  if (history.at(-2)?.state === "down") return {change:"recovered"};
  const times = history.slice(-11,-1).filter(row=>row.state==="up" && Number.isFinite(row.ms))
    .map(row=>row.ms).sort((a,b)=>a-b);
  if (times.length<3) return {};
  const i = Math.floor(times.length/2);
  const median = times.length%2 ? times[i] : (times[i-1]+times[i])/2;
  return latest.ms >= Math.max(median*2, median+300)
    ? {change:"slow", median_ms:median, elapsed_ms:latest.ms} : {};
}

export function monitorRows(items, {filter, query, sort, signal}) {
  const matches = textMatcher(query);
  const rank = {down:0, pending:1, up:2, paused:3};
  const latest = item => item.history?.at(-1)?.ms ?? -1;
  return items.filter(item => (filter==='all' || monitorState(item)===filter) &&
    (!signal || monitorSignal(item).change===signal) &&
    matches([item.name, item.link_url, item.check_url, item.detail, item.http_status].join(' ')))
    .sort((a,b) => {
      if (sort==='slow') return latest(b)-latest(a);
      if (sort==='recent') return (b.checked_at||0)-(a.checked_at||0);
      if (sort==='name') return a.name.localeCompare(b.name,'ko');
      return rank[monitorState(a)]-rank[monitorState(b)];
    });
}
export function checkStats(samples) {
  if (!samples.length) return null;
  const durations = samples.map(item=>item.ms).sort((a,b)=>a-b);
  const up = samples.filter(item=>item.state==='up').length;
  return {success:Math.round(up*1000/samples.length)/10, mean:Math.round(durations.reduce((a,b)=>a+b,0)/samples.length),
    p95:durations[Math.ceil(samples.length*.95)-1], failures:samples.length-up};
}
export function monitorCsv(items) {
  return csv([['서비스','주소','상태','HTTP','마지막 확인 (UTC)','응답 시간 (ms)','표본 수','성공률 (%)','평균 (ms)','P95 (ms)','상세'],
    ...items.map(item=>{
      const history=item.history || [];
      const stats=checkStats(history);
      return [item.name,item.link_url,states[monitorState(item)],item.http_status,
        item.checked_at ? new Date(item.checked_at*1000).toISOString() : '', history.at(-1)?.ms,
        history.length,stats?.success,stats?.mean,stats?.p95,item.detail];
    })]);
}
