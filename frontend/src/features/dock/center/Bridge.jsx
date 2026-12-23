
import {accountFetch} from "../../../shared/lib/accountRequests.js";
import {tr,language} from "../../../shared/lib/locale";
import {StudyHits} from "../../workspace/research/Study"
import { useEffect, useState } from "react";
import { RecordResult } from "../navigation/Search"
import { preferred } from "../../workspace/research/query"
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api } from "../../../shared/lib/api";
import { stored, remember } from "../../../shared/core/storage";
import { appUrl } from "../../../shared/lib/navigation";
import { apps } from "../../apps/catalog";
import { uid } from "../../apps/kit";
import { useCenter, write } from "./useHub";

const currentRequests=new Map()
export async function remote(id,action,params={}){
 const request=()=>write("remote/"+encodeURIComponent(id),{action,...params})
 if(!["inventory_detail","dashboard","configuration","containers","models"].includes(action)||params.action||params.flag)return request()
 const key=JSON.stringify([id,action,params])
 if(currentRequests.has(key))return structuredClone(await currentRequests.get(key))
 const result=request()
 currentRequests.set(key,result)
 try{return await result}finally{currentRequests.delete(key)}
}
export async function blob(id, action, params = {},signal=undefined) {
  const res = await accountFetch(appUrl("api/hub/remote/" + encodeURIComponent(id)), {
    method: "POST",signal,
    headers: { "X-CatppuccinDock": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...params }),
  });
  if (!res.ok) throw Error((await res.json().catch(() => null))?.detail || "자료를 불러올 수 없습니다.");
  return res.blob();
}

export function QueryState({ query }) {
  if (query.isError) return <p role="alert">{query.error.message}</p>;
  if (query.isFetching) return <small>{tr("불러오는 중…")}</small>;
  return null;
}
export function Section({ name, children, open = false }) {
  const [active, set] = useState(open);
  return (
    <details open={active} onToggle={(e) => set(e.currentTarget.open)}>
      <summary data-section-key={name}>{tr(name)}</summary>
      {active && children}
    </details>
  );
}
export function Servers({ kinds, children, label = "연결 선택" }) {
  const h = useCenter(),
    [id, pick] = useState(h.server||"");
  const list = h.services.filter((r) => kinds.includes(r.provider)),
    server = list.find((x) => x.id === id) || list[0];
  if (!server && language()==="en")return <small>Add a {kinds.join(" / ")} connection in Settings → Integrations.</small>;
  if (!server) return <small>설정 → 서비스 연동에서 {kinds.join(" / ")} 연결을 등록해 주세요.</small>;
  return (
    <>
      <label>
        {tr(label)}
        <select value={server.id} onChange={(e) => {pick(e.target.value);h.chooseServer(e.target.value)}}>
          {list.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.provider}
            </option>
          ))}
        </select>
      </label>
      <div className="bridge-body" key={server.id}>
        {children(server)}
      </div>
    </>
  );
}
export function useRemote(id, action, params = {}, interval = false) {
  const h = useCenter();
  return useQuery({
    queryKey: ["remote", h.owner, id, action, params],
    queryFn: () => remote(id, action, params),
    staleTime: 4000,
    refetchInterval: interval,
    gcTime: 30000,
    enabled: !!id,
  });
}
export function useRecords(q = "", app = "", enabled = true) {
  const h = useCenter();
  const [text, change] = useState(q);
  useEffect(() => {
    const t = setTimeout(() => change(q), 220);
    return () => clearTimeout(t);
  }, [q]);
  const result = useQuery({
    queryKey: ["dock-records", h?.owner, text, app],
    queryFn: () => write("library", { q: text, app }),
    enabled: !!h?.ready && enabled && q === text,
    gcTime: 15000,
  });
  return { ...result, items: q === text ? (result.data?.items ?? []) : [] };
}
export const appName = (key) =>
  key === "archive" ? "페이지 보관함" : apps.find((a) => a.id === key)?.name || key;
export function useGo() {
  const h = useCenter(),
    navigate = useNavigate();
  return (r) => {
    h.setPanel("");
    if (r.app === "archive") {
      h.openPage(r.id);
      return;
    }
    if (r.app === "service") {
      h.setPanel("상태", r.id);
      return;
    }
    if (!apps.some((a) => a.id === r.app)) return;
    if (r.app === "calendar" && h.today.active && h.today.section !== "all") h.today.open();
    const params = new URLSearchParams({ app: r.app });
    if (r.app === "calendar" && r.day) params.set("day", r.day);
    if (r.id || r.item) params.set("record", r.id || r.item);
    if (r.offset) params.set("offset", String(r.offset));
    navigate("?" + params.toString());
  };
}

export function Assistant({ question, context, answer, setAnswer }) {
  const h = useCenter(),
    [error, fail] = useState(""),
    [pending, wait] = useState(false);
  const choices = h.services.filter((v) => ["ollama", "openwebui","openai","gemini","claude"].includes(v.provider));
  const [choice, choose] = useState(""),
    [model, select] = useState("");
  const server = choices.find((v) => v.id === choice) || choices[0];
  const models = useRemote(server?.id, "models");
  const options = models.data?.items ?? [];
  const [attach, include] = useState(false);
  useEffect(() => {
    include(false);
    fail("");
  }, [question, server?.id]);
  if (!server) return <small>서비스 연동에 AI 서버를 먼저 등록하세요.</small>;
  return (
    <div className="assistant-box">
      <div className="hc-pair">
        <label>
          AI 연결
          <select
            disabled={pending}
            value={server.id}
            onChange={(e) => {
              choose(e.target.value);
              setAnswer("");
              select("");
            }}
          >
            {choices.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          모델
          <select
            disabled={pending}
            value={model || options[0] || ""}
            onChange={(e) => select(e.target.value)}
          >
            {options.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <QueryState query={models} />
      <label>
        <input type="checkbox" checked={attach} onChange={(e) => include(e.target.checked)} />
        참고 자료도 선택한 서버에 전송
      </label>
      {attach && <pre>{context.slice(0, 10000) || "자료 없음"}</pre>}
      <button
        className="hc-main"
        disabled={!question.trim() || pending || !options.length}
        onClick={async () => {
          wait(true);
          fail("");
          setAnswer("");
          try {
            const data = await remote(server.id, "ask", {
              question,
              item: model || options[0],
              context: attach ? context.slice(0, 10000) : "",
            });
            setAnswer(data.text);
          } catch (e) {
            fail(e.message);
          } finally {
            wait(false);
          }
        }}
      >
        {pending ? "답변 생성 중…" : "질문 보내기"}
      </button>
      {error && <small role="alert">{error}</small>}
      {answer && <p className="bridge-copy">{answer}</p>}
    </div>
  );
}

export function Universal({ query, close }) {
  const h = useCenter(),
    go = useGo();
  const ask = /^!ai(?:\s|$)/i.test(query);
  const q = query
    .replace(/^!ai(?:\s+|$)/i, "")
    .trim()
    .slice(0, 220);
  const [ai, show] = useState(false),
    [answer, set] = useState(null),
    [limit, more] = useState(6);
  const records = useRecords(q, "", !!q && !q.startsWith("!"));
  const ops = useQuery({
    queryKey: ["dock-operations", h?.owner],
    queryFn: () => api("hub/ops"),
    enabled: !!h?.ready && (ai || ask),
  });
  useEffect(() => {
    set(null);
    more(6);
  }, [q]);
  if (!h?.ready || !q || q.startsWith("!")) return null;
  const services = h.services.map((s) => ({
    app: "service",
    title: s.name,
    id: s.id,
    path: s.name+" / "+s.id.slice(-6),
    called: preferred(h.desk.prefs?.utility?.calls,q)==="service:"+s.id,
    snippet: s.provider + " · " + (s.error ? "연결 오류" : s.at ? "연결됨" : "확인 전"),
  }));
  const results = [
    ...services.filter((s) => s.called||(s.title + " " + s.snippet).toLowerCase().includes(q.toLowerCase())),
    ...records.items,
  ];
  const first=preferred(h.desk.prefs?.utility?.first_results,q)
  const priority=r=>r.app+":"+r.id===first?2:r.called?1:0
  results.sort((a,b)=>priority(b)-priority(a))
  const context = JSON.stringify(
    {
      검색결과: results.slice(0, 10),
      서버: services.map((s) => [s.title, s.snippet, ops.data?.services[s.id]?.metrics]),
    },
    null,
    2,
  );
  return (
    <div className="bridge-search">
      {!ask&&<StudyHits term={q} close={close}/>}
      <div className="portal-search-section">
        <span>내 기록과 서버 {results.length}{tr("건")}</span>
        {ask ? (
          <small>AI 질문 · 웹 자동완성 끔</small>
        ) : (
          <button type="button" aria-pressed={ai} onClick={() => show(!ai)}>
            AI에게 질문
          </button>
        )}
      </div>
      {(ai || ask) && (
        <Assistant
          question={q}
          context={context}
          answer={answer?.q === q ? answer.text : ""}
          setAnswer={(text) => set({ q, text })}
        />
      )}
      <QueryState query={records} />
      {results.slice(0, limit).map((r, i) => (
        <RecordResult key={r.app+":"+r.id+":"+i} row={r} label={r.app==="service"?"서버":appName(r.app)} go={item=>{close();go(item)}} close={close} query={q}/>
      ))}
      {results.length > limit && (
        <button type="button" className="search-more" onClick={() => more(limit + 12)}>
          기록 더 보기
        </button>
      )}
    </div>
  );
}

export function useReadingPosition(app, rows, compact) {
  const h = useCenter();
  const params = new URLSearchParams(location.search);
  const target = params.get("app") === app ? params.get("record") : "";
  const [selected, set] = useState(target);
  useEffect(() => set(target), [target, app]);
  const row =
    rows.find((v) => v.id === selected) ||
    (!selected && ["wiki", "feeds"].includes(app) ? rows[0] : undefined);
  const ready = !!h?.ready && !compact && h?.board?.target === app;
  const title = row?.title || appName(app);
  const id = row?.id || "";
  const offset = id === target ? Math.min(Math.max(Number(params.get("offset")) || 0, 0), 10000000) : 0;
  useEffect(() => {
    if (!ready || (selected && !id)) return;
    let device = stored("dock:reader");
    if (!device) {
      device = uid();
      remember("dock:reader", device);
      if (stored("dock:reader") !== device) return;
    }
    let timeout,
      prev = -1;
    const scroller = () => {
      const content = document.querySelector(
        '.startpage-main .ws[data-compact="false"][data-tool="' + app + '"]',
      );
      return content?.closest('.dock-pair[data-open="true"]>div') || content?.closest(".startpage-main");
    };
    let current = offset;
    const send = () => {
      if (prev === current) return;
      prev = current;
      write("continue", {
        app,
        item: id,
        title: title.slice(0, 200),
        device,
        offset: Math.max(0, Math.round(current)),
      }).catch(() => {});
    };
    const save = (e) => {
      if (e.target !== scroller()) return;
      current = e.target.scrollTop;
      clearTimeout(timeout);
      timeout = setTimeout(send, 900);
    };
    const t = setTimeout(() => {
      if (offset && current === offset) {
        const el = scroller();
        if (el) el.scrollTop = offset;
      }
      send();
    }, 500);
    document.addEventListener("scroll", save, true);
    return () => {
      clearTimeout(t);
      clearTimeout(timeout);
      document.removeEventListener("scroll", save, true);
    };
  }, [app, ready, id, title, target, offset, selected]);
  return { row, selectRecord: set };
}
