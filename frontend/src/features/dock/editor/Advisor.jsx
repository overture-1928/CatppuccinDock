import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter, write } from "../center/useHub";
import { QueryState, useRemote } from "../center/Bridge";
import { uid } from "../../apps/kit";
import { Moves } from "../../bookmarks/tools/Insights";
import { allLinks } from "../panels/logic";
import { Choice, choices, download } from "../../apps/collections/Records";
import { useBook } from "../../apps/collections/book";
import { id } from "./layout";
import { FreeCard } from "../../widgets/designer/FreeCard";
import { moveReport } from "../../apps/collections/atlas";
import { day } from "../../apps/collections/lifeTools";
import { AIDraft } from "../../integrations/builder/Intelligence";
import { extraFields } from "../../../modules/sources/list";
const modes = {
 "AI 서비스 구성 분석":["structure",["servers"],"여러 서비스가 동시에 멈출 수 있는 지점과 감시 누락을 찾아 줘."],
 "AI 위젯 수정":["revise",["servers"],"이 위젯을 두 배 넓히고 1분마다 갱신해 줘."],
 "AI 복구 사례 검색":["responsebook",["servers","events","documents","apps"],"이전에 비슷한 장애를 어떻게 해결했는지 사례와 점검 순서를 알려 줘."],
 "AI 대시보드 구성":["boardplan",["servers"],"등록한 서버 지표로 상태와 부하를 한눈에 볼 대시보드를 구성해 줘."],
  "AI 독 운영 비서": [
    "operator",
    ["servers", "events"],
    "서버 상태를 요약하고 점검 순서와 요약 위젯을 제안해 줘.",
  ],
  "AI 자동화 제작기": ["flowplan", ["servers"], "관측값이 80을 넘으면 확인할 일을 만드는 흐름을 제안해 줘."],
  "AI 위젯 제작": ["design", ["servers"], "현재 지표를 한눈에 볼 수 있는 위젯 배치를 만들어 줘."],
  "AI 장애 분석": [
    "diagnose",
    ["servers", "events"],
    "최근 장애의 원인 후보와 안전한 확인 순서를 근거와 함께 알려 줘.",
  ],
  "AI 홈랩 설계": ["capacity", ["servers"], "현재 부하와 여유 용량으로 서비스 배치와 이전 순서를 제안해 줘."],
  "AI 북마크 큐레이터": [
    "curate",
    ["bookmarks"],
    "용도가 비슷한 링크를 기존 카테고리에 분류하고 근거를 알려 줘.",
  ],
  "AI 주간 비서": [
    "weekplan",
    ["events", "apps", "tasks"],
    "일정과 작업, 장애 후속 조치를 반영해 오늘부터 7일간 할 일을 제안해 줘.",
  ],
  "AI 문서 자동 정리": [
    "crosslink",
    ["documents", "pages", "apps", "bookmarks"],
    "문서별로 관련 프로젝트, 위키와 북마크를 찾아 주제별로 묶어 줘.",
  ],
};
const names = {
  servers: "서버",
  documents: "문서",
  pages: "보관함",
  bookmarks: "북마크",
  apps: "앱",
  tasks: "할 일",
  events: "이벤트",
};
function outline(atlas) {
  return {
    hosts: atlas.machines.map(({ name, cpu, ram, vlans }, i) => [i + 1, name, cpu, ram, vlans]),
    instances: atlas.instances.map(({ name, role, host, needs, cpu, ram, vlan }, i) => [
      i + 1,
      name,
      role,
      atlas.machines.findIndex((v) => v.id === host) + 1,
      atlas.instances.findIndex((v) => v.id === needs) + 1,
      cpu,
      ram,
      vlan,
    ]),
    storage: atlas.volumes.map((v) => [
      v.name,
      v.size,
      v.used,
      atlas.instances.findIndex((x) => x.id === v.guest) + 1,
    ]),
    releases: atlas.releases.slice(-15).map((v) => [v.name, v.tag, v.next, v.state, v.note.slice(0, 160)]),
  };
}
const parse = (text) => {
  try {
    return JSON.parse(text.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, ""));
  } catch {
    return null;
  }
};
const str = (x) => (typeof x === "string" ? x : "");
const arr = (x) => (Array.isArray(x) ? x.slice(0, 60) : []);
const at = (items, k) => (Number.isInteger(k) && k > 0 ? items?.[k - 1] : null);
export default function Advisor(props) {
  const h = useCenter();
  const q = useQuery({ queryKey: ["assistant", h.owner], queryFn: () => api("hub/ai") });
  return q.data ? <Panel {...props} h={h} settings={q.data.settings} /> : <QueryState query={q} />;
}
function Panel({ h, title, settings, card, apply }) {
  const [mode, scopes, prompt] = modes[title];
  const [widgetId,changeWidget]=useState("")
  const widget=h.board.dashboard.data?.widgets.find(w=>w.id===widgetId)
  const [question, ask] = useState(prompt),
    [term, search] = useState(""),
    [log, attach] = useState(""),
    [tab, choose] = useState(h.activeTab),
    [proof, show] = useState(null),
    [answer, set] = useState(null),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const [server, pick] = useState(settings.routes?.[mode]?.server || settings.server),
    [model, type] = useState(settings.routes?.[mode]?.model || settings.model);
  const servers = h.services.filter(
    (s) =>
      ["ollama", "openwebui", "openai", "claude", "gemini"].includes(s.provider) &&
      (!settings.local || ["ollama", "openwebui"].includes(s.provider)),
  );
  const selected = servers.find((s) => s.id === server) || servers[0];
  const allowed = scopes.every((k) => settings.scopes.includes(k));
  const models = useRemote(allowed && selected?.id, "models");
  const using = model || models.data?.items?.[0] || "";
  const atlas = useBook(h.owner, allowed && ["capacity", "diagnose"].includes(mode), h.perform, "atlas");
  const gallery = useBook(h.owner, mode === "design" && !card, h.perform, "gallery");
  const blocks = card?.blocks?.length
    ? card.blocks
    : [{ kind: "number", label: "예시 지표", amount: 60, unit: "%" }];
  const source = blocks.map((b, index) => ({
    index,
    kind: b.kind,
    label: b.label,
    field: b.field,
    unit: b.unit,
  }));
  const signature = JSON.stringify([
    selected?.id,
    using,
    question,
    mode,
    term,
    tab,
    log,
    source,
    widgetId,h.board.dashboard.data?.revision,
    atlas.data?.revision,
  ]);
  const active = proof?.signature === signature && proof;
  const run = async (fn) => {
    wait(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  };
  async function prepare() {
    set(null);
    show(null);
    const today = h.date || day();
    let context,
      offer,
      refs = [];
    if (mode === "design") context = JSON.stringify(source);
    else if(mode==="revise"){
     if(!widget||!widget.title)throw Error("이름이 있는 위젯을 선택하세요.")
     offer=widget
     context=JSON.stringify({type:widget.widget_type,...widget.layout,enabled:widget.enabled,refresh:widget.config.refresh_interval,labels:widget.config.blocks?.map(b=>b.label)})
    }
    else if (["operator","flowplan","boardplan","structure","responsebook"].includes(mode)) {
      offer = h.services
        .flatMap((s) =>
          Object.entries(s.metrics || {})
            .filter(([field]) => extraFields[s.provider]?.some((r) => r[0] === field))
            .map(([field]) => ({
              server: s.id,
              kind: s.provider,
              field,
              label: (s.name + " " + field).slice(0, 40),
            })),
        )
        .slice(0, 64);
      context =
        JSON.stringify(
          offer.map((b, index) => ({
            index,
            label: b.label,
            value: h.services.find((s) => s.id === b.server)?.metrics[b.field],
          })),
        ) + "\\n";
      if(mode==="structure")context+=JSON.stringify(h.linkup.data?.profiles.slice(0,45).map(p=>({service:p.name,servers:h.services.filter(s=>p.servers.includes(s.id)).map(s=>s.name),widgets:p.widgets.length,cluster:p.cluster}))).slice(0,5000)
      const rows = await write("wave/material", { mode, term, day: today });
      for (const v of rows.items) {
        const line = JSON.stringify([v.kind, v.title, v.snippet]) + "\\n";
        if (context.length + line.length > 13900) break;
        context += line;
        refs.push(v);
      }
    } else if (mode === "curate") {
      const categories = h.page.tabs
        .flatMap((t) => t.categories.map((c) => ({ id: c.id, name: t.name + " / " + c.name })))
        .slice(0, 80);
      const links = allLinks(h.page)
        .filter(
          (x) =>
            !x.managed &&
            (!tab || h.page.tabs.find((t) => t.id === tab)?.categories.some((c) => c.id === x.category)) &&
            [x.name, x.location, x.tags?.join(" ")].join(" ").toLowerCase().includes(term.toLowerCase()),
        )
        .slice(0, 40);
      if (!links.length) throw Error("분류할 북마크를 선택하세요.");
      offer = { categories, links };
      context = JSON.stringify({
        categories: categories.map((c, i) => [i + 1, c.name]),
        bookmarks: links.map((x, i) => [
          i + 1,
          x.name,
          URL.canParse(x.url) ? new URL(x.url).hostname : "",
          x.location,
          x.tags?.slice(0, 5),
        ]),
      });
    } else {
      context = "기준일 " + today + "\n";
      if (["capacity", "diagnose"].includes(mode)) {
        if (!atlas.data) throw Error("인벤토리를 불러온 뒤 다시 시도하세요.");
        context +=
          "장비 순서 · 번호, 이름, CPU, RAM GiB, VLAN. 서비스 순서 · 번호, 이름, 종류, 장비 번호, 의존 번호, CPU, RAM GiB, VLAN. 0은 없음.\n" +
          JSON.stringify(outline(atlas.data)) +
          "\n" +
          log +
          "\n";
      }
      const rows = await write("wave/material", { mode, term, day: today });
      for (const v of rows.items) {
        const line = JSON.stringify([refs.length + 1, v.kind, v.title, v.snippet]) + "\n";
        if (context.length + line.length > 13900) break;
        refs.push(v);
        context += line;
      }
    }
    if (context.length > 14000) throw Error("검색어나 필터로 범위를 좁혀 주세요.");
    const body = { mode, scopes, context, question, thread: uid(), model: using, server: selected.id };
    const view = await write("ai/preview", body);
    show({ signature, body, view, refs, offer, atlas: atlas.data, today });
  }
  async function submit() {
    const r = await write("ai/ask", { ...active.body, digest: active.view.digest });
    const parsed = parse(r.text);
    let design = null;
    if (mode === "design") {
      if (
        !parsed?.parts?.length ||
        !Array.isArray(parsed.parts) ||
        parsed.parts.some((p) => !p || p.kind === "image" || p.image || (p.index ?? 0) >= blocks.length)
      )
        throw Error("유효한 원본과 레이어가 있는 배치를 다시 요청하세요.");
      design = await write("wave/validate-design", {
        ...parsed,
        parts: parsed.parts.map((p) => ({ ...p, id: p.id || id() })),
      });
    }
    set({ text: r.text, parsed, design, ...active });
  }
  return (
    <div className="wa-stack">
      {mode === "design" && !card && (
        <small>
          여기서는 갤러리용 배치를 만듭니다. 실제 원본을 선택하려면 커스텀 위젯의 자유형 디자이너에서 AI 위젯
          제작을 여세요.
        </small>
      )}
      {!allowed && (
        <small role="alert">
          AI 설정에서 {scopes.map((x) => names[x]).join(", ")} 자료 권한을 확인하세요.
        </small>
      )}
      {!selected && <small>서비스 연동에서 AI 서버를 추가하세요.</small>}
      {selected && (
        <>
          <Choice
            name="사용할 AI 서버"
            empty=""
            list={choices(servers)}
            value={selected.id}
            onChange={(v) => {
              pick(v);
              type("");
            }}
          />
          <label>
            모델
            <input aria-label="사용할 모델" value={using} onChange={(e) => type(e.target.value)} />
          </label>
        </>
      )}
      {mode === "curate" && (
        <Choice name="분류할 탭" list={choices(h.page.tabs)} value={tab} onChange={choose} empty="전체 탭" />
      )}
      {mode==="revise"&&<label>수정할 위젯<select aria-label="수정할 위젯" value={widgetId} onChange={e=>changeWidget(e.target.value)}><option value="">선택하세요</option>{(h.board.dashboard.data?.widgets||[]).filter(w=>w.title).map(w=><option key={w.id} value={w.id}>{w.title}</option>)}</select></label>}
      {mode !== "design" && mode!=="revise" && (
        <label>
          자료 필터
          <input
            aria-label="자료 필터"
            value={term}
            maxLength={80}
            placeholder={mode === "curate" ? "이름, 태그, 분류 · 최대 40개" : "자료에서 찾을 단어"}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      )}
      {mode === "diagnose" && (
        <label>
          추가 로그
          <textarea
            aria-label="추가 로그"
            value={log}
            maxLength={4000}
            onChange={(e) => attach(e.target.value)}
          />
        </label>
      )}
      <label>
        요청 내용
        <textarea
          aria-label="요청 내용"
          rows={3}
          value={question}
          maxLength={2000}
          onChange={(e) => ask(e.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={!allowed || busy || !using || !selected || !question.trim()}
        onClick={() => run(prepare)}
      >
        전송 전 자료 검토
      </button>
      {error && <small role="alert">{error}</small>}
      {active && (
        <>
          <small>
            {selected.name} · {using} ·{" "}
            {active.view.cost == null ? "단가 미등록" : "예상 $" + active.view.cost.toFixed(5)}
          </small>
          <pre>{active.view.instruction + "\n" + active.view.question + "\n" + active.view.context}</pre>
          {active.view.error ? (
            <small role="alert">{active.view.error}</small>
          ) : (
            <button type="button" disabled={busy} onClick={() => run(submit)}>
              확인한 자료로 요청
            </button>
          )}
        </>
      )}
      {answer && active && (
        <Result key={answer.view.digest} {...{ answer, apply, h, mode, blocks, card, gallery, run, busy }} />
      )}
    </div>
  );
}
function Result({ answer, apply, h, mode, blocks, card, gallery, run, busy }) {
  const [saved, mark] = useState([]);
  const { parsed: p, design, atlas, offer, refs, text } = answer;
  function store(key) {
    mark((old) => [...old, key]);
  }
  async function wiki(title, body, key) {
    const doc = await api("workspace/wiki");
    await api("workspace/wiki", {
      method: "PUT",
      body: JSON.stringify({
        revision: doc.revision,
        records: [...doc.records, { id: uid(), title: title.slice(0, 180), body, section: "AI 정리" }],
      }),
    });
    store(key);
  }
  if (mode === "design")
    return (
      <div className="wa-list">
        <FreeCard design={design} card={card || { blocks }} values={{ 0: { value: 60 } }} />
        {apply ? (
          <button type="button" onClick={() => apply(design)}>
            이 배치로 편집
          </button>
        ) : (
          <button
            type="button"
            disabled={!gallery.data || saved.length > 0}
            onClick={async () => {
              const preset = { id: id(), design, title: answer.body.question.slice(0, 40) };
              if (await gallery.save({ items: [preset, ...gallery.data.items] })) store(1);
            }}
          >
            {saved.length ? "갤러리에 저장됨" : "갤러리에 배치 저장"}
          </button>
        )}
      </div>
    );
  const tasks = arr(p?.tasks).filter(
    (t) =>
      str(t?.title).trim() &&
      /^\d{4}-\d\d-\d\d$/.test(t.day) &&
      Date.parse(t.day) >= Date.parse(answer.today) &&
      Date.parse(t.day) < Date.parse(answer.today) + 7 * 86400000,
  );
  const groups = arr(p?.groups).filter((x) => str(x?.title) && Array.isArray(x.refs));
  return (
    <div className="wa-list">
      <strong>제안</strong>
      <AIDraft h={h} mode={mode} p={p} offer={offer} />
      {str(p?.summary) && <p>{p.summary}</p>}
      {mode === "curate" && p && <Moves parsed={p} offer={offer} />}
      {mode === "capacity" &&
        arr(p?.moves).map((m, i) => {
          const v = at(atlas.instances, m?.instance),
            host = at(atlas.machines, m?.host);
          if (!v || !host || v.host === host.id) return null;
          const report = moveReport(atlas, host, [v.id]);
          return (
            <article key={i}>
              <div>
                <b>
                  {v.name} → {host.name}
                </b>
                <small>{str(m.reason)}</small>
                <small>
                  단일 이전 시 CPU {report.cpu} / {host.cpu} · 메모리 {report.ram} / {host.ram} GiB
                </small>
                {report.issues.map((s, j) => (
                  <small role="alert" key={j}>
                    {s}
                  </small>
                ))}
              </div>
            </article>
          );
        })}
      {mode === "weekplan" &&
        tasks.map((t, i) => (
          <article key={i}>
            <div>
              <b>
                {t.day} · {t.title}
              </b>
              <small>{str(t.reason)}</small>
            </div>
            <button
              type="button"
              disabled={saved.includes(i)}
              onClick={() => {
                h.today.add(t.title.slice(0, 160), t.day);
                store(i);
              }}
            >
              {saved.includes(i) ? "할 일 열림" : "할 일에 추가"}
            </button>
          </article>
        ))}
      {mode === "crosslink" &&
        groups.map((group, i) => {
          const links = [...new Set(group.refs)].map((k) => at(refs, k)).filter(Boolean);
          const body = [
            str(group.note),
            ...links.map((v) =>
              v.kind === "wiki" ? "[[" + v.title + "]]" : v.kind + " · " + v.title + " · " + v.snippet,
            ),
          ].join("\n");
          if (!links.length) return null;
          return (
            <article key={i}>
              <div>
                <b>{group.title}</b>
                <pre>{body}</pre>
                <button
                  type="button"
                  disabled={busy || saved.includes(i)}
                  onClick={() => run(() => wiki(group.title, body, i))}
                >
                  {saved.includes(i) ? "저장됨" : "위키에 연결 문서 저장"}
                </button>
              </div>
            </article>
          );
        })}
      {mode === "diagnose" ? (
        <>
          <pre>{text}</pre>
          <button
            type="button"
            disabled={saved.length > 0 || busy}
            onClick={() => run(() => wiki("장애 분석 " + answer.today + " " + uid().slice(0, 4), text, 0))}
          >
            위키에 분석 저장
          </button>
        </>
      ) : (
        <details>
          <summary>응답 원문</summary>
          <pre>{text}</pre>
        </details>
      )}
      <button type="button" onClick={() => download("analysis.txt", text)}>
        결과 내려받기
      </button>
    </div>
  );
}
