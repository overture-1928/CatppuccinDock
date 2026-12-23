import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { downloadText } from "../../bookmarks/collections";
import { endpoints, metricsFor, Readout, useReading } from "../../dock/center/Surface";
import { Section, Servers, remote, useRemote, QueryState, blob } from "../../dock/center/Bridge";
import { Remove, Picker } from "../../dock/appearance/Customize";
import { useOps } from "../../dock/center/Desk";
import { useHistory } from "./readings";
import { jobSources } from "../../dock/center/DockLive";
const date = (t) => (t ? new Date(t * 1000).toLocaleString(displayLocale()) : "기록 없음");
const format = (value) =>
  Object.entries(value || {})
    .map(([k, v]) => k + " " + (typeof v === "number" ? +v.toFixed(2) : v))
    .join(" · ");
const devices = ["jenkins", "transmission", "zigbee"],
  git = ["github", "gitlab", "argocd", "flux"],
  infra = ["proxmox", "kubernetes", "docker", "portainer", "longhorn", "ceph", "truenas", "pbs"];
const matches = (row, filter) => JSON.stringify(row).toLowerCase().includes(filter.trim().toLowerCase());
function safe(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}
export function LiveBookmarks() {
  const h = useCenter(),
    [id, select] = useState(""),
    [server, choose] = useState(""),
    [field, pick] = useState(""),
    [query, set] = useState("");
  const list = endpoints(h).filter((s) => metricsFor(s).length),
    bindings = h.studio.data?.bindings || {},
    s = list.find((r) => r.id === server);
  function edit(id) {
    const v = bindings[id];
    select(id);
    choose(v?.server || "");
    pick(v?.field || "");
    set(v?.query || "");
  }
  return (
    <Section name="실시간 북마크와 내부 탐색">
      <Picker label={tr("북마크")} items={h.links} value={id} onChange={edit} />
      <div className="hc-pair">
        <Picker
          label={tr("서비스")}
          value={server}
          items={list}
          onChange={(v) => {
            choose(v);
            pick("");
            set("");
          }}
        />
        <Picker
          label="표시할 값"
          value={field}
          items={metricsFor(s).map(([id, name]) => ({ id, name }))}
          onChange={pick}
        />
      </div>
      {s?.provider === "prometheus" && (
        <input placeholder="sum(up)" value={query} onChange={(e) => set(e.target.value)} />
      )}
      <button
        disabled={!id || !s || !field}
        onClick={() => h.saveStudio({ bindings: { ...bindings, [id]: { server, field, query } } })}
      >
        링크 옆에 표시
      </button>
      {Object.entries(bindings).map(([k, b]) => (
        <div className="hc-row" key={k}>
          <button onClick={() => edit(k)}>
            {h.links.find((x) => x.id === k)?.title || "제거된 링크"} ·{" "}
            {list.find((x) => x.id === b.server)?.name} · {b.field}
          </button>
          <button onClick={() => h.inspect(k)}>내부 탐색</button>
          <Remove
            label="연결 표시"
            onClick={() =>
              h.saveStudio({
                bindings: Object.fromEntries(Object.entries(bindings).filter(([i]) => i !== k)),
              })
            }
          />
        </div>
      ))}
    </Section>
  );
}
function Resource({ row: r }) {
  return (
    <div className="hc-card">
      <div className="hc-row">
        {safe(r.url) ? (
          <a href={safe(r.url)} target="_blank" rel="noreferrer">
            {r.name} ↗
          </a>
        ) : (
          <b>{r.name}</b>
        )}
        <small>
          {r.group} · {r.state || r.status}
        </small>
      </div>
      {r.revision && (
        <small>
          {r.changes || r.applied !== undefined ? "목표 " : "커밋 "}
          {r.revision}
          {r.applied && " · 적용 " + r.applied}
        </small>
      )}
      {r.changes?.length > 0 && <small>불일치 · {r.changes.join(", ")}</small>}
      {r.image && <small>{r.image}</small>}
    </div>
  );
}
function Virtual({ s, link }) {
  const q = useReading(s),
    data = q.data?.inventory;
  return (
    <>
      <QueryState query={q} />
      {data?.guests?.map((g, i) => (
        <Resource
          key={i}
          row={{
            ...g,
            group: g.node,
            url:
              safe(link.url) && g.vmid
                ? new URL(
                    "/#v1:0:=" + (g.type === "lxc" ? "lxc" : "qemu") + "/" + encodeURIComponent(g.vmid),
                    link.url,
                  ).href
                : null,
          }}
        />
      ))}
    </>
  );
}
function RemoteList({ s }) {
  const q = useRemote(
    s.id,
    devices.includes(s.provider)
      ? "device"
      : ["docker", "portainer"].includes(s.provider)
        ? "containers"
        : "inventory",
    s.provider === "github" ? { item: "repos" } : {},
  );
  return (
    <>
      <QueryState query={q} />
      {q.data?.rows?.map((r, i) => (
        <Resource key={i} row={r} />
      ))}
    </>
  );
}
export function Inside({ link }) {
  const h = useCenter(),
    b = h.studio.data?.bindings[link.id],
    s = endpoints(h).find((x) => x.id === b?.server);
  if (!s) return null;
  return (
    <Section name={s.name + " · 내부 탐색"} open>
      <Readout server={s} full promql={b.query} />
      <div className="bridge-scroll">
        {s.provider === "proxmox" ? (
          <Virtual s={s} link={link} />
        ) : (
          git.concat(devices, "docker", "portainer", "kubernetes").includes(s.provider) && (
            <RemoteList s={s} />
          )
        )}
      </div>
    </Section>
  );
}
async function resources(s) {
  const k = s.provider;
  if (["docker", "portainer"].includes(k)) return (await remote(s.id, "containers")).rows;
  if (git.includes(k) || k === "kubernetes") return (await remote(s.id, "inventory")).rows;
  const result = await api("integrations/" + k + "/" + encodeURIComponent(s.id) + "/refresh", {
    method: "POST",
  });
  if (result.error) throw Error(result.error);
  if (k === "proxmox")
    return [
      ...result.data.nodes.map((n) => ({ ...n, group: n.name })),
      ...result.data.guests.map((g) => ({ ...g, group: g.node, state: g.type + " · " + g.status })),
      ...(result.data.storage || []).map((v) => ({
        ...v,
        name: v.storage,
        group: v.node,
        state: "스토리지 · " + v.status,
      })),
    ];
  return (result.details || result.data?.details || []).map((name) => ({ name, group: "스토리지" }));
}
function Inventory({ deploy = false }) {
  const h = useCenter(),
    [text, type] = useState(""),
    [only, toggle] = useState(false);
  const services = endpoints(h).filter((s) => (deploy ? git : infra).includes(s.provider));
  const queries = useQueries({
    queries: services.map((s) => ({
      queryKey: ["inventory", h.owner, s.id],
      queryFn: () => resources(s),
      staleTime: 20000,
      retry: false,
      refetchInterval: deploy ? 60000 : false,
    })),
  });
  if (!services.length) return <small>{(deploy ? git : infra).join(", ")} 연결을 추가하세요.</small>;
  return (
    <>
      <input
        placeholder={deploy ? "배포, 브랜치, 커밋 또는 리소스 검색" : "서버, VM, 컨테이너, 서비스, 볼륨 검색"}
        value={text}
        onChange={(e) => type(e.target.value)}
      />
      {deploy && (
        <label>
          <input type="checkbox" checked={only} onChange={(e) => toggle(e.target.checked)} />
          실패 및 GitOps 불일치만
        </label>
      )}
      <div className="bridge-scroll">
        {queries.map((q, i) => {
          const s = services[i],
            rows = (q.data || []).filter(
              (r) =>
                matches([s.name, r], text) &&
                (!only ||
                  /fail|error|degraded|outofsync|blocked/i.test([r.state, r.group].join(" ")) ||
                  (r.applied && r.revision && r.applied !== r.revision)),
            );
          const groups = new Map();
          for (const r of rows) {
            const group = r.group || s.provider;
            if (!groups.has(group)) groups.set(group, []);
            groups.get(group).push(r);
          }
          return (
            <details key={s.id} open={!!text || deploy || services.length < 3}>
              <summary>
                {s.name} · {s.provider} · {rows.length}
              </summary>
              <QueryState query={q} />
              <button onClick={() => q.refetch()}>{tr("다시 조회")}</button>
              {[...groups].map(([group, list]) => (
                <details key={group} open={!!text || deploy || groups.size < 4}>
                  <summary>
                    {group} · {list.length}
                  </summary>
                  {list.map((r, j) => (
                    <Resource key={j} row={r} />
                  ))}
                </details>
              ))}
            </details>
          );
        })}
      </div>
    </>
  );
}
function Controls({ s }) {
  const h = useCenter(),
    q = useRemote(s.id, "device", {}, 30000),
    [confirm, type] = useState(""),
    [intent, pick] = useState(null),
    client = useQueryClient();
  const actions = { build: "빌드", resume: "재개", pause: "일시정지", ON: "켜기", OFF: "끄기" };
  return (
    <>
      <QueryState query={q} />
      {q.data && !q.data.controls && <small>연결 편집에서 관리자 제어를 허용한 뒤 실행할 수 있습니다.</small>}
      {q.data?.rows.map((r) => (
        <div className="hc-row" key={r.id}>
          <b>{r.name}</b>
          <small>{r.state}</small>
          {q.data.controls &&
            r.actions.map((k) => (
              <button
                key={k}
                onClick={() => {
                  type("");
                  pick({ item: r.id, name: r.name, revision: q.data.revision, question: k });
                }}
              >
                {actions[k]}
              </button>
            ))}
        </div>
      ))}
      {intent && (
        <div className="hc-card">
          <b>
            {intent.name} · {actions[intent.question]}
          </b>
          <label>
            {tr("연결 이름")} {s.name} 입력
            <input value={confirm} onChange={(e) => type(e.target.value)} />
          </label>
          <button
            disabled={confirm !== s.name}
            onClick={() =>
              h.perform(async () => {
                await remote(s.id, "device", {
                  item: intent.item,
                  revision: intent.revision,
                  question: intent.question,
                  confirm,
                });
                pick(null);
                await q.refetch();
                client.invalidateQueries({ queryKey: ["dock-operations", h.owner] });
              }, "실행 요청을 보냈습니다.")
            }
          >
            대상 확인 후 실행
          </button>
          <button onClick={() => pick(null)}>{tr("취소")}</button>
        </div>
      )}
    </>
  );
}
function Traffic() {
  const h = useCenter(),
    ops = useOps(),
    bindings = h.studio.data?.bindings || {},
    edges = h.settings.dependencies;
  const name = (id) => h.services.find((s) => s.id === id)?.name || "미연결";
  return (
    <>
      <small>등록한 의존 관계와 연결된 북마크의 최근 응답 시간, 라우터의 누적 전송량입니다.</small>
      {h.services.map((s) => {
        const d = ops.data?.services[s.id],
          targets = edges.filter((e) => e.source === s.id);
        const paths = h.links.filter((l) => bindings[l.id]?.server === s.id);
        if (!paths.length && !targets.length && !d?.interfaces?.length) return null;
        return (
          <div className="nova-route" key={s.id}>
            <strong>{s.name}</strong>
            <div>
              {targets.map((t) => (
                <div key={t.target}>↳ {name(t.target)}</div>
              ))}
              {paths.map((l) => (
                <button key={l.id} onClick={() => h.inspect(l.id)}>
                  ↳ {l.title} · {ops.data?.states[l.id]?.history.at(-1)?.ms ?? "—"} ms
                </button>
              ))}
              {d?.interfaces?.map((n) => (
                <div key={n.name}>
                  {n.name} ↓ {(n.rx / 1048576).toFixed(1)} ↑ {(n.tx / 1048576).toFixed(1)} MiB
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
async function analyze(id, bucket) {
  const folders = [""],
    files = [],
    sizes = {},
    seen = new Set(),
    errors = [];
  let requests = 0;
  while (folders.length && requests < 32) {
    const item = folders.shift();
    if (seen.has(item)) continue;
    seen.add(item);
    let cursor = "";
    do {
      requests++;
      try {
        const page = await remote(id, "files", { item, bucket, cursor });
        if (page.truncated) errors.push(item + " 일부 생략");
        for (const r of page.rows) {
          if (r.folder) {
            folders.push(r.key);
            continue;
          }
          files.push(r);
          let path = "/";
          sizes[path] = (sizes[path] || 0) + r.size;
          for (const part of r.key.split("/").slice(0, -1)) {
            path += part + "/";
            sizes[path] = (sizes[path] || 0) + r.size;
          }
        }
        cursor = page.cursor || "";
      } catch (e) {
        errors.push(item + " " + e.message);
        break;
      }
    } while (cursor && requests < 32);
  }
  const bySize = new Map();
  for (const f of files)
    if (f.size > 0 && f.size <= 4194304) {
      if (!bySize.has(f.size)) bySize.set(f.size, []);
      bySize.get(f.size).push(f);
    }
  const candidates = [...bySize.values()].filter((v) => v.length > 1).flat();
  return { sizes, files, errors, limited: requests >= 32, candidates };
}
function Storage({ s }) {
  const h = useCenter(),
    q = useRemote(s.provider === "minio" ? s.id : null, "files"),
    [bucket, choose] = useState(""),
    [data, set] = useState(null),
    [copies, show] = useState(null);
  async function hash() {
    const groups = new Map();
    for (const f of data.candidates.slice(0, 20)) {
      const b = await blob(s.id, "preview", { item: f.key, bucket });
      const digest = await crypto.subtle.digest("SHA-256", await b.arrayBuffer());
      const key = Array.from(new Uint8Array(digest)).join(".");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(f.key);
    }
    show([...groups.values()].filter((list) => list.length > 1));
  }
  return (
    <>
      <QueryState query={q} />
      {s.provider === "minio" && (
        <Picker
          label="버킷"
          items={(q.data?.rows || []).map((r) => ({ id: r.bucket, name: r.name }))}
          value={bucket}
          onChange={(v) => {
            choose(v);
            set(null);
          }}
        />
      )}
      <button
        disabled={s.provider === "minio" && !bucket}
        onClick={() =>
          h.perform(async () => {
            show(null);
            set(await analyze(s.id, bucket));
          }, "")
        }
      >
        폴더 분석 · 최대 32회 조회
      </button>
      {data && (
        <>
          <small>
            {data.files.length}개 파일 {data.limited && " · 조회 상한 도달"}
          </small>
          <div className="bridge-scroll">
            {Object.entries(data.sizes)
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => (
                <div className="hc-row" key={k}>
                  <span>{k}</span>
                  <meter value={v} max={data.sizes["/"] || 1} />
                  <small>{(v / 1048576).toFixed(2)} MiB</small>
                </div>
              ))}
            {data.errors.map((t, i) => (
              <small key={i}>{t}</small>
            ))}
          </div>
          <small>
            4 MiB 이하로 크기가 같은 파일 {data.candidates.length}개 중 처음 20개를 내려받아 SHA-256을
            비교합니다.
          </small>
          <button disabled={!data.candidates.length} onClick={() => h.perform(hash, "")}>
            중복 확인
          </button>
          {copies && <small>동일한 파일 묶음 {copies.length}{tr("개")}</small>}
          {copies?.map((list, i) => (
            <pre key={i}>{list.join("\n")}</pre>
          ))}
        </>
      )}
    </>
  );
}
function Incident() {
  const h = useCenter(),
    history = useHistory(),
    [event, pick] = useState("");
  const alarms = h.events.filter((e) => e.kind === "alarm"),
    chosen = alarms.find((e) => e.id === event) || alarms[0];
  const [now] = useState(() => Date.now() / 1000);
  const logs = h.services.filter((s) => s.provider === "loki");
  const start = chosen?.at || now;
  const name = chosen?.message.split(" · ")[0];
  const end = h.events
    .filter((e) => e.kind === "recovery" && e.at > start && e.message.split(" · ")[0] === name)
    .at(-1)?.at;
  const entries = h.events.filter((e) => e.at > start - 900 && e.at < (end || now) + 900).reverse();
  const queries = useQueries({
    queries: logs.map((s) => ({
      queryKey: ["incident", h.owner, s.id, start],
      queryFn: () => remote(s.id, "window", { at: Math.floor(start), minutes: 20 }),
      enabled: !!chosen,
      retry: false,
    })),
  });
  if (!chosen) return <small>현재 기록에 장애 경보가 없습니다.</small>;
  const lines = [
    "# " + name + " 장애 보고서",
    "발생 " + date(start),
    end ? "복구 " + date(end) + " · " + Math.ceil((end - start) / 60) + "분" : "복구 기록 없음",
    "## 시간순 변경",
    ...entries.map((e) => "- " + date(e.at) + " · " + e.message),
    "## 관측 지표",
    ...h.services.flatMap((s) =>
      (history.data?.series?.[s.id] || [])
        .filter(([t]) => t >= start - 3600 && t <= (end || now) + 3600)
        .slice(-12)
        .map(([t, v]) => "- " + date(t) + " " + s.name + " · " + format(v)),
    ),
    "## 발생 전후 20분 로그",
    ...queries.flatMap((q, i) => [logs[i].name, ...(q.data?.details || [q.error?.message || "조회 중"])]),
  ];
  const body = lines.join("\n");
  return (
    <>
      <Picker
        label="발생 경보"
        items={alarms.map((e) => ({ id: e.id, name: date(e.at) + " " + e.message }))}
        value={chosen.id}
        onChange={pick}
      />
      <pre className="bridge-copy">{body}</pre>
      <div className="hc-row">
        <button onClick={() => downloadText(body, "text/markdown", "incident.md")}>{tr("보고서 저장")}</button>
        <button
          onClick={() =>
            h.askAI({
              question: name + " 장애 원인과 확인 절차를 정리해 줘",
              mode: "report",
              context: body.slice(0, 14000),
            })
          }
        >
          AI 검토
        </button>
      </div>
    </>
  );
}
function Journal() {
  const h = useCenter(),
    [server, pick] = useState(""),
    [text, type] = useState(""),
    data = h.studio.data?.journal || [];
  return (
    <>
      <Picker items={endpoints(h)} value={server} label="대상 서비스" onChange={pick} />
      <textarea
        placeholder="변경 사항, 점검 결과, 다음 작업"
        maxLength={2000}
        value={text}
        onChange={(e) => type(e.target.value)}
      />
      <button
        disabled={!server || !text.trim() || data.length >= 200}
        onClick={async () => {
          if (await h.saveStudio({ journal: [{ server, message: text, at: Date.now() / 1000 }, ...data] }))
            type("");
        }}
      >
        일지 남기기
      </button>
      {data
        .filter((j) => !server || j.server === server)
        .map((j) => (
          <div className="hc-row" key={j.at}>
            <small>
              {date(j.at)} · {h.services.find((s) => s.id === j.server)?.name}
            </small>
            <span>{j.message}</span>
            <Remove
              label="일지"
              confirm
              onClick={() => h.saveStudio({ journal: data.filter((v) => v !== j) })}
            />
          </div>
        ))}
    </>
  );
}
function Manual() {
  const h = useCenter(),
    ops = useOps(),
    [include, check] = useState(false);
  const list = endpoints(h),
    name = (id) => list.find((s) => s.id === id)?.name || "미연결";
  const text = [
    "# 내 홈랩",
    h.date,
    "## 자산",
    ...(h.extra.assets || []).map(
      (a) => "- " + [a.kind, a.name, a.system, a.version, a.specs].filter(Boolean).join(" · "),
    ),
    "## 의존 관계",
    ...h.settings.dependencies.map((e) => "- " + name(e.source) + " → " + name(e.target)),
    ...list.flatMap((s) => [
      "## " + s.name + " · " + s.provider,
      "마지막 점검 " + date(s.at),
      format(ops.data?.services[s.id]?.metrics),
      ...(include
        ? (h.studio.data?.journal || [])
            .filter((j) => j.server === s.id)
            .map((j) => "- " + date(j.at) + " " + j.message)
        : []),
    ]),
  ].join("\n");
  return (
    <>
      <label>
        <input type="checkbox" checked={include} onChange={(e) => check(e.target.checked)} />
        운영 일지 포함
      </label>
      <pre className="bridge-copy">{text}</pre>
      <button onClick={() => downloadText(text, "text/markdown", "homelab-" + h.date + ".md")}>
        Markdown 문서 저장
      </button>
    </>
  );
}
function Channel() {
  const h = useCenter(),
    [channel, choose] = useState(h.studio.data.channel),
    [delay, set] = useState(h.studio.data.delay);
  return (
    <>
      <small>
        최근 24시간 이내 읽지 않은 경보를 각각 한 번 더 전달합니다. 자동화에서 수신 채널을 먼저 등록하세요.
      </small>
      <div className="hc-pair">
        <label>
          대기 시간(분)
          <input type="number" min={1} max={1440} value={delay} onChange={(e) => set(+e.target.value)} />
        </label>
        <select value={channel} aria-label="재알림 대상" onChange={(e) => choose(e.target.value)}>
          <option value="">사용 안 함</option>
          {["discord", "telegram", "ntfy"].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <button onClick={() => h.saveStudio({ channel, delay })}>재알림 저장</button>
    </>
  );
}
export function Escalation() {
  const h = useCenter();
  return (
    h.studio.data && (
      <Section name="미확인 경보 재알림">
        <Channel />
      </Section>
    )
  );
}
function Jobs() {
  const h = useCenter(),
    q = useOps(),
    [filter, type] = useState("");
  return (
    <>
      <input
        placeholder="작업, 도서 또는 서비스 검색"
        value={filter}
        onChange={(e) => type(e.target.value)}
      />
      {h.services
        .filter((s) => [...jobSources, "calibre", "komga", "talk", "prowlarr"].includes(s.provider))
        .map((s) => {
          const d = q.data?.services[s.id];
          if (!matches([s.name, d], filter)) return null;
          return (
            <div className="hc-card" key={s.id}>
              <b>
                {s.name} · {s.provider}
              </b>
              <small>
                {date(s.at)} · {d?.error || format(d?.metrics)}
              </small>
              {d?.metrics?.progress != null && <progress value={d.metrics.progress} max="100" />}
              {d?.details
                ?.filter((t) => matches([s.name, t], filter))
                .map((t, i) => (
                  <span key={i}>{t}</span>
                ))}
              <button
                onClick={() =>
                  h.perform(async () => {
                    await api("integrations/" + s.provider + "/" + s.id + "/refresh", { method: "POST" });
                    await q.refetch();
                  }, "")
                }
              >
                {tr("다시 조회")}
              </button>
            </div>
          );
        })}
    </>
  );
}
export function OperationsPlus() {
  const h = useCenter();
  return (
    <Section
      name="통합 운영 · 인벤토리와 작업"
      open={!!h.server && h.services.some((s) => s.id === h.server && devices.includes(s.provider))}
    >
      <Section name="서버 인벤토리 · 통합 검색">
        <Inventory />
      </Section>
      <Section name="배포 추적과 GitOps 차이">
        <Inventory deploy />
      </Section>
      <Section name="진행 중인 작업과 서비스 기록">
        <Jobs />
      </Section>
      <Section
        name="빌드 · 전원 · 다운로드 제어"
        open={!!h.server && h.services.some((s) => s.id === h.server && devices.includes(s.provider))}
      >
        <Servers kinds={devices}>{(s) => <Controls s={s} />}</Servers>
      </Section>
      <Section name="네트워크 지도">
        <Traffic />
      </Section>
      <Section name="장애 보고서">
        <Incident />
      </Section>
      <Section name="스토리지와 중복 파일 분석">
        <Servers kinds={["webdav", "minio"]}>{(s) => <Storage s={s} />}</Servers>
      </Section>
      <Section name="서비스 운영 일지">
        <Journal />
      </Section>
      <Section name="홈랩 문서 생성">
        <Manual />
      </Section>
    </Section>
  );
}
