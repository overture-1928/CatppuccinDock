import { Repository } from "../builder/Parts";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { Review } from "../../operations/release/GitPlan";
import { download, Choice, choices } from "../../apps/collections/Records";
import { toggle } from "./logic";
const isPrivate =
  /("(?:password|cookie|secret|token|authorization|api[_-]?key|private[_-]?key|credentials)"\s*:|bearer\s+[\w.-]{8,}|https?:\/\/[^\s/"]+:[^\s/"]+@|-----BEGIN .*PRIVATE KEY)/i;
function swap(data, lookup) {
  return JSON.parse(
    JSON.stringify(data, (key, v) =>
      ["server", "integration_id", "source_id"].includes(key) && v ? lookup(v) : v,
    ),
  );
}
export function pack(items, servers, skin) {
  const slots = new Map();
  const widgets = swap(
    items.map((w) => {
      const { title, widget_type, layout, config, schema_version, enabled, integration_id, source_id } = w;
      if (config.publication || config.blueprint) throw Error("외부 배포 연결을 해제한 사본을 선택하세요.");
      return {
        title: title || w.name,
        widget_type,
        layout,
        config,
        schema_version,
        enabled,
        integration_id,
        source_id,
      };
    }),
    (id) => {
      const s = servers.find((r) => r.id === id);
      if (!s) throw Error("이 위젯에는 가져올 수 없는 계정 전용 원본이 있습니다.");
      if (!slots.has(id)) slots.set(id, { slot: "binding" + slots.size, provider: s.provider });
      return slots.get(id).slot;
    },
  );
  const source = JSON.stringify(
    { format: "dock-widgets-1", slots: [...slots.values()], widgets, skin },
    null,
    2,
  );
  if (isPrivate.test(source) || source.length > 128000) throw Error("민감 정보 또는 용량을 확인하세요.");
  return source;
}
function Import({ h, source }) {
  const [slots, set] = useState({}),
    [theme, enable] = useState(false);
  try {
    if (isPrivate.test(source)) throw Error();
    const data = JSON.parse(source);
    if (
      data.format !== "dock-widgets-1" ||
      !Array.isArray(data.widgets) ||
      !data.widgets.length ||
      !Array.isArray(data.slots) ||
      !data.slots.every((s) => /^binding\d+$/.test(s.slot) && typeof s.provider === "string") ||
      !data.widgets.every((w) => typeof w.title === "string" && typeof w.widget_type === "string" && !w.id)
    )
      throw Error();
    const ready = data.slots.every((v) =>
      h.services.some((s) => s.provider === v.provider && s.id === slots[v.slot]),
    );
    const rows = swap(data.widgets, (id) => {
      if (!data.slots.some((s) => s.slot === id)) throw Error();
      return slots[id] || "";
    });
    return (
      <div className="wa-list">
        <b>가져올 위젯 {rows.length}개</b>
        {rows.map((w, i) => (
          <small key={i}>
            {w.title} · {w.widget_type}
            {h.widgets.some((v) => v.title === w.title) ? " · 기존 위젯 변경" : ""}
          </small>
        ))}
        {data.slots.map((v) => (
          <Choice
            key={v.slot}
            name={v.provider + " · " + v.slot}
            list={choices(h.services.filter((s) => s.provider === v.provider))}
            value={slots[v.slot] || ""}
            onChange={(id) => set({ ...slots, [v.slot]: id })}
          />
        ))}
        {data.skin && (
          <label>
            <input type="checkbox" checked={theme} onChange={(e) => enable(e.target.checked)} />독 꾸미기
            설정도 적용
          </label>
        )}
        <Review
          h={h}
          source={ready ? JSON.stringify({ widgets: rows, skin: theme ? data.skin : null }) : ""}
        />
      </div>
    );
  } catch {
    return <small role="alert">패키지 형식과 민감 정보 포함 여부를 확인하세요.</small>;
  }
}
function Stream() {
  const h = useCenter(),
    cache = useQueryClient();
  return (
    <div className="wa-list">
      <div className="wa-pair">
        <b>{h.live ? "● SSE 연결됨" : "재연결 대기"}</b>
        <button onClick={() => cache.invalidateQueries({ queryKey: ["hub-feed", h.owner] })}>
          상태 갱신
        </button>
      </div>
      <small>
        서비스 수집 시각이 바뀌면 새 측정값을 반영합니다. 서비스의 수집 주기에 따라 지연될 수 있습니다.
      </small>
      {h.services.map((s) => (
        <article key={s.id}>
          <div>
            <b>{s.name}</b>
            <small>
              {s.error ? "연결 오류" : s.at ? new Date(s.at * 1000).toLocaleString() : "수집 대기"}
            </small>
            <div className="lk-stats">
              {Object.entries(s.metrics || {}).map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <strong>{v.toLocaleString()}</strong>
                </div>
              ))}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
export default function Package({ h, title }) {
  const [ids, select] = useState([]),
    [theme, set] = useState(true),
    [source, load] = useState(""),
    [msg, say] = useState("");
  if (title.startsWith("실시간")) return <Stream />;
  function build() {
    try {
      load(
        pack(
          h.widgets.filter((v) => ids.includes(v.id)),
          h.services,
          theme ? h.wave.data?.skin : null,
        ),
      );
      say("");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <div className="wa-list">
      <small>
        서버 주소와 인증 정보는 내보내지 않습니다. 위젯에 직접 입력한 메모와 쿼리는 공유 전 검토하세요.
      </small>
      {h.widgets.map((v) => (
        <label key={v.id}>
          <input type="checkbox" checked={ids.includes(v.id)} onChange={() => select(toggle(ids, v.id))} />
          {v.name}
        </label>
      ))}
      <label>
        <input type="checkbox" checked={theme} onChange={(e) => set(e.target.checked)} />독 꾸미기 포함
      </label>
      <button disabled={!ids.length} onClick={build}>
        패키지 만들기
      </button>
      <input
        aria-label="위젯 패키지 열기"
        type="file"
        accept=".json"
        onChange={async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          if (f.size > 512000) {
            say("파일 용량을 확인하세요.");
            return;
          }
          load(await f.text());
          say("");
        }}
      />
      <textarea
        aria-label="패키지 JSON"
        value={source}
        onChange={(e) => load(e.target.value)}
        maxLength={128000}
        rows="5"
      />
      {msg && <small role="alert">{msg}</small>}
      <Repository h={h} source={source} load={load} />
      {source && (
        <>
          <button disabled={isPrivate.test(source)} onClick={() => download("dock-widgets.json", source)}>
            JSON 저장
          </button>
          <Import key={source} h={h} source={source} />
        </>
      )}
    </div>
  );
}
