import { busyRanges, clockAt } from "./calendarSlots.js";
import { DAY, months, onDay, shift } from "../apps/math.js";
import { placeLabel } from "./meetingPreparation.js";
import { textMatcher } from "../../shared/lib/textMatcher.js";

export const minutesInDay = 1440;
export const minBlock = 22;
const dayGap = (a,b) => Math.round((Date.parse(b)-Date.parse(a))/DAY);
const monthIndex = date => 12*Number(date.slice(0,4))+Number(date.slice(5,7));

// Walk actual occurrences from the original anchor so a short February doesn't
// change the date of March's occurrence. Exceptions use the date of that instance.
function* occurrences(row,from,to) {
  if(row.day>to)return;
  if(row.repeat==="한 번"){
    if(row.day>=from)yield row.day;
    return;
  }
  const weekly=row.repeat==="매주";
  let n=Math.max(0,weekly?Math.ceil(dayGap(row.day,from)/7):monthIndex(from)-monthIndex(row.day));
  for(;;n++){
    const date=weekly?shift(row.day,n*7):months(row.day,n);
    if(date>to||date.startsWith("+"))break;
    if(date>=from)yield date;
  }
}

export function findAgenda(rows,tasks,{from,to,query="",kind="all",prepared}) {
  const valid=date=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&date>="0001-01-01"&&
    Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
  if(!valid(from)||!valid(to)||from>to||dayGap(from,to)>365)return null;
  const match=textMatcher(query);
  const found=[];
  if(kind!=="tasks")for(const row of rows){
    const resources = kind==="prepared" ? prepared?.get(row.id) : "";
    if(kind==="prepared" && !resources)continue;
    for(const day of occurrences(row,from,to)){
      const event=onDay(row,day);
      if(!event)continue;
      const location=kind==="prepared" ? placeLabel(event.place) : event.place;
      if(!match([day,event.time,event.title,location,resources].join(" ")))continue;
      found.push({day,time:event.time,title:event.title,event});
    }
  }
  if(kind!=="events"&&kind!=="prepared")for(const task of tasks){
    if(task.due>=from&&task.due<=to&&match(task.due+" "+task.name))
      found.push({day:task.due,time:"",title:task.name,task});
  }
  return found.sort((a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time)||a.title.localeCompare(b.title));
}

// Give each connected group a consistent column count. Include the minimum
// visible button height when packing very short, adjacent events.
export function timelineBlocks(rows,day) {
  const blocks=busyRanges(rows,day).map(({event,date,from,to})=>{
    const start=Math.min(minutesInDay-minBlock,Math.max(0,from));
    const end=Math.min(minutesInDay,Math.max(start+minBlock,to));
    return {event,date,from,to,start,end,continued:from<0};
  });
  let lanes=[],first=0,until=0;
  function finish(stop){
    for(let i=first;i<stop;i++)blocks[i].columns=lanes.length;
    lanes=[];first=stop;
  }
  blocks.forEach((block,i)=>{
    if(block.start>=until)finish(i);
    let lane=lanes.findIndex(n=>n<=block.start);
    if(lane===-1)lane=lanes.length;
    lanes[lane]=block.end;
    block.column=lane;
    until=Math.max(until,block.end);
  });
  finish(blocks.length);
  return blocks;
}

export function selectedSlot(day,anchor,cursor=anchor){
  const start=Math.min(anchor,cursor);
  const end=Math.min(minutesInDay,cursor===anchor?start+60:Math.max(anchor,cursor));
  return {day,time:clockAt(start),minutes:end-start};
}

export function placeWithLink(place,raw){
  if(!raw||/\s/.test(raw))return null;
  try{
    const url=new URL(raw);
    if(!["https:","http:"].includes(url.protocol)||url.username||url.password)return null;
  }catch{return null;}
  const value=place.trim();
  if(value.split(/\s+/).includes(raw))return value;
  const next=[value,raw].filter(Boolean).join(" ");
  return next.length<=200?next:null;
}
