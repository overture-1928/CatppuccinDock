export const levels = {icon:"아이콘",summary:"요약",normal:"일반",full:"확장"};
export const screens = {today:"캘린더",widgets:"위젯",tools:"앱"};
export const dateApps = ["ledger","kanban","journal","calendar","travel","habits","time"];
export const permitted = (rule, view, target) =>
  rule.rail!==false && !rule.hide?.includes("rail") && (!rule.screens || rule.screens.includes(view)) &&
  (view !== "tools" || !rule.apps?.length || rule.apps.includes(target));
export function railRows(rows, get, order=[], view, target) {
  const rank = id=>order.indexOf(id)<0 ? Infinity : order.indexOf(id);
  return rows.filter(row=>permitted(get(row.i),view,target)).sort((a,b)=>
    Number(!!get(b.i).pinned)-Number(!!get(a.i).pinned) ||
    rank(a.i)-rank(b.i) || a.y-b.y || a.x-b.x);
}
export function rearrange(order, visible, source, dest) {
  const ids = [...new Set([...order,...visible])];
  if(source===dest || !ids.includes(source)||!ids.includes(dest))return ids;
  const to = ids.indexOf(dest);
  ids.splice(ids.indexOf(source),1);
  ids.splice(to,0,source);
  return ids;
}
export function replaceRule(tiles,id,value){
  if(!value)return tiles.filter(t=>t.id!==id);
  return tiles.some(t=>t.id===id)?tiles.map(t=>t.id===id?value:t):[...tiles,value];
}
export function dateReading(id,records,day) {
  const rows=records.filter(r=>(r.day||r.due||r.date)===day);
  if(id==="ledger"){
    const spent=rows.filter(r=>r.kind==="지출").reduce((v,r)=>v+r.amount,0);
    return "지출 "+spent.toLocaleString("ko-KR")+"원 · "+rows.length+"건";
  }
  if(id==="habits")return "실천 "+records.filter(r=>r.days.includes(day)).length+" / "+records.length;
  if(id==="time")return Math.floor(rows.reduce((v,r)=>v+(r.seconds||0),0)/60)+"분 기록";
  return ({kanban:"마감",journal:"일지",travel:"여정",calendar:"일정"}[id]||"기록")+" "+rows.length+"건";
}
