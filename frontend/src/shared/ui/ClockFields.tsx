import {Fragment, type KeyboardEvent} from "react";
import {tr} from "../lib/locale";

const pad = (part:string) => part.padStart(2,"0");

export function clockParts(time:string, seconds:boolean) {
  const [h="00",m="00",s="00"]=time.split(":");
  return seconds ? [h,m,s] : [h,m];
}

export function clockValue(parts:string[]) {
  return parts.every((v,i)=>/^\d{1,2}$/.test(v) && +v<(i===0?24:60)) ? parts.map(pad).join(":") : "";
}

type Props = {
  parts:string[];
  change:(next:string[])=>void;
  now:string;
  apply:()=>void;
};

export function ClockFields({parts,change,now,apply}:Props) {
  const names=["시간 (24시간제)","분 입력","초 입력"];
  function update(index:number, value:string) {
    change(parts.map((v,i)=>i===index?value:v));
  }
  function key(event:KeyboardEvent<HTMLInputElement>, i:number) {
    if(event.nativeEvent.isComposing || event.keyCode===229)return;
    if(event.key==="Enter") {
      event.preventDefault(); apply();
    } else if(event.key==="ArrowUp" || event.key==="ArrowDown") {
      event.preventDefault();
      const size=i===0?24:60;
      const delta=(event.shiftKey?5:1)*(event.key==="ArrowUp"?1:-1);
      update(i,pad(String((+parts[i]+size+delta)%size)));
    }
  }
  return <div className="date-time">
    {parts.map((value,i)=><Fragment key={names[i]}>
      {i>0 && <span aria-hidden="true">:</span>}
      <input aria-label={tr(names[i])} value={value} inputMode="numeric" maxLength={2} autoComplete="off"
        aria-invalid={!value || +value>=(i===0?24:60)}
        onKeyDown={e=>key(e,i)} onFocus={e=>e.target.select()}
        onChange={e=>update(i,e.target.value.replace(/\D/g,"").slice(0,2))}
        onBlur={()=>{if(value.length===1)update(i,pad(value));}}/>
    </Fragment>)}
    <button type="button" onClick={()=>change(clockParts(now,parts.length===3))}>{tr("지금")}</button>
  </div>;
}
