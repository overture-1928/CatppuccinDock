import Integrations, { Kubernetes } from "../builder/Integrations";
import { useState } from "react";

import { Servers, remote, useRemote, QueryState, useRecords } from "../../dock/center/Bridge";
import { useCenter } from "../../dock/center/useHub";
import { choices, Choice } from "../../apps/collections/Records";
import { extraFields } from "../../../modules/sources/list";
import { supported } from "./logic";

function Stats({ provider, data }) {
  return (
    <div className="lk-stats">
      {Object.entries(data?.metrics || {}).map(([k, v]) => (
        <div key={k}>
          <small>{extraFields[provider]?.find((f) => f[0] === k)?.[1] || k}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}
function Hit({ r }) {
  return (
    <article>
      <div>
        {r.url ? (
          <a href={r.url} target="_blank" rel="noreferrer">
            {r.name} ↗
          </a>
        ) : (
          <b>{r.name}</b>
        )}
        <small>{r.detail}</small>
      </div>
      {r.state && <span>{r.state}</span>}
    </article>
  );
}
function Searx({ s, initial = "" }) {
  const [text, edit] = useState(initial),
    [query, submit] = useState(""),
    result = useRemote(query ? s.id : null, "explore", { item: query });
  const search = () => submit(text.trim());
  return (
    <div className="wa-list">
      <input
        type="search"
        aria-label="SearXNG 검색어"
        value={text}
        maxLength={300}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.stopPropagation();
            search();
          }
        }}
      />
      <button type="button" disabled={!text.trim()} onClick={search}>
        {s.name}에서 검색
      </button>
      <QueryState query={result} />
      {result.data?.items.length === 0 && <small>일치하는 결과가 없습니다.</small>}
      {result.data?.items.map((r, i) => (
        <Hit key={i} r={r} />
      ))}
    </div>
  );
}
export function SearchLink({ query }) {
  const h = useCenter(),
    [selected, choose] = useState(null),
    list = h?.services?.filter((v) => v.provider === "searxng") || [],
    s = list.find((r) => r.id === selected);
  if (!query.trim() || !list.length || h?.forge.masked) return null;
  return (
    <div className="lk-search">
      {list.map((v) => (
        <button key={v.id} type="button" onClick={() => choose(selected === v.id ? null : v.id)}>
          {v.name} · SearXNG {selected === v.id ? "닫기" : "검색 열기"}
        </button>
      ))}
      {s && <Searx key={query + s.id} s={s} initial={query} />}
    </div>
  );
}
function Knowledge({ h, s }) {
  const [word, find] = useState(""),
    [target, set] = useState(""),
    [doc, edit] = useState(""),
    [ok, confirm] = useState(false);
  const q = useRemote(s.id, "explore"),
    docs = useRecords(word, "wiki");
  return (
    <div className="wa-list">
      <QueryState query={q} />
      <Choice
        name="지식 베이스"
        list={choices(q.data?.items || [])}
        value={target}
        onChange={(v) => {
          set(v);
          confirm(false);
        }}
      />
      <input
        aria-label="독 위키 검색"
        value={word}
        onChange={(e) => find(e.target.value)}
        placeholder="위키 문서 검색"
      />
      <QueryState query={docs} />
      {docs.items.slice(0, 12).map((v) => (
        <button
          key={v.id}
          onClick={() => {
            edit(("# " + v.title + "\n\n" + v.snippet).slice(0, 10000));
            confirm(false);
          }}
        >
          {v.title}
        </button>
      ))}
      <label>
        전송할 Markdown · {doc.length} / 10,000
        <textarea
          maxLength={10000}
          rows="8"
          value={doc}
          onChange={(e) => {
            edit(e.target.value);
            confirm(false);
          }}
        />
      </label>
      <label>
        <input type="checkbox" checked={ok} onChange={(e) => confirm(e.target.checked)} />위 내용만 {s.name}에
        업로드하고 선택한 지식 베이스에 연결합니다.
      </label>
      {q.data && !q.data.controls && <small>서비스 연동에서 관리자 동작 실행을 허용하세요.</small>}
      <button
        disabled={!target || !doc.trim() || !ok || !q.data?.controls || h.busy}
        onClick={async () => {
          confirm(false);
          if (
            await h.perform(
              () =>
                remote(s.id, "attach", {
                  item: target,
                  context: doc,
                  confirm: s.name,
                  revision: q.data.revision,
                }),
              "지식 베이스에 연결했습니다.",
            )
          )
            edit("");
        }}
      >
        문서 연결
      </button>
    </div>
  );
}
function Explore({ s, h }) {
  const [pod, showPod] = useState("");
  const [filter, edit] = useState(""),
    [watch, pick] = useState("");
  const q = useRemote(
      s.id,
      "explore",
      {},
      s.provider === "changedetection" ? 60000 : s.provider === "kubernetes" ? 30000 : false,
    ),
    history = useRemote(watch ? s.id : null, "explore", { item: watch });
  const rows =
    q.data?.items?.filter((r) => JSON.stringify(r).toLowerCase().includes(filter.toLowerCase())) || [];
  return (
    <div className="wa-list">
      <QueryState query={q} />
      <Stats provider={s.provider} data={q.data} />
      <div className="wa-pair">
        <input
          type="search"
          aria-label="목록 필터"
          value={filter}
          onChange={(e) => edit(e.target.value)}
          placeholder="이름이나 상태로 필터"
        />
        <button onClick={() => q.refetch()}>새로고침</button>
      </div>
      {q.data?.partial && <small>리소스별 첫 300개를 표시합니다. 네임스페이스를 좁혀 주세요.</small>}
      {q.data && !rows.length && <small>표시할 항목이 없습니다.</small>}
      {rows.map((r, i) => (
        <div key={r.id || i}>
          {r.deploy && (
            <div className="lk-flow">
              <span>Service · {r.services.join(", ") || "—"}</span> → <span>Pod · {r.name}</span> ←{" "}
              <span>Deployment · {r.deploy.join(", ") || "—"}</span>
            </div>
          )}
          <Hit r={r} />
          {s.provider === "kubernetes" && (
            <>
              <button
                aria-expanded={pod === r.detail + "/" + r.name}
                onClick={() => showPod(pod === r.detail + "/" + r.name ? "" : r.detail + "/" + r.name)}
              >
                {pod === r.detail + "/" + r.name ? "상세 접기" : "Pod 상세"}
              </button>
              {pod === r.detail + "/" + r.name && <Kubernetes key={pod} h={h} s={s} item={pod} />}
            </>
          )}
          {r.seconds != null && <meter value={r.seconds} max={Math.max(1, ...rows.map((a) => a.seconds))} />}
          {s.provider === "changedetection" && (
            <>
              <button onClick={() => pick(watch === r.id ? "" : r.id)}>
                {watch === r.id ? "이력 접기" : "변경 이력"} ·{" "}
                {r.at ? new Date(r.at * 1000).toLocaleString() : "변경 없음"}
              </button>
              {watch === r.id && (
                <>
                  <QueryState query={history} />
                  {history.data?.items.map((t) => (
                    <p key={t.name}>{new Date(t.name).toLocaleString()}</p>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
function Telemetry({ h }) {
  const [sources, set] = useState({}),
    [trace, select] = useState(""),
    [filter, edit] = useState("");
  const kinds = ["alloy", "loki", "tempo"],
    id = (k) => sources[k] || supported(h, k)[0]?.id;
  const alloy = useRemote(id("alloy"), "explore"),
    loki = useRemote(id("loki"), "explore"),
    tempo = useRemote(id("tempo"), "inspect"),
    spans = useRemote(trace ? id("tempo") : null, "inspect", { item: trace });
  const matches = (t) => t.toLowerCase().includes(filter.toLowerCase());
  return (
    <div className="wa-stack">
      {kinds.map((k) => (
        <Choice
          name={k}
          key={k}
          list={choices(supported(h, k))}
          value={id(k) || ""}
          onChange={(v) => {
            set({ ...sources, [k]: v });
            select("");
          }}
          empty="기본 연결"
        />
      ))}
      <div className="wa-pair">
        <input
          aria-label="로그와 요청 필터"
          value={filter}
          onChange={(e) => edit(e.target.value)}
          placeholder="서비스 또는 trace ID"
        />
        <button
          onClick={() =>
            [alloy, loki, tempo, spans].forEach((q, i) => {
              if (i === 3 ? trace : id(kinds[i])) q.refetch();
            })
          }
        >
          함께 갱신
        </button>
      </div>
      <div className="wa-list">
        <strong>Alloy · 수집 상태</strong>
        <QueryState query={alloy} />
        <Stats provider="alloy" data={alloy.data} />
      </div>
      <div className="wa-list">
        <strong>Loki · 최근 15분</strong>
        <QueryState query={loki} />
        <Stats provider="loki" data={loki.data} />
        {loki.data?.details.filter(matches).map((line, i) => {
          const key = line.match(/\b[0-9a-f]{16}(?:[0-9a-f]{16})?\b/i)?.[0];
          return (
            <div key={i}>
              <code>{line}</code>
              {key && id("tempo") && <button onClick={() => select(key)}>요청 추적</button>}
            </div>
          );
        })}
      </div>
      <div className="wa-list">
        <strong>Tempo · 요청 시간</strong>
        <QueryState query={tempo} />
        <Choice
          name="추적 ID"
          list={(tempo.data?.items || [])
            .filter((r) => matches(r.name + r.id))
            .map((r) => [r.id, r.name + " · " + r.id])}
          value={trace}
          onChange={select}
        />
        {trace && (
          <>
            <code>{trace}</code>
            <QueryState query={spans} />
            {spans.data?.items.map((v, i) => (
              <div key={i}>
                <small>
                  {v.service} / {v.name} · +{v.start.toFixed(1)} ms · {v.duration.toFixed(1)} ms
                </small>
                <meter value={v.duration} max={Math.max(1, ...spans.data.items.map((s) => s.duration))} />
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
export default function Connections({ h, title }) {
  const name = title.split(" ")[0];
  if (name === "Grafana")
    return (
      <>
        <Telemetry h={h} />
        <details>
          <summary>Grafana 패널을 위젯으로</summary>
          <Integrations h={h} title={title} />
        </details>
      </>
    );
  const provider =
    { CloudNativePG: "cnpg", "changedetection.io": "changedetection", Open: "openwebui" }[name] ||
    name.toLowerCase();
  return (
    <Servers kinds={[provider]}>
      {(s) =>
        provider === "searxng" ? (
          <Searx s={s} />
        ) : provider === "openwebui" ? (
          <Knowledge h={h} s={s} />
        ) : (
          <Explore s={s} h={h} />
        )
      }
    </Servers>
  );
}
