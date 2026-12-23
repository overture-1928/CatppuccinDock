import { useRef, useState } from "react";
import { Check } from "lucide-react";
import { useTheme } from "../../shared/core/theme";
import { hexColor, inkFor, swatches } from "../../shared/core/palette";
import { tr } from "../../shared/lib/locale";
import { sequence } from "./bookmarkColors";
import "./icon-color.css";

type Props = { value: string; onValueChange: (color: string) => void };

export default function IconColorPicker({ value, onValueChange }: Props) {
  useTheme();
  const previous = useRef("");
  const [typed, setTyped] = useState<string|null>(null);
  const text = typed ?? value;
  const normalized = hexColor(text);
  function choose(color:string) {
    setTyped(null);
    onValueChange(color);
  }
  const custom = /^#[a-f\d]{6}$/i.test(value);
  const style = getComputedStyle(document.documentElement);
  function token(name: string) {
    return hexColor(style.getPropertyValue("--"+name)) ?? "#89b4fa";
  }
  return <div className="icon-color-picker">
    <label className="checkbox-label">
      <input type="checkbox" checked={custom} onChange={event => {
        if (!event.target.checked) previous.current = value;
        choose(event.target.checked ? previous.current || token("blue") : "auto");
      }}/>
      {tr("아이콘 색상 직접 지정")}
    </label>
    {custom ? <div className="icon-color-options">
      <div className="icon-color-custom">
        <input type="color" aria-label={tr("아이콘 색상")} value={normalized ?? value}
          onChange={event => choose(event.target.value)}/>
        <input type="text" aria-label={tr("아이콘 색상 코드")} value={text}
          autoComplete="off" spellCheck={false} placeholder="#89b4fa"
          aria-invalid={!normalized} pattern="#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})" required
          onInvalid={event=>{event.preventDefault();event.currentTarget.focus();}}
          onChange={event => setTyped(event.target.value.trim())}
          onBlur={()=>{if(typed!==null && normalized)choose(normalized);}}
          onKeyDown={event=>{
            if (event.nativeEvent.isComposing || event.keyCode===229) return;
            if (event.key==="Escape" && typed!==null) {
              event.preventDefault();
              setTyped(null);
            } else if (event.key==="Enter") {
              event.preventDefault();
              if (normalized) choose(normalized);
            }
          }}/>
      </div>
      <div role="group" aria-label={tr("아이콘 색상 모음")}>
        {sequence.map(name=>{
          const color = token(name);
          const selected = normalized === color;
          const label = tr(swatches[name as keyof typeof swatches]);
          return <button key={name} type="button" aria-pressed={selected}
            aria-label={label} title={label+" · "+color}
            onClick={()=>choose(color)}>
            <span style={{backgroundColor:color,color:inkFor(color)}}>{selected && <Check size={14}/>}</span>
          </button>;
        })}
      </div>
      {!normalized && <small role="alert">{tr("색상 코드가 올바르지 않습니다.")} #abc · #aabbcc</small>}
    </div> : <p className="settings-description">
      {tr("카테고리 안의 순서에 따라 초록 → 복숭아 → 빨강 → 파랑 → 보라로 반복됩니다. 라이트·다크 테마에 맞춰 자동으로 바뀝니다.")}
    </p>}
  </div>;
}
