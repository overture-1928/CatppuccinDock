import {matchesRecurrence,months,onDay,shift} from "../apps/math.js";
import { textMatcher } from "../../shared/lib/textMatcher.js";

// Weekly and monthly series can start years ago. Start at the calendar
// boundary, then step past exceptions without expanding every prior date.
function upcoming(item,today) {
  if(item.repeat!=="매주"&&item.repeat!=="매월")return item.day;
  const weekly=item.repeat==="매주";
  let step=Math.max(0,weekly?Math.ceil((Date.parse(today)-Date.parse(item.day))/604800000):
    (Number(today.slice(0,4))-Number(item.day.slice(0,4)))*12+Number(today.slice(5,7))-Number(item.day.slice(5,7)));
  for(let i=0;i<=Object.keys(item.exceptions||{}).length+1;i++,step++){
    const date=weekly?shift(item.day,step*7):months(item.day,step);
    if(date.length!==10)return;
    if(date>=today&&!Object.hasOwn(item.exceptions||{},date))return date;
  }
}

export function calendarChoices(records,today,query){
  const exact=query.match(/(?:^|\s)(\d{4}-\d{2}-\d{2})(?=\s|$)/)?.[1];
  if(exact&&(!Number.isFinite(Date.parse(exact))||new Date(exact).toISOString().slice(0,10)!==exact))return [];
  const matches=textMatcher(query);
  const rows=[];
  for(const item of records){
    const dates=exact?[exact]:[upcoming(item,today),...Object.keys(item.exceptions||{})];
    let closest;
    for(const date of dates){
      if(!date||!matchesRecurrence(item,date))continue;
      const event=onDay(item,date);
      if(!event||!matches([event.title,event.place,date,event.time].join(" ")))continue;
      const past=date<today;
      const hit={id:item.id,title:event.title,place:event.place||"",time:event.time||"",date,past,changed:!!item.exceptions?.[date]};
      if(!closest||closest.past&&!past||closest.past===past&&(past?date>closest.date:date<closest.date))closest=hit;
    }
    if(closest)rows.push(closest);
  }
  return rows.sort((a,b)=>Number(a.past)-Number(b.past)||(a.past?-1:1)*a.date.localeCompare(b.date)||a.time.localeCompare(b.time)||a.title.localeCompare(b.title));
}
