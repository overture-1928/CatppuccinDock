import { useState } from "react";
import { write } from "../../dock/center/useHub";
export function Spec({ h, current, kind }) {
  const [source, set] = useState(""),
    [result, show] = useState();
  return (
    <details>
      <summary>YAML 변경 검토</summary>
      <small>
        비밀값을 제거한 구성을 입력하세요. 서비스별 이미지와 환경 변수 이름, 의존 관계를 확인합니다.
      </small>
      <textarea
        value={source}
        onChange={(e) => {
          set(e.target.value);
          show(null);
        }}
      />
      <button
        disabled={!source}
        onClick={() => h.perform(async () => show((await write("wave/spec", { kind, source })).items))}
      >
        구성 비교
      </button>
      {result && (
        <div className="wa-list">
          {result.map((r) => {
            const actual = current.find((v) => v.name === r.name);
            return (
              <small key={r.name}>
                {r.name} ·{" "}
                {actual
                  ? actual.image === r.image
                    ? "동일 이미지"
                    : actual.image + " → " + r.image
                  : "신규 " + r.image}{" "}
                · 환경 변수 {r.keys.join(", ") || "—"} · 의존 {r.depends.join(", ") || "—"}
              </small>
            );
          })}
          {current
            .filter((v) => !result.some((r) => r.name === v.name))
            .map((v, i) => (
              <small key={i}>{v.name} · 입력한 구성에 없음</small>
            ))}
        </div>
      )}
    </details>
  );
}
