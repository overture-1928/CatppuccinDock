import { Check, ChevronDown, RotateCcw, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import ThemeMode from "../../../shared/ui/ThemeMode";
import { useTheme } from "../../../shared/core/theme";
import { hexColor, inkFor, paletteFor, readability, resolvedColors, swatches } from "../../../shared/core/palette";
import { tr } from "../../../shared/lib/locale";
import { useCenter } from "../center/useHub";
import "./theme.css";

function defaultsForDocument() {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(Object.keys(swatches).filter(key => key !== "accent")
    .map(key => [key,style.getPropertyValue("--default-"+key).trim()]));
}

function Swatch({ name, color, changed, onChange, input, type }) {
  const draft = input?.value ?? null;
  const label = tr(swatches[name]);
  const invalid = draft !== null && !hexColor(draft);
  const reset = label + " · " + tr("기본색 복원");
  const id = "palette-code-" + name;
  function commit() {
    if (draft === null || invalid) return;
    type(null);
  }
  return <div className="palette-entry" data-custom={changed}>
    <label>
      <input type="color" value={color} style={{background:color}} onChange={e=>{type(null);onChange(e.target.value);}}/>
      {label}
    </label>
    <input type="text" className="palette-code" spellCheck={false} autoComplete="off"
      aria-label={label+" HEX"} aria-invalid={invalid} aria-describedby={invalid?id:undefined}
      value={draft ?? color} maxLength={12} onFocus={e=>e.target.select()}
      onChange={e=>{
        const value=e.target.value;
        const original=input ? input.original : changed ? color : null;
        type({value,original});
        onChange(hexColor(value) ?? original);
      }} onBlur={commit} onKeyDown={e=>{
        if (e.nativeEvent.isComposing || e.keyCode===229) return;
        if (e.key==="Enter") { e.preventDefault(); commit(); }
        if (e.key==="Escape" && draft!==null) {
          e.preventDefault(); e.stopPropagation(); onChange(input.original); type(null);
        }
      }}/>
    <button aria-label={reset} title={reset} disabled={!changed && draft===null}
      onClick={()=>{type(null);onChange(null);}}><RotateCcw size={14}/></button>
    {invalid && <small id={id} role="alert">{tr("3자리 또는 6자리 HEX 색상을 입력하세요.")}</small>}
  </div>;
}

export function Theme() {
  const { settings, save, preview, colors } = useCenter();
  const mode = useTheme();
  const values = colors?.[mode] ?? paletteFor(settings,mode);
  const defaults = useMemo(defaultsForDocument,[mode]);
  const resolved = resolvedColors(defaults,values);
  const scores = readability(resolved);
  const issues = scores.filter(s => s.score < 4.5);
  const suggestions = Object.fromEntries(issues.filter(s=>s.suggestion).map(s=>[s.key,s.suggestion]));
  const [group, show] = useState(0);
  const [fields, update] = useState({});
  const inputs = fields[mode] ?? {};
  const invalid = Object.values(inputs).some(field=>field && !hexColor(field.value));
  function changed(theme) {
    const original = paletteFor(settings, theme);
    return Boolean(colors?.[theme]) && Object.keys(swatches).some(key=>original[key]!==colors[theme][key]);
  }
  const dirty = changed(mode);
  function edit(next) {
    preview(old => ({...old,[mode]:next}));
  }
  function clearInputs() {
    update(old=>({...old,[mode]:{}}));
  }
  function discard() {
    clearInputs();
    preview(old => {
      const next = {...old};
      delete next[mode];
      return next;
    });
  }
  async function store() {
    if (await save({theme_colors:{...settings.theme_colors,[mode]:values}})) discard();
  }
  return <section className="palette" aria-label={tr("Catppuccin 색상")}>
    <ThemeMode dirty={{latte:changed("latte"),mocha:changed("mocha")}}/>
    <details open className="palette-fold">
      <summary className="palette-sample" data-section-key="Catppuccin 색상"
        aria-label={tr("Catppuccin 색상")} style={{background:resolved.base}}>
        <span style={{background:resolved.surface,color:resolved.text,borderColor:values.border||defaults.border}}>
          <span>
            <strong>{tr("Catppuccin 색상")}</strong>
            <span style={{color:resolved.accent}}>{mode==="latte"?"Latte":"Mocha"} · {tr("홈 미리보기")}</span>
          </span>
          <span className="palette-dots" aria-hidden="true">
            {Object.keys(swatches).slice(5).map(key=><i key={key} style={{background:resolved[key]}}/>)}
          </span>
          <ChevronDown size={16} color={inkFor(resolved.surface)} aria-hidden="true"/>
        </span>
      </summary>
      <div className="palette-body">
        <div className="palette-ratings" aria-live="polite">
          {scores.map(({key,score})=><span key={key} data-low={score<4.5}>
            {score>=4.5?<Check size={14}/>:tr("주의")} {tr(swatches[key])} {Math.floor(score*100)/100}∶1
          </span>)}
          {Object.keys(suggestions).length>0 &&
            <button onClick={()=>{edit({...values,...suggestions});clearInputs();}}>{tr("대비 보정")}</button>}
        </div>
        {issues.length>0 && <small>{tr("배경과 패널 중 낮은 명암비를 표시합니다. 권장값은 4.5 이상입니다.")}
          {issues.some(s=>!s.suggestion) && " "+tr("배경과 패널의 밝기를 비슷하게 맞춰 보세요.")}</small>}
        <div className="palette-groups" role="group" aria-label={tr("색상 종류")}>
          {["기본 색상","포인트 색상"].map((name,i)=><button key={name} aria-pressed={group===i}
            onClick={()=>show(i)}>{tr(name)}</button>)}
          <button onClick={()=>{edit({});clearInputs();}}>{tr("기본색 미리보기")}</button>
        </div>
        <div className="palette-grid">
          {Object.keys(swatches).filter((key,index)=>Math.floor(index/5)===group || inputs[key]).map(key=>
            <Swatch key={key} name={key} color={resolved[key]} changed={!!values[key]}
              input={inputs[key]} type={field=>update(old=>({...old,[mode]:{...old[mode],[key]:field}}))}
              onChange={color=>{
                const next = {...values};
                if (color) next[key] = color;
                else delete next[key];
                edit(next);
              }}/>)}
        </div>
        <div className="palette-actions">
          <small>{mode==="latte"?"Latte":"Mocha"} · {tr(dirty?"미저장":"저장됨")}</small>
          <button onClick={discard} disabled={!dirty&&!invalid}><Undo2 size={14}/>{tr("되돌리기")}</button>
          <button className="hc-main" disabled={!dirty||invalid} onClick={store}>{tr("색상 저장")}</button>
        </div>
        <small>{tr("화면 모드는 이 기기에 바로 적용됩니다. 색상은 현재 모드에만 저장됩니다.")}</small>
      </div>
    </details>
  </section>;
}
