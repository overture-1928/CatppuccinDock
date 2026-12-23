import {tr} from "../../../shared/lib/locale.js";
import {Counterexamples} from "../../workspace/Intelligence"
import { useState } from "react";
import { useCenter, write } from "../../dock/center/useHub";
import { useHistory } from "../../operations/services/readings";
import { useOps } from "../../dock/center/Desk";
import { useGo } from "../../dock/center/Bridge";
import { api } from "../../../shared/lib/api";
import { hostOf } from "../collections";
import { allLinks, stamp } from "../../dock/panels/logic";
import { sources } from "../../dock/panels/Operations";
import { Pick } from "../../dock/panels/Shared";

const outage = (e) => e.kind === "alarm" && !e.message.startsWith("알림 · ");
export function Weekly() {
  const h = useCenter(),
    d = h.desk,
    since = Date.now() / 1000 - 7 * 86400;
  const done = d.completed.filter((v) => v.at >= since),
    alerts = d.events.filter((e) => e.at >= since && outage(e));
  const pending = h.today.tasks.filter((t) => !t.done);
  const links = new Map(allLinks(h.page).map((l) => [l.id, l.name])),
    counts = new Map();
  for (const k of d.opened) if (links.has(k)) counts.set(k, (counts.get(k) || 0) + 1);
  const top = [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([k, n]) => links.get(k) + " · " + n + "회");
  const report = [
    ["완료한 할 일", done.map((t) => t.name)],
    ["많이 연 서비스", top],
    ["장애 알림", alerts.map((a) => stamp(a.at) + " " + a.message)],
    ["남은 할 일", pending.map((t) => (t.important ? "★ " : "") + t.name + " " + (t.due || ""))],
  ];
  const context = report
    .map(([label, list]) => label + " " + list.length + "건\n" + list.slice(0, 40).join("\n").slice(0, 3200))
    .join("\n");
  return (
    <div className="dk-body">
      <strong>최근 7일 · {stamp(since)}부터</strong>
      <div className="dk-grid">
        {report.map(([label, rows]) => (
          <details key={label} open>
            <summary>
              {label} · {rows.length}
            </summary>
            <div className="dk-list">
              {rows.map((v, i) => (
                <small key={i}>{v}</small>
              ))}
            </div>
          </details>
        ))}
      </div>
      <small>완료와 방문은 기록을 시작한 시점부터 집계합니다. 남은 할 일은 현재 기준입니다.</small>
      <button
        onClick={() =>
          h.askAI({
            mode: "weekly",
            scopes: ["tasks", "bookmarks", "events"],
            requireScopes: true,
            context,
            question: "이번 주 성과와 반복 장애를 근거로 다음 주 우선순위 세 가지와 첫 행동을 정리해 줘.",
          })
        }
      >
        AI 주간 회고
      </button>
    </div>
  );
}

export function Organize() {
  const h = useCenter(),
    [tab, pick] = useState(h.activeTab),
    [offset, skip] = useState(0);
  const groups = h.page.tabs.flatMap((t) =>
    t.categories.map((c) => ({ id: c.id, name: t.name + " / " + c.name })),
  );
  const list = allLinks({ ...h.page, tabs: h.page.tabs.filter((t) => t.id === tab) });
  const page = list.slice(offset, offset + 35),
    categories = groups.slice(0, 80);
  const catalog = {
    categories: categories.map((c, i) => [i + 1, c.name.slice(0, 60)]),
    bookmarks: page.map((l, i) => [
      i + 1,
      l.name.slice(0, 65),
      hostOf(l.url).slice(0, 60),
      (l.tags || []).join(",").slice(0, 45),
    ]),
  };
  const context = JSON.stringify(catalog);
  return (
    <div className="dk-body">
      <Pick
        items={h.page.tabs}
        value={tab}
        label="정리할 탭"
        set={(k) => {
          pick(k);
          skip(0);
        }}
      />
      <small>
        이름, 호스트, 태그와 기존 카테고리 이름을 사용합니다. 한 번에 35개, 목적지는 처음 80개까지 제안합니다.
        답변 검토 후 이동 대상을 고르세요.
      </small>
      <div className="dk-row">
        <button disabled={!offset} onClick={() => skip(offset - 35)}>
          이전 묶음
        </button>
        <span>
          {page.length ? offset + 1 : 0}~{offset + page.length} / {list.length}
        </span>
        <button disabled={offset + 35 >= list.length} onClick={() => skip(offset + 35)}>
          다음 묶음
        </button>
      </div>
      <button
        disabled={!page.length || categories.length < 2 || context.length > 14000}
        onClick={() =>
          h.askAI({
            mode: "organize",
            scopes: ["bookmarks"],
            requireScopes: true,
            context,
            organize: {
              categories,
              links: page.map(({ id, name, category, location }) => ({ id, name, category, location })),
            },
            question: "북마크를 기존 카테고리로 분류하고 이동 이유를 짧게 써 줘.",
          })
        }
      >
        AI 분류 제안 받기
      </button>
      {categories.length < 2 && <small>카테고리를 두 개 이상 만들어 주세요.</small>}
    </div>
  );
}
export function Moves({ parsed, offer }) {
  const h = useCenter(),
    [checked, set] = useState([]),
    [applied, done] = useState([]);
  const seen = new Set(),
    groups = new Map();
  if (!offer) return null;
  for (const v of Array.isArray(parsed?.moves) ? parsed.moves : []) {
    if (!Number.isInteger(v?.bookmark) || !Number.isInteger(v.category)) continue;
    const link = offer.links[v.bookmark - 1],
      to = offer.categories[v.category - 1];
    if (!link || !to || link.category === to.id || seen.has(link.id)) continue;
    seen.add(link.id);
    if (!groups.has(to)) groups.set(to, []);
    groups.get(to).push({ ...link, reason: typeof v.reason === "string" ? v.reason.slice(0, 180) : "" });
  }
  async function move(to, rows) {
    const chosen = rows.filter((v) => checked.includes(v.id) && !applied.includes(v.id));
    if (!chosen.length) return;
    await h.perform(async () => {
      const result = await api("bookmark-tools/bulk", {
        method: "POST",
        body: JSON.stringify({
          action: "move",
          ids: chosen.map((v) => v.id),
          category_id: to.id,
          expected_categories: Object.fromEntries(chosen.map((v) => [v.id, v.category])),
        }),
      });
      h.rememberMove(result.undo_id);
      done((old) => [...old, ...chosen.map((v) => v.id)]);
      const next = await api("portal");
      h.raw.tabs = next.tabs;
    }, "이동했습니다. 휴지통에서 이전 위치로 복원할 수 있습니다.");
  }
  return (
    <div className="dk-body">
      <small>체크한 북마크만 아래 위치로 옮깁니다. 이동한 묶음마다 휴지통에서 원래 카테고리로 되돌릴 수 있습니다.</small>
      {!groups.size && <small>적용 가능한 이동 제안이 없습니다.</small>}
      {[...groups].map(([to, rows]) => (
        <div key={to.id} className="dk-body">
          <strong>이동할 위치 · {to.name}</strong>
          {rows.map((l) => (
            <label key={l.id}>
              <input
                type="checkbox"
                disabled={applied.includes(l.id)}
                checked={checked.includes(l.id)}
                onChange={(e) =>
                  set(e.target.checked ? [...checked, l.id] : checked.filter((k) => k !== l.id))
                }
              />
              <span>
                <strong>{l.name}</strong> · {applied.includes(l.id) ? "이동 완료" : l.reason}
                <br />
                <small>기존 위치 · {l.location}</small>
              </span>
            </label>
          ))}
          <button
            disabled={h.pending || !rows.some((v) => checked.includes(v.id) && !applied.includes(v.id))}
            onClick={() => move(to, rows)}
          >
            선택한 항목 이동
          </button>
        </div>
      ))}
    </div>
  );
}
export function Incident() {
  const h = useCenter(),
    q = useHistory(),
    ops = useOps(),
    list = sources(h, q.data, ops.data);
  const [selected, set] = useState([]),
    [reason, ask] = useState(""),
    [log, edit] = useState("");
  const values = list
    .filter((s) => selected.includes(s.id))
    .map((s) => ({
      name: s.name,
      metrics: s.rows.slice(-6).map(([at, v]) => [stamp(at), v]),
      error: ops.data?.services[s.id]?.error || "",
    }));
  const events = h.desk.events
    .filter((e) => outage(e) || e.kind === "recovery" || e.kind === "activity")
    .slice(0, 20);
  const marks = Object.values(h.desk.prefs.marks)
    .sort((a, b) => b.at - a.at)
    .slice(0, 12);
  const context = [
    "선택한 대상과 최근 측정값",
    JSON.stringify(values).slice(0, 5500),
    "최근 변경 및 장애 기록",
    JSON.stringify(events.map((e) => [stamp(e.at), e.message])).slice(0, 3000),
    JSON.stringify(marks.map((m) => [stamp(m.at), m.kind, m.label])).slice(0, 1200),
    "사용자 로그",
    log,
  ].join("\n");
  return (
    <div className="dk-body">
      <small>최대 6개 대상의 최근 표본, 변경 메모와 운영 기록을 함께 검토합니다.</small>
      <div className="dk-list">
        {list.map((s) => (
          <label key={s.id}>
            <input
              type="checkbox"
              checked={selected.includes(s.id)}
              onChange={(e) =>
                set(e.target.checked ? [...selected, s.id] : selected.filter((k) => k !== s.id))
              }
            />
            {s.name} · {s.rows.length}{tr("개 표본")}
          </label>
        ))}
      </div>
      <button onClick={()=>{h.desk.setIncident({title:reason.slice(0,80),service:values[0]?.name});h.forge.setJump({panel:"운영",section:"장애 대응실과 사후 조치"});h.setPanel("운영")}}>장애 보고서와 후속 작업 작성</button>
      <Counterexamples reason={reason}/>
      <input placeholder="분석할 증상" value={reason} onChange={(e) => ask(e.target.value)} maxLength={450} />
      <textarea
        rows={3}
        maxLength={3500}
        placeholder="민감한 정보를 제거한 로그 (선택)"
        value={log}
        onChange={(e) => edit(e.target.value)}
      />
      <button
        disabled={selected.length > 6 || (!values.length && !events.length && !log)}
        onClick={() =>
          h.askAI({
            mode: "report",
            scopes: ["events", "servers"],
            requireScopes: true,
            context,
            question:
              (reason || "최근 장애") +
              " · 여러 지표의 동시 변화와 로그를 비교해 원인 후보, 반증과 확인 순서를 정리해 줘.",
          })
        }
      >
        AI 장애 분석 준비
      </button>
    </div>
  );
}
export function Knowledge() {
  const h = useCenter(),
    go = useGo(),
    [query, type] = useState(""),
    [results, set] = useState(null),
    [selected, pick] = useState([]),
    [scope, change] = useState([]);
  const options = {
    documents: "문서",
    pages: "보관한 페이지",
    bookmarks: "북마크",
    apps: "앱 · 위키",
    notes: "메모",
  };
  function reset() {
    set(null);
    pick([]);
  }
  async function find() {
    reset();
    await h.perform(async () => {
      const r = await write("ai/search", {
        question: query,
        scopes: scope,
        focus: "",
        app: "",
        embed: false,
      });
      set(r.items);
      pick(r.items.slice(0, 5));
    }, "");
  }
  return (
    <div className="dk-body">
      <small>AI 설정에서 허용한 범위를 검색하고 인용할 자료를 고르세요.</small>
      <input
        type="search"
        placeholder="내 자료에 질문하기"
        value={query}
        maxLength={600}
        onChange={(e) => {
          type(e.target.value);
          reset();
        }}
      />
      <div className="dk-row">
        {Object.entries(options).map(([k, label]) => (
          <button
            key={k}
            aria-pressed={scope.includes(k)}
            onClick={() => {
              reset();
              change(scope.includes(k) ? scope.filter((v) => v !== k) : [...scope, k]);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <button disabled={!scope.length || !query.trim() || h.pending} onClick={find}>
        개인 자료 검색
      </button>
      {results?.length === 0 && <small>관련 자료가 없습니다.</small>}
      {results?.map((r, i) => (
        <div key={i} className="dk-row">
          <label>
            <input
              type="checkbox"
              checked={selected.includes(r)}
              onChange={(e) => pick(e.target.checked ? [...selected, r] : selected.filter((v) => v !== r))}
            />
            {r.title} · {r.snippet.slice(0, 100)}
          </label>
          {r.app === "bookmark" ? (
            <a target="_blank" rel="noreferrer" href={h.links.find((l) => l.id === r.id)?.url}>
              {tr("원문")}
            </a>
          ) : (
            r.app !== "document" && r.app !== "note" && <button onClick={() => go(r)}>{tr("원문")}</button>
          )}
        </div>
      ))}
      {selected.length > 0 && (
        <button
          disabled={selected.length > 10}
          onClick={() =>
            h.askAI({
              question: query + " · 자료 번호 [1] 형식으로 근거를 인용하고 찾을 수 없는 내용은 밝혀 줘.",
              items: selected,
              scopes: scope,
              requireScopes: true,
            })
          }
        >
          {tr("선택한")} {selected.length}개로 답변 준비 · 최대 10개
        </button>
      )}
    </div>
  );
}
export function Automation() {
  const h = useCenter(),
    [query, type] = useState("");
  return (
    <div className="dk-body">
      <textarea
        maxLength={900}
        placeholder="CPU가 85를 넘으면 알림을 만들고 5분 뒤 점검 할 일을 추가해 줘"
        value={query}
        onChange={(e) => type(e.target.value)}
      />
      <small>AI가 만든 단계와 분기를 검토한 뒤 자동화 편집기에서 시작 조건을 지정하세요.</small>
      <button disabled={!query.trim()} onClick={() => h.askAI({ question: query, mode: "flow" })}>
        자동화 초안 만들기
      </button>
    </div>
  );
}
