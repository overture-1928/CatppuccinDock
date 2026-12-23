import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import { useState } from "react";
import { useRemote, Servers, QueryState, remote } from "../../dock/center/Bridge";
import { Choice, choices, Book } from "../../apps/collections/Records";
import { uid } from "../../apps/kit";
import { supported, toggle } from "../bindings/logic";
import { Create } from "./Studio";
import { Spec } from "./Spec";
import { go } from "./deck";
import { Control } from "../bindings/Adaptive";

function MCP({ h, s, d }) {
  const [name, set] = useState(""),
    [json, edit] = useState("{}"),
    [result, show] = useState("");
  const tool = d.tools.find((v) => v.name === name);
  async function call() {
    const args = JSON.parse(json);
    if (!args || Array.isArray(args) || typeof args !== "object") throw Error("JSON 객체가 필요합니다.");
    if (!await askUser(s.name + " · " + name + " 실행을 요청할까요? 외부 시스템에서 변경이 발생할 수 있습니다."))
      return;
    const r = await remote(s.id, "invoke", {
      revision: d.revision,
      confirm: s.name,
      item: name,
      context: json,
    });
    show((r.error ? "오류 · " : "") + r.text);
  }
  return (
    <>
      <Choice
        name="MCP 도구"
        value={name}
        list={d.tools.map((t) => [t.name, t.name])}
        onChange={(v) => {
          set(v);
          edit("{}");
          show("");
        }}
      />
      {tool && (
        <>
          <small>{tool.detail}</small>
          <pre>{tool.schema}</pre>
          <textarea aria-label="JSON 인수" value={json} onChange={(e) => edit(e.target.value)} />
          <button disabled={!d.controls} onClick={() => h.perform(call)}>
            {d.controls ? "실행 내용 확인" : "관리자 동작 허용 필요"}
          </button>
        </>
      )}
      {d.resources.map((v) => (
        <button
          key={v.uri}
          onClick={() => h.perform(async () => show((await remote(s.id, "dashboard", { item: v.uri })).text))}
        >
          {v.name} 읽기
        </button>
      ))}
      {result && <pre>{result}</pre>}
    </>
  );
}
function Secret({ h, s, d }) {
  const [date, set] = useState("");
  return (
    <>
      <strong>
        {d.name} · v{d.version}
      </strong>
      <small>
        {d.updated} 변경 · 토큰 만료 {d.expiry || "기한 없음"} · {d.renewable ? "갱신 가능" : "갱신 불가"}
      </small>
      <Book h={h} name="operations-map">
        {(book) => {
          const old = book.data.keys.find((v) => v.service === s.id && v.account === d.name);
          return (
            <>
              <label>
                교체 예정일
                <DateField type="date" value={date || old?.rotate || ""} onChange={(e) => set(e.target.value)} />
              </label>
              <button
                disabled={!date || d.name.length > 80}
                onClick={() =>
                  book.save({
                    keys: [
                      ...book.data.keys.filter((k) => k !== old),
                      {
                        id: old?.id || uid(),
                        name: s.name,
                        service: s.id,
                        account: d.name,
                        method: "기타",
                        rotate: date,
                        expires: d.expiry?.slice(0, 10) || "",
                        note: "OpenBao v" + d.version,
                      },
                    ],
                  })
                }
              >
                교체 일정에 참조 저장
              </button>
            </>
          );
        }}
      </Book>
      {d.items.map((v) => (
        <small key={v.name}>
          v{v.name} · {v.detail} {v.removed ? "삭제됨" : ""}
        </small>
      ))}
    </>
  );
}
function Cluster({ d }) {
  const [cluster, set] = useState(""),
    [filter, find] = useState("");
  const rows = d.items.filter(
    (r) =>
      (!cluster || r.cluster === cluster) &&
      [r.node, r.name, r.state, r.kind].join(" ").toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <>
      <Choice
        name="사이트"
        value={cluster}
        onChange={set}
        list={[...new Set(d.items.map((r) => r.cluster))].filter(Boolean).map((k) => [k, k])}
        empty="전체 클러스터"
      />
      <input value={filter} onChange={(e) => find(e.target.value)} placeholder="노드 · 상태 · 이름" />
      <b>
        실행 또는 온라인 {rows.filter((v) => ["running", "online"].includes(v.state)).length} / {rows.length}
      </b>
      {rows.map((v, i) => (
        <article key={i}>
          <span>{[v.cluster, v.node, v.kind, v.name].filter(Boolean).join(" / ")}</span>
          <small>
            {v.state} {v.cpu != null ? "CPU " + (v.cpu * 100).toFixed(1) + "%" : ""}{" "}
            {v.memory != null ? (v.memory / 2 ** 30).toFixed(2) + " GiB" : ""}
          </small>
        </article>
      ))}
    </>
  );
}
export function Grafana({ h, s, d }) {
  const [id, set] = useState(""),
    [panels, change] = useState([]),
    [edits, edit] = useState({});
  const blocks = panels.map((i) => ({
    kind: "prometheus",
    server: id,
    field: "query",
    label: d.items[i].name.slice(0, 40) || "PromQL",
    content: (edits[i] ?? d.items[i].expr).replaceAll("\n", " ").trim(),
    display: "trend",
  }));
  return (
    <>
      <strong>{d.name} · PromQL 패널 가져오기</strong>
      <Choice name="Prometheus 연결" list={choices(supported(h, "prometheus"))} value={id} onChange={set} />
      {d.items.map((r, i) => (
        <div key={i}>
          <label>
            <input
              type="checkbox"
              checked={panels.includes(i)}
              disabled={!panels.includes(i) && panels.length >= 6}
              onChange={() => change(toggle(panels, i))}
            />
            {r.name}
          </label>
          {panels.includes(i) && (
            <textarea
              aria-label={r.name}
              value={edits[i] ?? r.expr}
              onChange={(e) => edit({ ...edits, [i]: e.target.value })}
            />
          )}
        </div>
      ))}
      {!blocks.length && <small>패널을 최대 6개 선택하세요. 대시보드 변수는 실제 값으로 바꿔 주세요.</small>}
      {blocks.some((b) => /\$[a-zA-Z_{]/.test(b.content)) ? (
        <small>미해결 변수가 있습니다.</small>
      ) : (
        !!blocks.length && !!id && <Create h={h} title={d.name || s.name} config={{ blocks }} />
      )}
    </>
  );
}
export function Kubernetes({ h, s, item }) {
  const [cursor, set] = useState("");
  const detail = useRemote(s.id, "dashboard", { item });
  const logs = useRemote(cursor && s.id, "dashboard", { item, cursor });
  const r = detail.data;
  return (
    <div className="wa-list">
      <QueryState query={detail} />
      {r && (
        <>
          {r.items.map((v) => (
            <article key={v.name}>
              {v.name} · {v.image}
              <button
                onClick={() => {
                  if (cursor === v.name) logs.refetch();
                  else set(v.name);
                }}
              >
                최근 로그
              </button>
            </article>
          ))}
          <QueryState query={logs} />
          {logs.data && <pre>{logs.data.text || "로그 없음"}</pre>}
          <strong>이벤트</strong>
          {r.events.map((t, i) => (
            <small key={i}>{t}</small>
          ))}
          <Spec h={h} current={r.items} kind="kubernetes" />
        </>
      )}
    </div>
  );
}
function Power({ h, s }) {
  const q = useRemote(s.id, "explore", { question: "capabilities" });
  const [mac, set] = useState("");
  return (
    <>
      <small>Home Assistant에 등록한 Wake-on-LAN 서비스로 요청합니다.</small>
      <input value={mac} onChange={(e) => set(e.target.value)} placeholder="MAC 주소" />
      <button
        disabled={!q.data?.controls || !/^([a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(mac)}
        onClick={async () =>
          await askUser(mac + "에 깨우기 신호를 보낼까요?") &&
          h.perform(
            () => remote(s.id, "invoke", { revision: q.data.revision, confirm: s.name, item: mac }),
            "깨우기 요청을 보냈습니다.",
          )
        }
      >
        Wake-on-LAN
      </button>
      <small>관리형 스위치 또는 스마트 플러그</small>
      <Control block={{ server: s.id }} p={{ kind: "switch", label: s.name }} />
    </>
  );
}
function House({ h }) {
  const [list, set] = useState([]);
  const devices = supported(h, "homeassistant");
  const blocks = list.map((v) => ({
    kind: "homeassistant",
    server: v.s.id,
    field: "value",
    label: v.s.name.slice(0, 40),
  }));
  const parts = list.map(({ s, d }, i) => ({
    id: "part" + i,
    index: i,
    kind: /^(sensor|climate)\./.test(d.entity)
      ? "value"
      : /^(number|input_number)\./.test(d.entity)
        ? "slider"
        : "switch",
    label: s.name,
    x: 8 + (i % 2) * 230,
    y: 8 + Math.floor(i / 2) * 68,
    w: 220,
    h: 60,
  }));
  return (
    <div className="wa-list">
      <small>엔티티를 지정한 연결을 최대 6개 선택하세요. 장면과 조명은 확인 후 실행됩니다.</small>
      {devices.map((s) => (
        <Device key={s.id} s={s} list={list} set={set} />
      ))}
      {!!list.length && (
        <Create
          h={h}
          title="스마트 홈"
          config={{
            blocks,
            free: {
              width: 480,
              height: Math.max(80, Math.ceil(parts.length / 2) * 68 + 16),
              pages: ["홈"],
              parts,
            },
          }}
        />
      )}
    </div>
  );
}
function Device({ s, list, set }) {
  const q = useRemote(s.id, "explore", {}, 30000),
    d = q.data;
  const selected = list.some((v) => v.s.id === s.id);
  return (
    <label>
      <input
        type="checkbox"
        disabled={!d || (!selected && list.length >= 6)}
        checked={selected}
        onChange={() => set(selected ? list.filter((v) => v.s.id !== s.id) : [...list, { s, d }])}
      />
      {s.name} · {d ? d.entity + " · " + d.value : q.isError ? "엔티티 설정 확인" : "조회 중"}
    </label>
  );
}
function Detail({ h, s }) {
  const q = useRemote(s.id, "dashboard", {}, s.provider === "pdm" ? 30000 : false);
  const d = q.data,
    View = { mcp: MCP, pdm: Cluster, openbao: Secret, grafana: Grafana }[s.provider];
  return (
    <div className="wa-list">
      <QueryState query={q} />
      {d &&
        (View ? (
          <View h={h} s={s} d={d} />
        ) : (
          <>
            {d.items.map((v, i) => (
              <article key={i}>
                {v.url ? (
                  <a href={v.url} target="_blank" rel="noreferrer">
                    {v.name} ↗
                  </a>
                ) : (
                  v.name
                )}
                <small>{v.detail}</small>
              </article>
            ))}
            {s.provider === "keycloak" && (
              <button onClick={() => go(h, "운영", "Keycloak 세션")}>세션 통계</button>
            )}
          </>
        ))}
    </div>
  );
}
export default function Integrations({ h, title }) {
  const kinds = title.startsWith("SSO")
    ? ["authentik", "keycloak"]
    : title.includes("MCP")
      ? ["mcp"]
      : title.startsWith("OpenBao")
        ? ["openbao"]
        : title.startsWith("Proxmox")
          ? ["pdm"]
          : title.startsWith("Grafana")
            ? ["grafana"]
            : ["homeassistant"];
  return (
    <Servers kinds={kinds}>
      {(s) =>
        title.startsWith("Home") ? (
          <House h={h} />
        ) : title.includes("전원") ? (
          <Power s={s} h={h} />
        ) : (
          <Detail h={h} s={s} />
        )
      }
    </Servers>
  );
}
