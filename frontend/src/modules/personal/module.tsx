import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js";
import {checklist} from "../../features/widgets/noteTasks.js";
import { ToolStatus } from "../../features/apps/ToolStatus";
import { z } from "zod";
import { Link } from "react-router";
import { LayoutGrid } from "lucide-react";
import { request } from "../../shared/core/api";
import { apps } from "../../features/apps/catalog";
import { dayAt, daysUntil } from "../../shared/lib/planner.js";
import { CalendarDays, Globe2, StickyNote } from "lucide-react";
import type { Module, Instance } from "../../features/widgets/contracts";

export const overview = z.record(z.string(), z.object({count:z.number(), updated:z.number()}));
function shortcut(data: unknown, item: Instance) {
  const app = apps.find(candidate=>candidate.id===item.config.target_app)!;
  const saved = overview.parse(data)[app.id];
  return {
    app,
    count:app.local ? "기기에서 처리" : (saved?.count ?? 0)+"개 저장됨",
    updated:saved ? new Date(saved.updated*1000).toLocaleDateString(displayLocale()) : "기록 없음",
  };
}

export function clock({config}:Pick<Instance,"config">) {
  const zone = String(config.zone);
  const now = new Date();
  const time = new Intl.DateTimeFormat(displayLocale(), {timeZone:zone,hourCycle:"h23",hour:"2-digit",minute:"2-digit",
    second:config.seconds ? "2-digit" : undefined}).format(now);
  const date = new Intl.DateTimeFormat(displayLocale(),{timeZone:zone,month:"long",day:"numeric",weekday:"short"}).format(now);
  const offset = new Intl.DateTimeFormat("en",{timeZone:zone,timeZoneName:"longOffset"}).formatToParts(now)
    .find(part=>part.type==="timeZoneName")?.value;
  return {time, date, offset, city:zone.split("/").at(-1)?.replaceAll("_"," ")};
}

export function countdown(zone:unknown,{config}:Pick<Instance,"config">) {
  const date = String(config.target_date);
  const now = dayAt(new Date(), String(zone));
  const delta = daysUntil(date, now);
  return {date, now, delta, distance:delta === 0 ? "D-Day" : delta>0 ? "D-"+delta : "D+"+Math.abs(delta)};
}

export default {
  id: "personal", version: 1,
  widgets: {
    "personal.app": {
      icon:LayoutGrid, schemaVersion:1, dataKey:()=>"apps",
      load:(_,signal)=>request("workspace",overview,{signal}),
      summary:{
        fields:{name:"앱 이름",status:"현재 상태",count:"저장한 항목",updated:"최근 저장일"},
        values:(data,item)=>{
          const {app,count,updated}=shortcut(data,item);
          return {name:app.name,status:<ToolStatus tool={app} interval={Number(item.config.refresh_interval) || 60}/>,count,updated};
        }
      },
      render(data,item){
        const {app,count,updated}=shortcut(data,item);
        return <div className="widget-reading">
          <strong>{item.config.display_mode==="count"?count:item.config.display_mode==="updated"?updated:<ToolStatus tool={app} interval={Number(item.config.refresh_interval) || 60}/>}</strong>
          <span>{app.local ? app.description : count+" · "+updated}</span>
          <Link className="secondary-button" to={"?app="+app.id}>{app.name} {tr("열기")}</Link>
        </div>;
      },
    },
    "personal.clock": {
      icon:Globe2, schemaVersion:1, local:true,
      summary:{fields:{time:"현지 시각", city:"도시", date:"현지 날짜", offset:"UTC 시차"}, values:(_,item)=>clock(item)},
      render(_, item) {
        const {city,time,date,offset} = clock(item);
        return <div className="widget-reading"><strong>{time}</strong><span>{city} · {offset}</span><span>{date}</span></div>;
      },
    },
    "personal.countdown": {
      icon:CalendarDays, schemaVersion:1, local:true,
      summary:{fields:{distance:"남은 일수",date:"목표 날짜",now:"오늘 날짜"}, values:countdown},
      render(zone, item) {
        const {date,now,delta,distance} = countdown(zone,item);
        return <div className="widget-reading"><strong>{distance}</strong>
          <span>{tr("목표")} {date} · {delta===0 ? "오늘" : Math.abs(delta)+"일 "+(delta>0?"남음":"지남")}</span>
          <small>{tr("오늘")} {now} · {String(zone)}</small></div>;
      },
    },
    "personal.note": {
      icon: StickyNote,
      schemaVersion: 1, local: true,
      summary: {
        fields: {text:"본문 미리보기", first:"첫 줄", length:"글자 수", lines:"줄 수"},
        values: (_, {config}) => {
          const text = String(config.text);
          const lines = text.split("\n");
          const body = (str:string) => <span className="widget-note" style={{borderColor:"var(--"+String(config.color)+")"}}>{str}</span>;
          const {lines:entries,done,total}=checklist(text);
          const next=entries.find(line=>line.at>=0&&!line.checked);
          const summary=total ? <span className="note-summary">
            <span className="note-summary-count">{done} / {total}
              <span className="note-track"><span style={{width:100*done/total+"%",background:"var(--"+String(config.color)+")"}}/></span>
            </span>
            <span className="widget-note">{next?.body??tr("모든 항목을 완료했습니다.")}</span>
          </span> : body(text);
          return {text:summary, first:body(lines.find(line => line.trim()) || ""), length:Array.from(text).length+"자", lines:lines.length+"줄"};
        },
      },
      render: (_, item) => <p className="widget-note" style={{ borderColor: "var(--" + String(item.config.color) + ")" }}>
        {String(item.config.text)}
      </p>,
    },
  },
} satisfies Module;
