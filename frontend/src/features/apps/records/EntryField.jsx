import {useId, useRef, useState} from "react";
import {Maximize2, Minimize2, Undo2} from "lucide-react";
import {tr} from "../../../shared/lib/locale";
import {initialFieldValue, fieldIssue} from "./entry";
import {DateField} from "../../../shared/ui/DateField";
import "./entry.css";

export function EntryField({field, paired, row, values, issue, validate, onTitle, expanded, expand}) {
  const [name, caption, type="text", fallback="", options={}] = field;
  const initial = initialFieldValue(field, row);
  const start = values?.[name] ?? fallback;
  const area = type==="area";
  const [value,setValue] = useState(()=>initialFieldValue(field, values));
  const input = useRef(null);
  const id = useId();
  const label = tr(caption);
  const required = options.required !== false;
  const changed = value !== initial;
  function update(e) {
    const el = e.currentTarget;
    setValue(el.value);
    if(name==="title") onTitle(el.value);
    if(issue) validate(name,fieldIssue(el));
  }
  function reset() {
    const el = input.current;
    el.value = initial;
    // Also update dependent views such as availability and wiki references.
    el.dispatchEvent(new Event("input",{bubbles:true}));
    el.focus();
  }
  const attrs = {
    name, ref:input, id, defaultValue:start, required,
    ...(type === "date" ? {min:"0001-01-01",max:"9999-12-31"} : {}),
    ...options, onInput:update,
    "aria-invalid":issue ? true : undefined,
    "aria-describedby":issue ? id+"-issue" : undefined,
  };
  const focus = expanded===name;
  return <div className="entry-field" data-short={paired} data-focus={focus} hidden={!!expanded&&!focus}>
    <div className="entry-caption">
      <label htmlFor={id}>{label}</label>
      {!required && <small>{tr("선택 사항")}</small>}
      <span className="entry-tools">
        {area && <small>{value.length.toLocaleString()} / {(options.maxLength??50000).toLocaleString()}</small>}
        {changed && <button type="button" title={tr("처음 값으로 되돌리기")}
          onClick={reset}><Undo2/><span className="control-name">{label+" "+tr("되돌리기")}</span></button>}
        {area && <button type="button"
          title={tr(focus?"원래 크기":"넓게 쓰기")} aria-pressed={focus}
          onClick={()=>{ expand(focus?"":name);input.current.focus({preventScroll:true}); }}>
          {focus?<Minimize2/>:<Maximize2/>}
          <span className="control-name">{label+" "+tr(focus?"원래 크기":"넓게 쓰기")}</span>
        </button>}
      </span>
    </div>
    {Array.isArray(type) ? <select {...attrs}>{type.map(option=>{
      const [k,v]=Array.isArray(option)?option:[option,option];
      return <option key={k} value={k}>{name==="repeat"&&!Array.isArray(option)?tr(v):v}</option>;
    })}</select> : area ? <textarea rows={4} maxLength={50000} {...attrs}/> :
      type==="date" || type==="time" ? <DateField type={type} {...attrs} label={label}/> :
      <input type={type} maxLength={200} {...attrs}/>}
    {issue && <span className="entry-issue" id={id+"-issue"}>{tr(issue)}
      {issue==="허용 범위를 확인하세요." && <span> ({attrs.min || attrs.min===0 ? attrs.min : "…"} – {attrs.max ?? "…"})</span>}
    </span>}
  </div>;
}
