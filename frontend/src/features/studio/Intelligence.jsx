import {ask as askUser} from "../../shared/core/confirm";
import {SuggestInput} from "../../shared/ui/SuggestInput";
import {tr} from "../../shared/lib/locale.js";
import { useState, useRef, useEffect } from "react";
import { useCenter, write } from "../dock/center/useHub";
import { useRemote } from "../dock/center/Bridge";
import { api } from "../../shared/lib/api";
import { apps } from "../apps/catalog";
import { newKey } from "./core";
import { fromProposal } from "./Builder";
import { flowProposal } from "./systems/Flows";

export function Draft({ mode, parsed }) {
  const h = useCenter();
  const app = mode === "app";
  if (!app && (mode !== "flow" || !Array.isArray(parsed.nodes) || !parsed.nodes.length)) return null;
  const value = app ? fromProposal(parsed) : flowProposal(parsed);
  if (!value) return <small>앱 구조를 읽지 못했습니다. 필드 목록을 요청하세요.</small>;
  return (
    <details className="fg" open>
      <summary>변경 전 검토 · {value.name}</summary>
      {app
        ? value.fields.map((v, i) => (
            <p key={i}>
              {v.name} · {v.type} {v.option}
            </p>
          ))
        : value.nodes.map((v, i) => (
            <p key={i}>
              {i + 1}. {v.kind} · {v.text || v.number}
            </p>
          ))}
      <small>새 초안을 만듭니다. 편집기에서 저장하기 전에는 기존 설정이 유지됩니다.</small>
      <button
        onClick={() => {
          h.forge.suggest({ kind: mode, value });
          h.setPanel(app ? "내 앱" : "자동화");
        }}
      >
        편집기에서 검토
      </button>
    </details>
  );
}
function Voice() {
  const h = useCenter(),
    rec = useRef(null),
    [text, set] = useState(""),
    [listen, toggle] = useState(false),
    [err, show] = useState("");
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  useEffect(() => () => rec.current?.abort(), []);
  const targets = [
    ...Object.entries({ 북마크: "bookmarks", 위젯: "widgets", 캘린더: "today", 앱: "tools" }).map(
      ([name, v]) => ({
        name,
        run: () => {
          h.setPanel("");
          h.switchSurface(v);
        },
      }),
    ),
    ...["상태", "운영", "알림", "자료", "자동화", "배치", "내 앱"].map((name) => ({
      name,
      run: () => h.setPanel(name),
    })),
    ...apps.map((a) => ({
      name: a.name,
      run: () => {
        h.setPanel("");
        h.openTool(a.id);
      },
    })),
    ...(h.forge.desk?.apps || []).map((a) => ({ name: a.name, run: () => h.forge.launch(a.id) })),
  ];
  const clean = (t) =>
    t
      .replace(/\s+/g, "")
      .replace(/(열어줘|열기|보여줘|이동|으로|로)$/, "")
      .toLowerCase();
  const target = targets.find((r) => clean(r.name) === clean(text));
  function start() {
    try {
      const r = (rec.current = new Recognition());
      r.lang = "ko-KR";
      r.onresult = (e) => set(e.results[0][0].transcript);
      r.onend = () => toggle(false);
      r.onerror = () => show("마이크 및 브라우저 음성 인식 권한을 확인하세요.");
      show("");
      toggle(true);
      r.start();
    } catch {
      toggle(false);
      show("음성 인식을 시작하지 못했습니다.");
    }
  }
  return (
    <details>
      <summary>{tr("음성으로 독 제어")}</summary>
      <small>
        브라우저가 외부 음성 인식 서비스를 사용할 수 있습니다. ‘캘린더 열어 줘’처럼 말한 뒤 대상을
        확인하세요.
      </small>
      <div className="hc-row">
        <button disabled={!Recognition} onClick={() => (listen ? rec.current?.stop() : start())}>
          {listen ? "중지" : Recognition ? "음성 입력" : "음성 인식 미지원"}
        </button>
        <input placeholder="위젯 열기" value={text} onChange={(e) => set(e.target.value)} />
        <button disabled={!target} onClick={() => target.run()}>
          {target?.name || "대상 선택"} {tr("열기")}
        </button>
      </div>
      <small>{err}</small>
    </details>
  );
}
export function ReviewTools({ settings, mode, ask, attach }) {
  const h = useCenter();
  if (!["routines", "weekly", "monthly"].includes(mode))
    return mode === "chat" && !settings.local ? <Voice /> : null;
  const days = mode === "weekly" ? 7 : 30;
  async function prepare() {
    const allowed = (k) => settings.scopes.includes(k),
      parts = ["최근 " + days + "일 · 저장된 표본 기준"];
    if (allowed("servers")) {
      const stats = await api("hub/report?period=" + (days === 7 ? "week" : "month"));
      parts.push(JSON.stringify({ monitors: stats.monitors, metrics: stats.metrics }).slice(0, 4000));
    }
    if (allowed("events"))
      parts.push(
        h.events
          .filter((v) => v.at * 1000 > Date.now() - days * 86400000)
          .map((v) => new Date(v.at * 1000).toISOString() + " " + v.message)
          .join("\n")
          .slice(0, 5000),
      );
    if (allowed("tasks")) {
      const ops = await api("hub/ops");
      parts.push(
        h.today.tasks
          .filter((v) => ops.tasks[v.id] * 1000 > Date.now() - days * 86400000)
          .map((v) => (v.done ? "완료 " : "진행 ") + v.name)
          .join("\n")
          .slice(0, 2000),
      );
    }
    if (parts.length === 1) throw Error("서버, 운영 기록 또는 할 일의 자료 권한을 먼저 설정하세요.");
    attach(parts.join("\n"));
    ask(
      mode === "routines"
        ? "자주 반복하는 점검과 자동화 후보를 찾아 줘"
        : "이 자료를 바탕으로 최근 " + days + "일 보고서를 작성해 줘",
    );
  }
  return (
    <div className="hc-row">
      <button onClick={() => h.perform(prepare, "전송할 자료를 확인하세요.")}>
        허용한 최근 {days}일 자료 불러오기
      </button>
      <small>내용을 확인하고 직접 전송하세요.</small>
    </div>
  );
}
export function Compare({ task, servers, locked }) {
  const h = useCenter(),
    [id, pick] = useState(""),
    [model, set] = useState(""),
    [reply, answer] = useState(null);
  const models = useRemote(id, "models");
  async function compare() {
    if (!await askUser("이전 질문과 첨부한 자료를 두 번째 모델에도 보낼까요?")) return;
    h.perform(async () => {
      const r = await write("ai/ask", {
        question: task.question,
        context: task.context,
        mode: task.mode,
        server: id,
        model,
        scopes: task.scopes,
        thread: newKey(),
        history: false,
      });
      answer({ ...r, model });
    }, "응답을 비교합니다.");
  }
  return (
    <details key={task.key}>
      <summary>모델별 응답 비교</summary>
      <div className="fg">
        <div className="hc-row">
          <select
            aria-label="비교 서버"
            value={id}
            onChange={(e) => {
              set("");
              pick(e.target.value);
              answer(null);
            }}
          >
            <option value="">두 번째 연결 선택</option>
            {servers.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <SuggestInput
            items={models.data?.items}
            placeholder="비교할 모델 이름"
            value={model}
            onValueChange={next => set(next)}
          />
          <button disabled={locked || !id || !model || !servers.some((v) => v.id === id)} onClick={compare}>
            같은 질문 전송
          </button>
        </div>
        <small>첫 번째 질문과 첨부 자료를 전송합니다. 추가 대화 이력은 제외합니다.</small>
        <pre>{task.question + "\n" + task.context}</pre>
        {reply && (
          <div className="fg-pair">
            {[task, reply].map((v, i) => (
              <section key={i}>
                <b>{v.model}</b>
                <pre>{v.text}</pre>
              </section>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}
