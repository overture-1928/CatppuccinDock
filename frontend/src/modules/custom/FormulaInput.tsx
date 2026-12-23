import { useRef } from "react";
import { numericBlock, type Block } from "./model";
import { references } from "./formula";

export function FormulaInput({
  before,
  value,
  change,
}: {
  before: Block[];
  value: string;
  change: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const used = references(value);
  function insert(letter: string) {
    const el = input.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length,
      end = el.selectionEnd ?? start;
    if (value.length - (end - start) >= 128) return;
    change(value.slice(0, start) + letter + value.slice(end));
    el.focus();
    requestAnimationFrame(() => el.setSelectionRange(start + 1, start + 1));
  }
  return (
    <div className="formula-editor">
      <label>
        계산식
        <input
          ref={input}
          value={value}
          required
          maxLength={128}
          autoComplete="off"
          onChange={(e) => change(e.target.value.toUpperCase())}
        />
      </label>
      {before.some(numericBlock) ? (
        <>
          <div className="formula-references" role="group" aria-label="계산식에 넣을 숫자">
            {before.map((b, i) => {
              const letter = "ABCDEF"[i];
              return (
                numericBlock(b) && (
                  <button
                    type="button"
                    key={i}
                    data-used={used.has(letter)}
                    title={b.label}
                    aria-label={letter + " " + b.label + " 넣기"}
                    onClick={() => insert(letter)}
                  >
                    <b>{letter}</b>
                    <span>{b.label}</span>
                  </button>
                )
              );
            })}
          </div>
          <small>항목을 누르면 커서 위치에 넣습니다. 예시 A / B * 100</small>
        </>
      ) : (
        <small>앞에 숫자나 지표를 추가하면 계산식에 넣을 수 있습니다. 상수도 사용할 수 있습니다.</small>
      )}
    </div>
  );
}
