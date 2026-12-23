import {tr} from "../../../shared/lib/locale.js";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import {useMemo, useState} from "react";
import {Check, Plus, Search, Trash2, X} from "lucide-react";
import "./mapping.css";

const limit = 6;
const maxLength = 36;

// Keep the sample local. Only the chosen paths go into the submitted scope.
function samplePaths(sample: string) {
  const paths: string[] = [];
  function visit(v: unknown, key: string, depth: number) {
    if (depth > 12 || paths.length >= 120 || key.length > maxLength) return;
    if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (paths.length >= 120) break;
        if (/^[\p{L}\p{N}_-]+$/u.test(k)) visit(x, key ? key + "." + k : k, depth + 1);
      }
    } else if (key && v != null) paths.push(key);
  }
  if (sample) {
    try { visit(JSON.parse(sample), "", 0); }
    catch { return {paths, invalid:true}; }
  }
  return {paths, invalid:false};
}

export function Mapping({value, change, auth}: {
  value: string; change: (s: string) => void; auth: boolean;
}) {
  const [sample, setSample] = useState("");
  const [query, search] = useState("");
  const [mode, ...paths] = (value || "bearer|").split("|");
  const {paths: choices, invalid} = useMemo(()=>samplePaths(sample),[sample]);
  const match = textMatcher(query);
  const shown = choices.filter(key=>match(key));
  const vacancy = paths.findIndex(path=>!path.trim());
  const full = vacancy === -1 && paths.length >= limit;
  const setPath = (p: string[]) => change([mode, ...p].join("|"));
  function insert(key: string) {
    if (full || paths.includes(key)) return;
    setPath(vacancy >= 0 ? paths.map((v,i)=>i===vacancy ? key : v) : [...paths,key]);
  }
  return <>
    <input type="hidden" name="scope" value={value}/>
    {auth && <label>{tr("인증 헤더")}
      <select value={mode} onChange={e=>change([e.target.value,...paths].join("|"))}>
        <option value="bearer">Bearer</option>
        <option value="key">X-API-Key</option>
      </select>
    </label>}
    <section className="api-paths" aria-label={tr("지표 경로")}>
      <label>{tr("응답 예시 (선택 · 기기에서만 처리)")}
        <textarea rows={3} value={sample} maxLength={60000} spellCheck={false}
          placeholder='{"data":{"cpu":31,"ram":16}}'
          onChange={e=>{setSample(e.target.value);search("");}}/>
      </label>
      {sample && !choices.length && <small role="status">{tr(invalid
        ? "JSON 형식을 확인하세요."
        : "선택 가능한 경로가 없습니다. 36자 이내의 경로를 사용하세요.")}</small>}
      {!!choices.length && <>
        <small>{tr("추가할 경로를 선택하세요.")} {shown.length} / {choices.length}</small>
        {choices.length>=120 && <small>{tr("앞의 120개 경로만 표시합니다.")}</small>}
        {choices.length > 6 && <div className="api-search">
          <Search size={15}/><input type="text" aria-label={tr("경로 검색")} placeholder={tr("경로 검색")}
            value={query} onChange={e=>search(e.target.value)}
            onKeyDown={e=>{
              if(e.nativeEvent.isComposing || e.keyCode===229) return;
              if(e.key==="Enter") {e.preventDefault();if(shown.length===1) insert(shown[0]);}
              if(e.key==="Escape" && query) {e.preventDefault();e.stopPropagation();search("");}
            }}/>
          {query && <button type="button" aria-label={tr("검색어 지우기")} onClick={()=>search("")}><X size={15}/></button>}
        </div>}
        <div className="api-choices">
          {shown.map(key=><button type="button" key={key} disabled={full||paths.includes(key)}
            data-used={paths.includes(key)} onClick={()=>insert(key)}>
            {paths.includes(key)?<Check size={14}/>:<Plus size={14}/>}<span>{key}</span>
          </button>)}
          {!shown.length && <small>{tr("일치하는 경로가 없습니다.")}</small>}
        </div>
      </>}
      <div className="api-caption">
        <strong>{tr("지표 경로")}</strong><small role="status">{paths.filter(Boolean).length} / {limit}</small>
      </div>
      {paths.map((p,i)=><div className="api-path" key={i}>
        <span aria-hidden="true">{i+1}</span>
        <input required value={p} maxLength={maxLength} placeholder="data.cpu" spellCheck={false}
          aria-label={tr("지표")+" "+(i+1)+" · "+tr("JSON 경로")}
          onChange={e=>setPath(paths.map((v,k)=>k===i?e.target.value:v))}/>
        {paths.length>1 && <button type="button" title={tr("경로 삭제")} aria-label={tr("경로 삭제")+" "+(i+1)}
          onClick={()=>setPath(paths.filter((_,k)=>k!==i))}><Trash2 size={15}/></button>}
      </div>)}
      {paths.length<limit && <button type="button" className="api-add" onClick={()=>setPath([...paths,""])}>
        <Plus size={15}/>{tr("지표 경로 추가")}
      </button>}
    </section>
  </>;
}
