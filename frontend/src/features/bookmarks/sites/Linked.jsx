import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter, write } from "../../dock/center/useHub";
import { Sheet, Pick } from "../../dock/panels/Shared";
import { newKey } from "../../studio/core";
import { useDocument } from "../../operations/services/Services";
import { services } from "../../integrations/providers";
export function RemoteLink({ url, children }) {
  try {
    const u = new URL(url);
    if (["http:", "https:"].includes(u.protocol) && !u.username && !u.password)
      return (
        <a href={u.href} target="_blank" rel="noopener noreferrer">
          {children || "원문 열기"} ↗
        </a>
      );
  } catch {
    /* 자료에 주소가 없을 수 있습니다. */
  }
  return null;
}
export function useRequest(server) {
  const [busy, lock] = useState(false),
    [error, report] = useState("");
  async function request(action, key = "", term = "") {
    if (busy) return;
    lock(true);
    report("");
    try {
      return await write("catalogue/" + server, { action, key, term });
    } catch (e) {
      report(e.message);
    } finally {
      lock(false);
    }
  }
  return { request, busy, error };
}
export function Reference({ rows, titles = false }) {
  const h = useCenter(),
    wiki = useDocument("wiki");
  const [name, choose] = useState(""),
    [dest, to] = useState(""),
    [info, say] = useState("");
  const docs = wiki.records.filter((v) => v.section === "조사" || (name && v.section === name));
  async function save(v) {
    const row = docs.find((r) => r.id === dest);
    const body = [row?.body, v.citation || v.title, v.doi && "DOI " + v.doi, v.text, v.url]
      .filter(Boolean)
      .join("\n");
    if (body.length > 50000) return say("노트를 나누어 저장하세요.");
    try {
      await wiki.save(
        row
          ? wiki.records.map((r) => (r === row ? { ...row, body } : r))
          : [
              { title: v.title.slice(0, 125) || "참고문헌", section: name || "조사", body, id: newKey() },
              ...wiki.records,
            ],
      );
      say("위키에 저장했습니다.");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <div className="fg">
      <Pick
        label={tr("프로젝트")}
        items={(h.extra?.projects || []).map((v) => ({ id: v.name, name: v.name }))}
        value={name}
        empty="조사"
        set={(v) => {
          choose(v);
          to("");
        }}
      />
      <Pick label="인용할 노트" items={docs} value={dest} set={to} empty="새 조사 노트" />
      <small role="status">{info || wiki.error?.message}</small>
      {rows.map((v, i) => (
        <section key={v.id || i} className="hz-box">
          <b>{v.title}</b>
          {titles && (
            <small>
              {v.date} · {v.citation} {v.doi}
            </small>
          )}
          {v.text && <p>{v.text}</p>}
          <div className="hz-line">
            <RemoteLink url={v.url} />
            <button type="button" disabled={!wiki.data} onClick={() => save(v)}>
              출처를 노트에 연결
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
function Reading({ server, records, close }) {
  const h = useCenter(),
    [minutes, set] = useState(20),
    [id, pick] = useState(""),
    [notes, show] = useState([]),
    [info, say] = useState("");
  const { busy, request, error } = useRequest(server);
  const list = records
    .filter((v) => !v.minutes || v.minutes <= minutes)
    .toSorted((a, b) => b.minutes - a.minutes);
  const selected = list.find((v) => v.id === id) || list[0];
  return (
    <div className="fg">
      <label>
        읽을 수 있는 시간 · 분
        <input
          type="number"
          min={1}
          max={1440}
          value={minutes}
          onChange={(e) => {
            set(Math.max(1, +e.target.value));
            show([]);
          }}
        />
      </label>
      <Pick
        label="읽을 글"
        items={list.map((r) => ({
          ...r,
          name: (r.minutes ? r.minutes + "분" : "소요 시간 없음") + " · " + r.title,
        }))}
        value={selected?.id || ""}
        set={(v) => {
          pick(v);
          show([]);
          say("");
        }}
      />
      {selected ? (
        <div className="hz-line">
          <RemoteLink url={selected.url} />
          <button
            disabled={busy}
            onClick={async () => {
              const d = await request("article", selected.id);
              if (d?.text) {
                const ok = h.speech.add(selected.title, d.text);
                say(ok ? "읽기 대기열에 추가했습니다." : "대기열 공간을 확인하세요.");
              } else say("읽을 수 있는 본문이 없습니다.");
            }}
          >
            {tr("읽기 대기열에 추가")}
          </button>
          <button
            disabled={busy}
            onClick={async () => {
              const d = await request("quotes", selected.id);
              if (d) {
                show(d.quotes);
                say("표시한 문장 " + d.quotes.length + "개");
              }
            }}
          >
            표시한 문장 보기
          </button>
        </div>
      ) : (
        <small>이 시간 안에 읽을 글이 없습니다.</small>
      )}
      <small role="status">{error || info}</small>
      {notes.map((v, i) => (
        <div key={i} className="hz-box">
          <p>{v}</p>
          <button
            disabled={h.board.count >= 48}
            onClick={() => {
              close();
              h.board.setIntent({
                action: "create",
                picker: {
                  type: "personal.note",
                  noteText: [v, selected.title, selected.url].join("\n").slice(0, 2000),
                },
              });
            }}
          >
            메모로 보내기
          </button>
        </div>
      ))}
    </div>
  );
}
function Papers({ records }) {
  const [term, search] = useState("");
  return (
    <div className="fg">
      <input
        aria-label="참고문헌 검색"
        placeholder="저자 · DOI · 인용문"
        value={term}
        onChange={(e) => search(e.target.value)}
      />
      <Reference
        titles
        rows={records.filter((v) =>
          [v.title, v.text, v.doi, v.citation].join(" ").toLowerCase().includes(term.toLowerCase()),
        )}
      />
    </div>
  );
}
function Offline({ records, server }) {
  const [term, type] = useState(""),
    [id, pick] = useState(""),
    [rows, set] = useState([]);
  const { busy, request, error } = useRequest(server);
  return (
    <div className="fg">
      <small>독 서버에서 연결할 수 있는 Kiwix 자료집을 검색합니다.</small>
      <Pick
        label="검색 자료집"
        value={id}
        items={records
          .filter((v) => /^[a-zA-Z0-9_-]{1,100}$/.test(v.name))
          .map((v) => ({ id: v.name, name: v.title + " · " + v.date }))}
        set={pick}
        empty="모든 자료집"
      />
      <details>
        <summary>자료집 목록</summary>
        {records.map((r) => (
          <p key={r.id}>
            {r.title} · {r.date}
          </p>
        ))}
      </details>
      <input
        placeholder="오프라인 검색어"
        value={term}
        maxLength={200}
        onChange={(e) => type(e.target.value)}
      />
      <button
        disabled={!term.trim() || busy}
        onClick={async () => {
          const d = await request("search", id, term);
          if (d) set(d.records);
        }}
      >
        자료집 검색
      </button>
      <small>{error || "검색 결과 " + rows.length + "건"}</small>
      <Reference rows={rows} />
    </div>
  );
}
const parts = (text) =>
  text
    .split(/(?<=[.?!。])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
function Topics({ records }) {
  const [topic, set] = useState(""),
    [term, type] = useState(""),
    [id, pick] = useState("");
  const topics = [...new Set(records.map((r) => r.topic).filter(Boolean))].map((id) => ({ id, name: id }));
  const list = records.filter(
    (v) =>
      (!topic || v.topic === topic) && (v.title + " " + v.text).toLowerCase().includes(term.toLowerCase()),
  );
  const a = list.find((r) => r.id === id) || list[0],
    known = new Set(parts(a?.text || ""));
  const groups = Map.groupBy(
    list.filter((v) => v.source !== a?.source),
    (v) => v.source,
  );
  return (
    <div className="fg">
      <Pick items={topics} value={topic} label="피드 주제" empty="모든 주제" set={set} />
      <input placeholder="같은 사건을 찾을 단어" value={term} onChange={(e) => type(e.target.value)} />
      <Pick label="기준 기사" value={a?.id || ""} set={pick} items={list} />
      {a && (
        <>
          <strong>{a.source}</strong>
          <p>{a.text}</p>
          <RemoteLink url={a.url} />
        </>
      )}
      <small>최근 수신한 요약에서 기준 기사와 같은 문장을 제외합니다.</small>
      {Array.from(groups, ([source, rows]) => (
        <details key={source}>
          <summary>
            {source} · {rows.length}{tr("건")}
          </summary>
          {rows.map((r) => (
            <div key={r.id} className="hz-box">
              <RemoteLink url={r.url}>{r.title}</RemoteLink>
              <p>
                {parts(r.text)
                  .filter((s) => !known.has(s))
                  .join(" ") || "다른 문장 없음"}
              </p>
            </div>
          ))}
        </details>
      ))}
    </div>
  );
}
import {Meetings,FieldNotes,Pdf,Books,Table,Signing} from "../../workspace/research/Documents"
import {Signals,Queues,Lag,Indexing,Allocation,Tables,Backup,Releases,Dag,Buckets} from "../../operations/monitoring/ServiceOperations"
import {Prints,Parts,Vehicle,Fitness,Departures,Stations,Cooking} from "../../workspace/personal/Lifestyle"
import {Albums,ArchiveClips,Cinema} from "../../workspace/media/MediaLinks"
const tools = { koel:Albums, tubearchivist:ArchiveClips, jellyfin:Cinema,  octoprint:Prints, homebox:Parts, lubelogger:Vehicle, wger:Fitness, transit:Departures, station:Stations, tandoor:Cooking,  healthchecks:Signals, rabbitmq:Queues, kafka:Lag, meilisearch:Indexing, opencost:Allocation, clickhouse:Tables, velero:Backup, rollouts:Releases, airflow:Dag, garage:Buckets,  hedgedoc:Meetings, joplin:FieldNotes, stirlingpdf:Pdf, booklore:Books, grist:Table, documenso:Signing,  readeck: Reading, kiwix: Offline, zotero: Papers, miniflux: Topics };
export default function Linked({ provider, server, records }) {
  const h = useCenter();
  const Content = tools[provider];
  if (!Content || !h?.ready || h.forge.masked) return null;
  const title = services[provider].name;
  return (
    <>
      <button
        type="button"
        className="hz-linked"
        onClick={(e) => {
          e.stopPropagation();
          h.desk.tray.open({kind:"linked",provider,server,records});
        }}
      >
        {title} 자세히 보기
      </button>

    </>
  );
}
export function LinkedSheet({provider,server,records,close}){
 const Content=tools[provider],h=useCenter()
 return <Sheet title={services[provider].name} close={close}>{h.forge.masked?<small>개인 자료 가림</small>:<Content records={records} server={server} close={close}/>}</Sheet>
}
