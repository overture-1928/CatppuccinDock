import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { Section, QueryState, Servers, useRemote, remote, blob } from "../../dock/center/Bridge";
import { Containers } from "./Remote";
import { Picker, Multi } from "../../dock/appearance/Customize";
import { endpoints, metricsFor, Readout, useReading, count } from "../../dock/center/Surface";
import { blank, fields, metric } from "../../../modules/custom/model";
import { uid } from "../../apps/kit";
import { api } from "../../../shared/lib/api";
import { extended } from "../../../modules/sources/list";

export function useDocument(app) {
  const h = useCenter(),
    qc = useQueryClient(),
    queryKey = ["orbit", h.owner, app];
  const q = useQuery({ queryKey, queryFn: () => api("workspace/" + app), refetchOnWindowFocus: true });
  async function save(records) {
    const data = await api("workspace/" + app, {
      method: "PUT",
      body: JSON.stringify({ records, revision: q.data.revision }),
    });
    qc.setQueryData(queryKey, data);
    await qc.invalidateQueries({ queryKey: ["workspace", h.owner] });
    await q.refetch();
  }
  return { ...q, records: q.data?.records || [], save };
}

function bookmark(h, title, url = "", existing) {
  h.setPanel("");
  h.quickAdd(
    existing
      ? { kind: "bookmark", item: { ...existing, name: title, url } }
      : { kind: "bookmark", title: title.slice(0, 100), url },
  );
}
function pin(h, servers, title) {
  const catalog = h.board.catalog.data;
  const blocks = servers
    .flatMap((s) =>
      (fields[s.provider] || []).slice(0, Math.max(1, Math.floor(6 / servers.length))).map((f) => ({ s, f })),
    )
    .slice(0, 6)
    .map(({ s, f }, i) => ({
      ...blank(s.provider, i, catalog),
      ...metric(f),
      server: s.id,
      label: (s.name + " · " + f[1]).slice(0, 40),
    }));
  if (!blocks.length) return;
  h.setPanel("");
  h.board.showWidgets(false);
  h.board.setIntent({
    action: "create",
    picker: {
      bookmark: true,
      seed: {
        id: null,
        title: title.slice(0, 70),
        widget_type: "custom.canvas",
        config: { columns: 2, blocks, window: "1h", refresh_interval: 60 },
        enabled: true,
        schema_version: 1,
        source_id: null,
        integration_id: null,
        layout: { x: 0, y: 0, w: 6, h: 4 },
      },
    },
  });
}
const groups = ["상태와 리소스", "배포 내역", "로그", "제어"];
export function ServiceProfile({ link }) {
  const h = useCenter(),
    list = endpoints(h),
    [ids, select] = useState(h.extra.bindings?.[link.id] || h.linkup.data?.profiles.find(v=>v.link===link.id)?.servers || []),
    [sections, set] = useState(h.extra.sections?.[link.id] || groups);
  const linked = ids.map((i) => list.find((s) => s.id === i)).filter(Boolean);
  const charts = linked.filter((s) => metricsFor(s).length),
    dockers = linked.filter((s) => ["docker", "portainer"].includes(s.provider));
  const logs = linked.filter((s) => ["loki", "opensearch"].includes(s.provider));
  const events = h.events.filter(
    (e) => e.kind === "activity" && linked.some((s) => e.message.includes(s.name)),
  );
  return (
    <>
      <Section name={"서비스 연결 · " + linked.length}>
        <small>처음 선택한 연결을 마우스 오버에 우선 사용합니다.</small>
        <Multi items={list} value={ids} set={select} limit={12} />
        <Multi items={groups.map((id) => ({ id, name: id }))} value={sections} set={set} />
        <button
          onClick={() =>
            h.saveExtra({
              bindings: { ...h.extra.bindings, [link.id]: ids },
              sections: { ...h.extra.sections, [link.id]: sections },
            })
          }
        >
          상세 구성 저장
        </button>
      </Section>
      {linked.length > 0 && (
        <>
          {sections.includes(groups[0]) && (
            <div className="orbit-grid">
              {linked.map((s) => (
                <div className="hc-card" key={s.id}>
                  {metricsFor(s).length ? (
                    <Readout server={s} />
                  ) : (
                    <button onClick={() => h.setPanel("상태", s.id)}>
                      {s.name} · {s.error ? "확인 필요" : "상태 열기"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!!charts.length && (
            <button onClick={() => pin(h, charts, link.title)}>요약 위젯을 북마크에 배치</button>
          )}
          {sections.includes(groups[1]) && (
            <Section name="배포와 변경 기록">
              {!events.length && <small>변경 기록 없음</small>}
              {events.slice(0, 15).map((e) => (
                <p key={e.id}>
                  {new Date(e.at * 1000).toLocaleString()} · {e.message}
                </p>
              ))}
            </Section>
          )}
          {sections.includes(groups[2]) &&
            logs.map((s) => (
              <Section key={s.id} name={s.name + " 로그"}>
                {s.provider === "opensearch" ? (
                  <Browse server={s} />
                ) : (
                  <Readout server={s} field="details" full />
                )}
              </Section>
            ))}
          {sections.includes(groups[3]) &&
            dockers.map((s) => (
              <Section key={s.id} name={s.name + " 컨테이너 제어"}>
                <Containers server={s} />
              </Section>
            ))}
        </>
      )}
    </>
  );
}
function Candidates({ server }) {
  const h = useCenter(),
    pve = server.provider === "proxmox",
    inv = useReading(pve ? server : null),
    q = useRemote(pve ? null : server.id, server.provider === "kubernetes" ? "discover" : "containers");
  const data = inv.data?.inventory,
    rows = pve ? [...(data?.nodes || []), ...(data?.guests || [])] : q.data?.rows || [];
  const [filter, set] = useState("");
  return (
    <>
      <QueryState query={pve ? inv : q} />
      <input placeholder="대상 이름으로 필터" value={filter} onChange={(e) => set(e.target.value)} />
      <small>등록한 연결이 보고한 항목만 표시합니다. 접근 주소와 지표를 확인한 뒤 저장하세요.</small>
      <div className="bridge-scroll">
        {rows
          .filter((r) => r.name.toLowerCase().includes(filter.toLowerCase()))
          .map((r) => (
            <div key={r.id} className="hc-card">
              <strong>
                {r.name} · {r.status || r.state}
              </strong>
              <small>{r.url || r.image || r.type}</small>
              <div className="hc-row">
                <button onClick={() => bookmark(h, r.name, r.url)}>{tr("북마크 추가")}</button>
                <button onClick={() => pin(h, [server], r.name + " · 서버 현황")}>서버 위젯 만들기</button>
              </div>
            </div>
          ))}
      </div>
      {q.data?.truncated && <small>일부 항목만 표시 중</small>}
    </>
  );
}
function Discovery() {
  const h = useCenter(),
    [id, pick] = useState("");
  const list = endpoints(h).filter((s) =>
    ["kubernetes", "proxmox", "docker", "portainer"].includes(s.provider),
  );
  const s = list.find((v) => v.id === id);
  return (
    <>
      <Picker
        label={tr("서비스 자동 발견")}
        items={list}
        value={id}
        onChange={pick}
        placeholder="Docker · Kubernetes · Proxmox"
      />
      {s && <Candidates key={id} server={s} />}
    </>
  );
}
function AudioTracks({ server, item }) {
  const h = useCenter(),
    q = useRemote(server.id, "browse", { item }),
    [url, set] = useState("");
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return (
    <>
      <QueryState query={q} />
      {url && <audio src={url} controls autoPlay />}
      {q.data?.rows.map((t) => (
        <button
          key={t.id}
          onClick={() =>
            h.perform(
              async () => set(URL.createObjectURL(await blob(server.id, "listen", { item, cursor: t.id }))),
              "",
            )
          }
        >
          ▶ {t.title}
        </button>
      ))}
      <small>트랙당 최대 64 MiB</small>
    </>
  );
}
async function push(h, s, q, params, message, action = "sync") {
  if (!await askUser(s.name + " · " + message)) return;
  await h.perform(async () => {
    await remote(s.id, action, { ...params, revision: q.data.revision, confirm: s.name });
    await q.refetch();
  }, "연결에 반영했습니다.");
}
function FeedSync({ server, subscription }) {
  const doc = useDocument("feeds"),
    h = useCenter(),
    q = useRemote(server.id, "browse", { item: subscription.id });
  const local = doc.records.find((r) => r.url === subscription.url);
  function merge(row) {
    const read = new Set(local.read);
    if (row.read) read.add(row.hash);
    else read.delete(row.hash);
    h.perform(() =>
      doc.save(doc.records.map((r) => (r === local ? { ...r, read: Array.from(read).slice(-500) } : r))),
    );
  }
  return (
    <>
      <QueryState query={q} />
      {q.data?.rows.map((r) => (
        <div className="hc-card" key={r.id}>
          <strong>{r.title}</strong>
          <small>FreshRSS · {r.read ? "읽음" : "미확인"}</small>
          {local && local.read.includes(r.hash) !== r.read && (
            <button onClick={() => merge(r)}>독에 읽음 상태 적용</button>
          )}
          <button
            onClick={() =>
              push(h, server, q, { item: r.id, flag: !r.read }, r.title + " 읽음 상태를 변경할까요?")
            }
          >
            서버에서 {r.read ? "읽지 않음" : "읽음"} 처리
          </button>
        </div>
      ))}
    </>
  );
}
function Replicate({ server, q }) {
  const h = useCenter(),
    rss = server.provider === "freshrss",
    tasks = server.provider === "vikunja",
    doc = useDocument("feeds");
  const items = tasks ? h.today.tasks : rss ? doc.records : h.links.filter((l) => !l.managed);
  const [local, set] = useState(""),
    [chosen, pick] = useState("");
  const r = q.data.rows.find((x) => x.id === chosen),
    line = items.find((l) => l.id === local);
  const matched = r && items.find((l) => (tasks ? l.name === r.title : l.url === r.url));
  async function pull() {
    if (!r) return;
    if (rss)
      return h.perform(() =>
        doc.save([{ id: uid(), title: r.title.slice(0, 100), url: r.url, read: [] }, ...doc.records]),
      );
    if (!tasks) return bookmark(h, r.name, r.url, matched);
    const due = r.due && r.due > "1900" ? r.due : null;
    if (!await askUser(r.title + " · 할 일" + (matched ? "을 갱신" : "에 추가") + "할까요?")) return;
    await h.perform(async () => {
      const action = async (method, path, body) => h.today.write.mutateAsync({ method, path, body });
      const body = { name: r.title, due, important: matched?.important || false };
      if (matched) {
        await action("PUT", "tasks/" + matched.id, body);
        if (r.done !== matched.done) await action("PUT", "tasks/" + matched.id, { done: r.done });
        return;
      }
      const result = await action("POST", "tasks", body);
      const fresh = result.tasks.find((t) => t.name === r.title);
      if (r.done && fresh) await action("PUT", "tasks/" + fresh.id, { done: true });
    });
  }
  return (
    <>
      <small>외부 항목을 선택하면 가져올 수 있습니다. 내 항목을 선택하면 서버로 전송할 수 있습니다.</small>
      <Picker
        label="서버 항목"
        items={q.data.rows.map((v) => ({ id: v.id, name: (v.name || v.title) + (v.done ? " · 완료" : "") }))}
        value={chosen}
        onChange={pick}
        placeholder="새 항목으로 보내기"
      />
      {r && (
        <>
          <small>{r.url || r.due}</small>
          <button disabled={rss && (!r.url || !!matched || !doc.data)} onClick={pull}>
            {matched ? (rss ? "이미 구독 중" : "독에 변경 반영") : "독으로 가져오기"}
          </button>
          {rss && (
            <Section name="기사별 읽음 동기화">
              <FeedSync server={server} subscription={r} />
            </Section>
          )}
        </>
      )}
      <Picker
        label="내 항목"
        items={items.map((x) => ({ ...x, name: x.title || x.name }))}
        value={local}
        onChange={set}
      />
      {line && (
        <>
          <small>{line.url || line.name}</small>
          <button
            disabled={rss && !!r}
            onClick={() =>
              push(
                h,
                server,
                q,
                {
                  item: chosen,
                  question: line.title || line.name,
                  flag: !!line.done,
                  context: line.url || "",
                },
                r
                  ? (r.title || r.name) + " 항목을 선택한 내용으로 갱신할까요?"
                  : (line.title || line.name) + " 항목을 추가할까요?",
              )
            }
          >
            {r ? "선택한 서버 항목 갱신" : "서버에 새로 추가"}
          </button>
        </>
      )}
    </>
  );
}
function Browse({ server }) {
  const h = useCenter(),
    [term, set] = useState(""),
    [query, search] = useState(""),
    [item, select] = useState(""),
    kind = server.provider;
  const q = useRemote(server.id, "browse", { question: query });
  return (
    <>
      {["opensearch", "audiobookshelf"].includes(kind) && (
        <div className="hc-row">
          <input value={term} placeholder={tr("검색어")} onChange={(e) => set(e.target.value)} />
          <button
            onClick={() => {
              search(term);
              select("");
            }}
          >
            {tr("검색")}
          </button>
        </div>
      )}
      <QueryState query={q} />
      {q.data && (
        <>
          <div className="hc-row">
            <small>{q.data.rows.length}개 표시</small>
            <button onClick={() => q.refetch()}>{tr("다시 조회")}</button>
          </div>
          {["linkwarden", "freshrss", "vikunja"].includes(kind) ? (
            <Replicate server={server} q={q} />
          ) : (
            <div className="bridge-scroll">
              {q.data.rows.map((r, i) => (
                <div key={r.id || i} className="hc-card">
                  {kind === "alertmanager" ? (
                    <>
                      <strong>
                        {r.name} · {r.state}
                      </strong>
                      <small>{JSON.stringify(r.labels)}</small>
                      <button
                        onClick={() =>
                          push(
                            h,
                            server,
                            q,
                            { item: r.id, minutes: 60 },
                            r.name + " 경보와 같은 레이블을 가진 알림을 1시간 음소거할까요?",
                            "silence",
                          )
                        }
                      >
                        경보 확인 · 1시간 음소거
                      </button>
                    </>
                  ) : kind === "audiobookshelf" ? (
                    <>
                      <button onClick={() => select(r.id === item ? "" : r.id)}>{r.title}</button>
                      {item === r.id && <AudioTracks server={server} item={item} />}
                    </>
                  ) : (
                    <pre>
                      {r["@timestamp"]} {r.level} {String(r.message || "")}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
function FileHits({ s, term }) {
  const q = useRemote(s.id, "find", { question: term });
  return (
    <div className="hc-card">
      <strong>
        {s.name} · {q.data?.rows.length ?? "…"}
      </strong>
      <QueryState query={q} />
      {q.data?.rows.map((r) => (
        <div key={r.path + r.key}>
          <b>{r.name}</b>
          <small>{r.path}</small>
        </div>
      ))}
      {q.data?.truncated && <small>검색 범위를 초과해 일부 결과만 표시합니다.</small>}
    </div>
  );
}
export function FileSearch() {
  const h = useCenter(),
    [term, set] = useState(""),
    [text, search] = useState("");
  const servers = h.services.filter((s) =>
    ["paperless", "minio", "webdav", "nextcloud"].includes(s.provider),
  );
  return (
    <Section name="통합 파일 검색">
      <small>WebDAV · Nextcloud · MinIO 파일명과 Paperless 문서 검색 · 서버별 최대 12개 폴더</small>
      <div className="hc-row">
        <input value={term} placeholder="파일 또는 문서 이름" onChange={(e) => set(e.target.value)} />
        <button disabled={!servers.length || !term.trim()} onClick={() => search(term.trim())}>
          전체 검색
        </button>
      </div>
      {!servers.length && <small>파일 서비스를 먼저 등록하세요.</small>}
      {text && servers.map((s) => <FileHits key={s.id} s={s} term={text} />)}
    </Section>
  );
}
export function Connections() {
  const h = useCenter(),
    kinds = ["alertmanager", "opensearch", "audiobookshelf", "vikunja", "linkwarden", "freshrss"];
  return (
    <>
      <Section name="서비스 자동 발견">
        <Discovery />
      </Section>
      <Section name="연동 탐색 · 검색과 동기화">
        <Servers kinds={Object.keys(extended)}>
          {(s) => (
            <>
              <div className="hc-row">
                <strong>{extended[s.provider].name}</strong>
                <button
                  onClick={() => {
                    count(h, "service", s.id);
                    pin(h, [s], s.name);
                  }}
                >
                  {tr("북마크에 배치")}
                </button>
              </div>
              {kinds.includes(s.provider) ? <Browse server={s} /> : <Readout server={s} full />}
            </>
          )}
        </Servers>
      </Section>
    </>
  );
}
