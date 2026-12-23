import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter, write } from "../../dock/center/useHub";
export function PluginCheck({ source, reset }) {
  const h = useCenter(),
    [sample, save] = useState(null),
    [rename, set] = useState("");
  const plugins = h.settings.plugins;
  const key = JSON.stringify([source, rename, plugins]);
  const result = key === sample?.key ? sample.data : null;
  function run() {
    h.perform(async () => {
      let candidate, fields;
      try {
        candidate = JSON.parse(source);
        fields = JSON.parse(rename.trim() || "{}");
      } catch {
        throw Error("플러그인과 이관할 열의 JSON을 확인하세요.");
      }
      const data = await write("steward/plugin-trial", { candidate, rename: fields });
      save({ key, data, candidate });
    });
  }
  return (
    <div className="hc-card">
      <strong>호환성 시험</strong>
      <small>
        이름이 같은 플러그인의 버전과 권한, 예시 레코드의 열을 비교합니다. 예제 계정은 메모리에서만 만들며
        주소에 접속하지 않습니다. 기존 서비스 연결은 별도로 관리합니다.
      </small>
      <label>
        열 이름 변경 JSON
        <input value={rename} onChange={(e) => set(e.target.value)} placeholder={'{"value":"count"}'} />
      </label>
      <button disabled={!source.trim()} onClick={run}>
        예제 계정에서 설치 시험
      </button>
      {result && (
        <>
          {[result.before, result.after].map(
            (s, i) =>
              s && (
                <div key={i}>
                  <b>
                    {i ? "변경 후" : "현재"} · {s.version}
                  </b>
                  <small>
                    {s.permission === "open-link" ? "외부 링크 열기" : "연결한 JSON 읽기"} · {s.source}{" "}
                    {s.path}
                  </small>
                  <small>{JSON.stringify(s.shape)}</small>
                </div>
              ),
          )}
          <strong>
            {tr("등록")} {result.registered ? "성공" : "실패"} · 제거 {result.removed ? "성공" : "실패"}
          </strong>
          <small>이관 예시 · {JSON.stringify(result.migrated)}</small>
          {result.issues.map((t) => (
            <small key={t} role="alert">
              {t}
            </small>
          ))}
          {result.upgrade && (
            <button
              disabled={!result.registered || !result.removed || !!result.issues.length}
              onClick={async () => {
                if (
                  await h.save({
                    plugins: plugins.map((p) => (p.name === sample.candidate.name ? sample.candidate : p)),
                  })
                )
                  reset();
              }}
            >
              시험한 버전으로 변경
            </button>
          )}
        </>
      )}
    </div>
  );
}
