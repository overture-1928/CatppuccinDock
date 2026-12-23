import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {tr} from "../../../shared/lib/locale.js";
import {Governance,Exams,Evidence,Preflight,MeetingReview,Arrange,filteredMaterial} from "../Intelligence"
import {Moves} from "../../bookmarks/tools/Insights"
import { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter, write } from "../../dock/center/useHub";
import { useRemote, useGo, Section, QueryState, appName } from "../../dock/center/Bridge";
import { endpoints } from "../../dock/center/Surface";
import { fields, blank, metric } from "../../../modules/custom/model";
import { uid } from "../../apps/kit";
import { Remove } from "../../dock/appearance/Customize";
import {Draft,ReviewTools,Compare} from "../../studio/Intelligence"
import "../../dock/center/studio.css";
const types = ["ollama", "openwebui", "openai", "gemini", "claude"];
const labels = {
  documents: "내 문서",
  pages: "페이지 보관함",
  bookmarks: "북마크",
  apps: "앱 기록과 위키",
  tasks: "할 일",
  servers: "서버 지표",
  events: "운영 기록",
  notes: "메모",
};
const modes = {
  summary:"요약",compare:"긴 문서 비교",
  chat: "대화",organize:"북마크 정리",app:"앱 설계",flow:"흐름 설계",routines:"반복 업무",weekly:"주간 보고",monthly:"월간 보고",
  widget: "위젯 설계",
  calendar: "일정 추천",
  report: "장애 보고서",
  meeting: "회의록",
  inbox: "수신함 분류",
  rule: "예약 요약",
};
export async function fileData(file) {
  if (file.size > 3850000) throw Error("3.8 MB 이하 파일을 선택하세요.");
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result.split(",")[1]);
    r.onerror = fail;
    r.readAsDataURL(file);
  });
}
export async function appendRecord(app, record) {
  const doc = await api("workspace/" + app);
  await api("workspace/" + app, {
    method: "PUT",
    body: JSON.stringify({ revision: doc.revision, records: [...doc.records, { ...record, id: uid() }] }),
  });
}
function Recorder({ onText, local }) {
  const [active, set] = useState(false),
    [err, fail] = useState(""),
    [url, save] = useState("");
  const live = useRef(null),
    urlRef = useRef("");
  useEffect(
    () => () => {
      live.current?.(true);
      URL.revokeObjectURL(urlRef.current);
    },
    [],
  );
  async function record() {
    fail("");
    try {
      const Recognition = !local && (window.SpeechRecognition || window.webkitSpeechRecognition);
      if (
        !await askUser(
          local
            ? "참석자의 녹음 동의를 확인하세요. 로컬 전용 모드에서는 자동 전사를 사용하지 않습니다. 계속할까요?"
            : "참석자의 녹음 동의를 확인하세요. 음성 인식은 브라우저 제공자의 서버를 사용할 수 있습니다. 계속할까요?",
        )
      )
        return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const stop = () => stream.getTracks().forEach((t) => t.stop());
      live.current = stop;
      const rec = new MediaRecorder(stream),
        chunks = [],
        speech = Recognition && new Recognition();
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
        save(urlRef.current);
      };
      live.current = (closing = false) => {
        if (closing) rec.onstop = null;
        if (rec.state === "recording") rec.stop();
        stop();
        speech?.stop();
        set(false);
      };
      rec.start();
      set(true);
      if (speech) {
        speech.lang = "ko-KR";
        speech.continuous = true;
        speech.onresult = (e) => {
          for (let i = e.resultIndex; i < e.results.length; i++)
            if (e.results[i].isFinal) onText((s) => s + "\n" + e.results[i][0].transcript);
        };
        speech.onerror = () => fail("음성 인식이 중단됐습니다. 녹음 후 전사문을 붙여 넣으세요.");
        speech.start();
      } else fail("이 브라우저에서는 녹음 후 전사문을 직접 입력하세요.");
    } catch (e) {
      live.current?.();
      fail(e.message);
    }
  }
  return (
    <div className="hc-row">
      <button onClick={() => (active ? live.current() : record())}>
        {active ? "녹음 종료" : local ? "회의 녹음" : "회의 녹음 및 전사"}
      </button>
      {url && (
        <a href={url} download="meeting.webm">
          녹음 저장
        </a>
      )}
      <small>{err}</small>
    </div>
  );
}
function pin(h, title, blocks) {
  h.setPanel("");
  h.board.showWidgets(false);
  h.board.setIntent({
    action: "create",
    picker: {
      bookmark: true,
      seed: {
        id: null,
        widget_type: "custom.canvas",
        title: title.slice(0, 70),
        config: { columns: blocks.length === 1 ? 1 : 2, window: "1h", refresh_interval: 60, blocks },
        enabled: true,
        schema_version: 1,
        source_id: null,
        integration_id: null,
        layout: { x: 0, y: 0, w: 6, h: 4 },
      },
    },
  });
}
function parse(text) {
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) || {};
  } catch {
    return {};
  }
}
const str = (x) => (typeof x === "string" ? x : "");
function Proposal({ result: r }) {
  const h = useCenter(),
    go = useGo(),
    p = parse(r.text),
    servers = endpoints(h),
    catalog = h.board.catalog.data;
  const tasks = Array.isArray(p.tasks) ? p.tasks.filter((t) => str(t)).slice(0, 6) : [];
  const blocks = (Array.isArray(p.metrics) ? p.metrics : []).slice(0, 6).flatMap((v, i) => {
    const s = servers.find((x) => x.name === v?.server&&(!h.ai.selection?.length||h.ai.selection.includes(x.id))),
      field = fields[s?.provider]?.find((x) => x[0] === v?.field);
    if (!field || !s) return [];
    return [
      {
        ...blank(s.provider, i, catalog),
        ...metric(field),
        label: (str(v.label) || field[1]).slice(0, 40),
        server: s.id,
        ...(s.provider === "prometheus" ? { content: str(v.query).slice(0, 1024) || "sum(up)" } : {}),
        ...(Number.isFinite(v.threshold) ? { conditional: true, threshold: v.threshold } : {}),
        ...(/클릭|상세/.test(r.question)?{action:"service",target:s.id}:{}),
      },
    ];
  });
  const [day, setDay] = useState(str(p.day) || h.date),
    [time, when] = useState(str(p.time) || "09:00"),
    [title, name] = useState(str(p.title) || r.question.slice(0, 80)),
    [prompt, edit] = useState(str(p.prompt) || r.question),
    [channel, set] = useState(["discord", "telegram", "ntfy"].includes(p.channel) ? p.channel : "dock"),
    [errors, only] = useState(p.errorsOnly !== false);
  const [source, show] = useState("");
  const summary = () =>
    pin(h, "AI 요약", [
      {
        ...blank("text", 0, catalog),
        wide: true,
        label: r.question.slice(0, 40),
        content: r.text.slice(0, 2000),
        action: "ai",
        target: r.question.slice(0, 160),
      },
    ]);
  const client = useQueryClient();
  const save = (app, data) =>
    h.perform(async () => {
      await appendRecord(app, data);
      for (const k of ["workspace", "orbit"]) client.invalidateQueries({ queryKey: [k, h.owner, app] });
    });
  return (
    <div className="hc-card nova-answer">
      <div className="hc-row">
        <b>
          {modes[r.mode]} · {r.model}
        </b>
        <button onClick={() => h.setTask(null)}>{tr("닫기")}</button>
      </div>
      {r.mode==="organize"&&r.organize ? (
        <details><summary>모델 응답 원문</summary><div className="bridge-copy">{r.text}</div></details>
      ) : <div className="bridge-copy">{r.text}</div>}
      <Evidence result={r}/>
      <Draft mode={r.mode} parsed={p}/>
      {r.mode==="organize"&&<Moves parsed={p} offer={r.organize}/>}
      <small>
        입력 {r.usage.input} · 출력 {r.usage.output} 토큰 ·{" "}
        {r.usage.cost == null ? "비용 미산정" : "$" + r.usage.cost.toFixed(6)}
      </small>
      <div className="hc-row">
        {r.items.map((x, i) => (
          <button
            key={i}
            onClick={async () => {
              if (x.app === "document") {
                await h.perform(async () => {
                  const d = await api("hub/ai/documents/" + x.id);
                  show(d.text.slice(x.offset, x.offset + 4000));
                }, "");
              } else if (x.app === "bookmark") h.inspect(x.id);
              else if (x.app === "event") h.setPanel("활동");
              else if (x.app === "task") {
                h.setPanel("");
                h.switchSurface("today");
              } else if (x.app === "note") {
                h.setPanel("");
                h.board.showWidgets(true);
                h.board.setIntent({ action: "open", id: x.id });
              } else go(x);
            }}
          >
            [{i + 1}] {x.title}
          </button>
        ))}
      </div>
      {source && <div className="bridge-copy">{source}</div>}
      {r.mode === "widget" &&
        (blocks.length ? (
          <>
            <div className="nova-grid">
              {blocks.map((b, i) => (
                <div key={i}>
                  <b>{b.label}</b>
                  <small>
                    {b.kind} · {b.content || b.field} {b.conditional && "≥ " + b.threshold}
                  </small>
                </div>
              ))}
            </div>
            <button className="hc-main" onClick={() => pin(h, title, blocks)}>
              편집기에서 검토 후 추가
            </button>
          </>
        ) : (
          <small>서버 지표를 선택하고 지원되는 필드로 다시 요청하세요.</small>
        ))}
      {r.mode === "rule" && (
        <>
          <label>
            매일 실행할 요약 요청
            <textarea value={prompt} onChange={(e) => edit(e.target.value)} />
          </label>
          <div className="hc-pair">
            <DateField aria-label="실행 시각" type="time" value={time} onChange={(e) => when(e.target.value)} />
            <select aria-label="요약 채널" value={channel} onChange={(e) => set(e.target.value)}>
              {["dock", "discord", "telegram", "ntfy"].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
          <label>
            <input type="checkbox" checked={errors} onChange={(e) => only(e.target.checked)} />
            연결 오류 또는 미확인 경보가 있을 때만 외부 전송
          </label>
          <small>
            매일 {h.page.clock.timezone || "Asia/Seoul"} 기준으로 서버 지표와 기록을 {r.model}에 전송합니다.
          </small>
          <button
            disabled={!h.studio.data || !prompt.trim()}
            onClick={async () => {
              if (
                await h.saveStudio({
                  rules: [
                    ...h.studio.data.rules,
                    {
                      id: uid(),
                      time,
                      zone: h.page.clock.timezone || "Asia/Seoul",
                      prompt,
                      channel,
                      errorsOnly: errors,
                      server: r.server,
                      model: r.model,
                    },
                  ],
                })
              )
                h.setTask(null);
            }}
          >
            검토한 예약 활성화
          </button>
        </>
      )}
      {r.mode === "calendar" && (
        <>
          <input aria-label="추천 제목" value={title} onChange={(e) => name(e.target.value)} />
          <div className="hc-pair">
            <DateField type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            <DateField type="time" value={time} onChange={(e) => when(e.target.value)} />
          </div>
          <button
            onClick={() =>
              save("calendar", {
                title,
                day,
                time,
                repeat: "한 번",
                minutes: Math.min(1440, Math.max(1, parseInt(p.minutes) || 60)),
              })
            }
          >
            캘린더에 저장
          </button>
        </>
      )}
      {r.mode === "meeting" && (
        <>
          <button
            onClick={() =>
              save("meetings", {
                title,
                day: h.date,
                people: "",
                body: r.context,
                decisions: str(p.summary),
                actions: tasks.join("\n"),
              })
            }
          >
            회의록 저장
          </button>
          {tasks.map((t, i) => (
            <button key={i} onClick={() => h.today.add(t.slice(0, 160), h.date)}>
              할 일 추가 · {t}
            </button>
          ))}
        </>
      )}
      {r.mode === "inbox" && (
        <div className="hc-row">
          <button
            onClick={() =>
              save("wiki", {
                title,
                body: r.context || r.question,
                section: (Array.isArray(p.tags) ? p.tags.map(str).join(", ") : "수신함").slice(0, 200),
              })
            }
          >
            위키에 분류
          </button>
          <button onClick={() => h.today.add(title.slice(0, 160), h.date)}>{tr("할 일 추가")}</button>
          {r.url && (
            <button
              onClick={() => {
                h.setPanel("");
                h.quickAdd({ kind: "bookmark", title, url: r.url });
              }}
            >
              북마크로 정리
            </button>
          )}
        </div>
      )}
      <div className="hc-row">
        <button onClick={summary}>요약 위젯 만들기</button>
        <button onClick={() => save("wiki", { title, body: r.text, section: "AI" })}>위키 저장</button>
      </div>
    </div>
  );
}
export function AssistantDesk() {
  const h = useCenter(),
    q = useQuery({ queryKey: ["assistant", h.owner], queryFn: () => api("hub/ai") });
  return q.data ? <Session q={q} /> : <QueryState query={q} />;
}
function Session({ q }) {
  const h = useCenter(),
    { settings, usage, history, files, month } = q.data;
  const defaults={source:null,cuts:[],from:"",to:"",facts:[],expand:false,omit:false}
  const [options,custom]=useState(defaults),[checked,check]=useState(null),[plan,setPlan]=useState(h.ai.organize)
  const [manual, override] = useState(null),
    [prefs, set] = useState(settings),
    [question, ask] = useState(h.ai.question || ""),
    [mode, change] = useState(h.ai.mode || "chat"),
    [context, attach] = useState(h.ai.context || ""),
    [thread, join] = useState(h.aiTask?.thread || uid),
    [items, pick] = useState(h.ai.items || []),
    [engine, rank] = useState(""),
    [embed, semantic] = useState(false),
    [scopes, allow] = useState((h.ai.scopes || []).filter((k) => settings.scopes.includes(k)));
  const servers = h.services.filter(
    (s) => types.includes(s.provider) && (!prefs.local || ["ollama", "openwebui"].includes(s.provider)),
  );
  const server = servers.find((x) => x.id === prefs.server) || servers[0],
    models = useRemote(server?.id, "models");
  const model = manual ?? (prefs.model || models.data?.items[0] || ""),
    key = server?.provider + "/" + model,
    rate = prefs.prices[key] || ["", ""];
  const patch = (data) => set((old) => ({ ...old, ...data }));
  const toggle = (xs, x) => (xs.includes(x) ? xs.filter((v) => v !== x) : [...xs, x]);
  const configure = () =>
    h.perform(async () => {
      await write("ai", { ...prefs, model, server: server?.id || "" }, "PUT");
      allow([...new Set([...scopes,...(h.ai.scopes||[])])].filter((k) => prefs.scopes.includes(k)));
      pick([]);
      await q.refetch();
    });
  const search = () =>
    h.perform(async () => {
      const r = await write("ai/search", {
        scopes,
        question,
        focus: h.ai.focus || "",
        app: h.ai.app || "",
        embed,
      });
      rank(r.engine);
      pick(r.items);
    }, "");
  const catalog =
    mode === "widget" && settings.scopes.includes("servers") && scopes.includes("servers")
      ? endpoints(h)
          .filter(s=>!h.ai.selection?.length||h.ai.selection.includes(s.id))
          .map((s) => s.name + " " + s.provider + " " + (fields[s.provider] || []).map((f) => f[0]).join(","))
          .join("\n")
      : "";
  const material = [
    mode === "calendar" ? "기준일 " + h.date + " · " + (h.page.clock.timezone || "Asia/Seoul") : "",
    context,
    catalog,
    ...items.map((r, i) => "[" + (i + 1) + "] " + r.title + " " + r.snippet),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 14000);
  const task = h.aiTask;
  const required=plan?["bookmarks"]:h.ai.requireScopes?h.ai.scopes:[]
  const body = {
      mode,
      question,
      thread,
      context: filteredMaterial(material,options),
      server: server?.id||"",
      model,
      facts:options.facts,
      expand:options.expand,
      history: settings.remember&&!options.omit,
      scopes: [...new Set([...required,...(items.length ? scopes : []),...(catalog?["servers"]:[])])],
    };
  const proof=checked?.signature===JSON.stringify(body)?checked:checked?{stale:true}:null
  const allowed=!required.some(k=>!scopes.includes(k))&&!!server&&!!question.trim()&&!!model&&!task?.busy&&settings.local===prefs.local
  function route(k){
    change(k)
    const route=settings.routes?.[k]
    if(route){override(route.model);patch({server:route.server,model:route.model})}
  }
  async function submit() {
    if(!allowed||proof?.stale||proof?.data?.error)return
    if(proof?.data)body.digest=proof.data.digest
    h.setTask({ ...body, busy: true });
    try {
      const r = await write("ai/ask", body);
      const sent=proof?.data?.context??body.context
      const sources=items.map((v,i)=>{
        const title=options.from?v.title.replaceAll(options.from,()=>options.to):v.title
        const key="["+(i+1)+"] "+title+" "
        const start=sent.indexOf(key)
        const snippet=start<0?"":sent.slice(start+key.length).split(/\n\[\d+\] |\n승인한 사실 · /)[0].slice(0,4000)
        return {...v,title,snippet}
      })
      h.setTask({ ...body, ...r, items:sources, organize:plan, url: h.ai.url || context.match(/^https?:\/\/\S+/)?.[0], key: uid() });
      q.refetch();
    } catch (e) {
      h.setTask({ ...body, error: e.message });
    }
  }
  function upload(f, inbox = false) {
    if (!f) return;
    h.perform(async () => {
      if (f.size > 3850000) throw Error("3.8 MB 이하 문서를 선택하세요.");
      const file = /\.pdf$/i.test(f.name) ? { pdf: await fileData(f) } : { text: await f.text() };
      const doc = await write("ai/documents", { title: f.name, ...file });
      if (inbox) {
        attach((await api("hub/ai/documents/" + doc.id)).text.slice(0, 14000));
        ask(f.name + " 분류");
      }
      await q.refetch();
    });
  }
  return (
    <>
      <h3>{tr("AI 비서")}</h3>
      <small>자료를 직접 선택하고 전송 내용을 확인하세요. 실행과 저장은 검토 후에만 진행됩니다.</small>
      {!server && <p>서비스 연동에서 Ollama, Open WebUI, OpenAI, Gemini 또는 Claude를 추가하세요.</p>}
      <div className="hc-pair">
        <label>
          AI 연결
          <select
            value={server?.id || ""}
            onChange={(e) => {
              override(null);
              patch({ server: e.target.value, model: "" });
            }}
          >
            {servers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.provider}
              </option>
            ))}
          </select>
        </label>
        <label>
          모델
          <SuggestInput
            value={model}
            items={models.data?.items}
            placeholder="모델 ID"
            onValueChange={next => override(next)}
          />
        </label>
      </div>
      {models.isError && <small>{models.error.message} · 직접 모델 ID를 입력할 수 있습니다.</small>}
      <Section name="AI 설정 · 자료 권한과 사용량" open={!server}>
        <div className="nova-grid">
          {Object.entries(labels).map(([k, label]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={prefs.scopes.includes(k)}
                onChange={() => patch({ scopes: toggle(prefs.scopes, k) })}
              />
              {label}
            </label>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            checked={prefs.local}
            onChange={() => {
              override(null);
              patch({ local: !prefs.local, model: "", server: "" });
            }}
          />
          내부 주소 Ollama와 Open WebUI만 허용
        </label>
        <label>
          <input
            type="checkbox"
            checked={prefs.remember}
            onChange={() => patch({ remember: !prefs.remember })}
          />
          최근 40개 대화 저장 · 해제 후 저장하면 이전 대화 삭제
        </label>
        <div className="hc-pair">
          <label>
            로컬 임베딩
            <select value={prefs.embed_server} onChange={(e) => patch({ embed_server: e.target.value })}>
              <option value="">사용 안 함</option>
              {servers
                .filter((s) => s.provider === "ollama")
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            임베딩 모델
            <input value={prefs.embedding} onChange={(e) => patch({ embedding: e.target.value })} />
          </label>
        </div>
        {model && (
          <div className="hc-pair">
            {["입력", "출력"].map((v, i) => (
              <label key={i}>
                {v} 단가 · USD / 100만 토큰
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={rate[i]}
                  onChange={(e) =>
                    patch({
                      prices: {
                        ...prefs.prices,
                        [key]: rate.map((n, j) => (i === j ? +e.target.value : +n)),
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
        )}
        <Governance prefs={prefs} patch={patch} server={server} model={model} modes={modes} history={history||[]}/>
        <button className="hc-main" onClick={configure}>
          AI 설정 저장
        </button>
        <b>{month} · 내 사용량</b>
        {Object.entries(usage).map(([k, v]) => (
          <small key={k}>
            {k} · {v.calls}회 · 입력 {v.input} / 출력 {v.output} · 추정 USD {v.cost.toFixed(5)} · 미산정{" "}
            {v.unpriced}{tr("회")}
          </small>
        ))}
      </Section>
      <Section name={"내 문서 · " + files.length + "개"}>
        <label>
          텍스트 PDF, Markdown, TXT
          <input type="file" accept=".pdf,.txt,.md" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        {files.map((f) => (
          <div className="hc-row" key={f.id}>
            <span>{f.title}</span>
            <Remove
              confirm
              label={f.title}
              onClick={() =>
                h.perform(async () => {
                  await api("hub/ai/" + f.id, { method: "DELETE" });
                  await q.refetch();
                  pick([]);
                })
              }
            />
          </div>
        ))}
      </Section>
      <Exams settings={settings} files={files} refresh={async()=>{const {data}=await q.refetch();patch({exercises:data.settings.exercises})}}/>
      <div className="hc-row nova-tabs">
        {Object.entries(modes).filter(([k])=>k!=="organize"||plan).map(([k, v]) => (
          <button key={k} aria-pressed={mode === k} onClick={() => route(k)}>
            {v}
          </button>
        ))}
      </div>
      <ReviewTools settings={settings} mode={mode} ask={ask} attach={attach}/>
      {mode === "meeting" && <Recorder onText={attach} local={settings.local} />}
      {mode === "inbox" && (
        <label>
          내 문서에 추가하고 분류
          <input type="file" accept=".txt,.md,.csv,.pdf" onChange={(e) => upload(e.target.files[0], true)} />
        </label>
      )}
      <textarea
        rows="2"
        maxLength="2000"
        aria-label="질문"
        placeholder={
          mode === "rule"
            ? "매일 오전 9시에 서버를 요약하고 오류가 있으면 Discord로 알려줘"
            : "질문이나 요청을 입력하세요"
        }
        value={question}
        onChange={(e) => ask(e.target.value)}
      />
      <div className="hc-row">
        {settings.scopes.map((k) => (
          <button
            key={k}
            aria-pressed={scopes.includes(k)}
            onClick={() => {
              pick([]);
              allow(toggle(scopes, k));
            }}
          >
            {labels[k]}
          </button>
        ))}
        {settings.embedding && settings.embed_server && (
          <label>
            <input type="checkbox" checked={embed} onChange={() => semantic(!embed)} />
            로컬 의미 검색
          </label>
        )}
        <button disabled={!question.trim() || !scopes.length} onClick={search}>
          {tr("자료 찾기")}
        </button>
      </div>
      {h.ai.focus && !items.length && <small>자료 찾기로 선택한 항목을 첨부하세요. 북마크의 본문은 페이지 보관함에 저장한 경우에 검색됩니다.</small>}
      {mode==="widget"&&!scopes.includes("servers")&&<small>설정에서 서버 지표를 허용하고 선택하면 연동된 서버 이름과 지표 목록을 첨부합니다.</small>}
      {!settings.scopes.length && (
        <small>저장된 자료를 검색하려면 AI 설정에서 필요한 범위를 허용하세요.</small>
      )}
      {items.length > 0 && <small>{engine} · 질문에 첨부할 인용 자료</small>}
      {engine && !items.length && <small>첨부할 자료가 없습니다.</small>}
      {items.map((r, i) => (
        <div className="hc-row" key={i}>
          <span>
            [{i + 1}] {appName(r.app)} · {r.title} · {r.snippet.slice(0, 70)}
          </span>
          <Remove label={r.title} onClick={() => pick(items.filter((v) => v !== r))} />
        </div>
      ))}
      <label>
        직접 첨부
        <textarea
          value={context}
          maxLength="14000"
          onChange={(e) => attach(e.target.value)}
          placeholder="붙여넣은 내용은 선택한 모델에 전달됩니다."
        />
      </label>
      {!h.ai.requireScopes&&<Arrange question={question} terms={settings.terms||[]} build={(plan,text)=>{
        setPlan(plan);attach(text);pick([]);allow(settings.scopes.includes("bookmarks")?["bookmarks"]:[]);route("organize");custom({...defaults,expand:true});check(null)
      }}/>}
      {mode==="meeting"&&<MeetingReview text={context} append={appendRecord}/>}
      {required.some(k=>!scopes.includes(k))&&<small role="alert">첨부한 자료의 권한을 설정에서 허용하고 선택하세요 · {required.map(k=>labels[k]).join(", ")}</small>}
      <Preflight body={body} settings={settings} material={material} options={options} edit={patch=>custom(v=>({...v,...patch}))} check={check} proof={proof} allowed={allowed} context={context} attach={attach}/>
      {proof?.stale&&<small role="alert">전송 자료 확인을 다시 실행하세요.</small>}
      <div className="hc-row">
        <button
          className="hc-main"
          disabled={!allowed||!!proof?.stale||!!proof?.data?.error}
          onClick={submit}
        >
          {task?.busy ? "답변 작성 중…" : (server?.name || "모델") + "에 전송"}
        </button>
        <button
          disabled={task?.busy}
          onClick={() => {
            custom(defaults);check(null);setPlan(null);route("chat")
            join(uid());
            ask("");
            attach("");
            pick([]);
            h.setTask(null);
          }}
        >
          새 대화
        </button>
      </div>
      {task?.text&&<Compare task={task} servers={servers} locked={settings.local!==prefs.local}/>}
      {task?.error && <small role="alert">{task.error}</small>}
      {task?.text&&task.facts?.length>0&&<small>첨부한 사실 · {task.facts.map(id=>settings.facts?.find(v=>v.id===id)?.text||"삭제된 사실").join(" · ")}</small>}
      {task?.text && <Proposal key={task.key} result={task} />}
      {h.studio.data?.rules.map((rule) => (
        <div key={rule.id} className="hc-row">
          <span>
            {rule.time} · {rule.channel} · {rule.prompt}
          </span>
          <Remove
            confirm
            label={rule.prompt}
            onClick={() => h.saveStudio({ rules: h.studio.data.rules.filter((v) => v.id !== rule.id) })}
          />
        </div>
      ))}
      {history.length > 0 && (
        <Section name="대화 기록">
          {history
            .slice()
            .reverse()
            .map((t) => (
              <details key={t.at}>
                <summary>{t.question}</summary>
                <div className="bridge-copy">{t.text}</div>
                <button
                  onClick={() => {
                    join(t.thread);
                    ask("");
                    attach("");
                    pick([]);
                  }}
                >
                  대화 이어가기
                </button>
              </details>
            ))}
        </Section>
      )}
    </>
  );
}
