import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { names } from "./LabNavigation";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter } from "../../dock/center/useHub";
import { Section, Servers, useRemote, QueryState } from "../../dock/center/Bridge";
import { endpoints } from "../../dock/center/Surface";
import { newKey } from "../core";
import { Checklist } from "../Panels";
import "./lab.css";

export const post = (path, data, method = "PUT") =>
  api("hub/lab/" + path, { method, body: JSON.stringify(data) });
export function useLab(path, on = true) {
  const h = useCenter();
  return useQuery({
    queryKey: ["lab", h.owner, path],
    queryFn: () => api("hub/lab/" + path),
    enabled: on,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
export function file(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([typeof data === "string" ? data : JSON.stringify(data, null, 2)], {
      type: "application/octet-stream",
    }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function Options({ items, value, choose, label, empty = "선택" }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => choose(e.target.value)}>
      <option value="">{empty}</option>
      {items.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </select>
  );
}
function useTools() {
  const h = useCenter(),
    d = h.forge.desk;
  return [d.tools, (p) => h.forge.save({ tools: { ...d.tools, ...p } })];
}
export function parseQuick(term, day) {
  let date = day,
    hour = "09:00",
    kind = "task";
  const name = term
    .replace(/^(할 일|할일|일정)\s+/, (_, cmd) => {
      if (cmd === "일정") kind = "calendar";
      return "";
    })
    .replace(/(오늘|내일|모레|\d{4}-\d{2}-\d{2})(?=\s|$)/, (_, v) => {
      if (v.includes("-")) date = v;
      else
        date = new Date(Date.parse(day + "T00:00:00Z") + ["오늘", "내일", "모레"].indexOf(v) * 86400000)
          .toISOString()
          .slice(0, 10);
      return "";
    })
    .replace(/(오전|오후)?\s*(\d{1,2})(?:시(?:\s*(\d{1,2})분)?|:(\d{2}))/, (_, amp, hh, mm, min) => {
      const n = amp ? (Number(hh) % 12) + (amp === "오후" ? 12 : 0) : +hh;
      hour = String(n).padStart(2, "0") + ":" + String(mm || min || 0).padStart(2, "0");
      kind = "calendar";
      return "";
    })
    .trim();
  return { name, day: date, hour, kind };
}
function Quick() {
  const h = useCenter(),
    client = useQueryClient();
  const [input, set] = useState(h.forge.capture || ""),
    [form, edit] = useState(parseQuick(h.forge.capture || "", h.date));
  const patch = (p) => edit({ ...form, ...p });
  async function submit() {
    if (
      await h.perform(
        async () => {
          await post("capture", form, "POST");
          for (const key of ["today", "workspace", "inbox", "calendar", "forge-index"])
            client.invalidateQueries({ queryKey: [key] });
        },
        form.kind === "task" ? "할 일에 추가했습니다." : "캘린더에 추가했습니다.",
      )
    ) {
      set("");
      edit(parseQuick("", h.date));
      h.forge.setCapture("");
    }
  }
  return (
    <div className="fg">
      <input
        aria-label={tr("빠른 입력")}
        placeholder="내일 오후 3시 서버 점검"
        value={input}
        onChange={(e) => {
          set(e.target.value);
          edit(parseQuick(e.target.value, h.date));
        }}
      />
      <div className="hc-row">
        <select aria-label={tr("입력 종류")} value={form.kind} onChange={(e) => patch({ kind: e.target.value })}>
          <option value="task">{tr("할 일")}</option>
          <option value="calendar">일정 · 1시간</option>
        </select>
        <input
          aria-label="저장할 제목"
          value={form.name}
          maxLength={160}
          onChange={(e) => patch({ name: e.target.value })}
        />
        <DateField aria-label={tr("저장할 날짜")} type="date" value={form.day} onChange={(e) => patch({ day: e.target.value })} />
        {form.kind === "calendar" && (
          <DateField aria-label={tr("저장할 시간")} type="time" value={form.hour} onChange={(e) => patch({ hour: e.target.value })} />
        )}
        <button className="hc-main" onClick={submit} disabled={!form.name.trim() || !form.day || !form.hour}>
          확인 후 추가
        </button>
      </div>
    </div>
  );
}
function Mail({ server }) {
  const h = useCenter(),
    q = useRemote(server.id, "mail");
  return (
    <div className="fg">
      <QueryState query={q} />
      {q.data?.items.map((r, i) => (
        <div className="hc-row" key={i}>
          <strong>{r.title}</strong>
          {["할 일", "일정"].map((k) => (
            <button
              key={k}
              onClick={() => {
                h.forge.setCapture(k + " " + r.title.slice(0, 155));
                h.forge.setJump({ panel: "자료", section: "빠른 입력" });
                h.setPanel("자료");
              }}
            >
              {k}로 변환
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
function Handoff() {
  const h = useCenter(),
    q = useLab("draft"),
    key = "draft." + h.owner;
  const [local, set] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  });
  const current = local || q.data;
  if (!current) return <QueryState query={q} />;
  const change = (d) => {
    set(d);
    try {
      if (d) localStorage.setItem(key, JSON.stringify(d));
      else localStorage.removeItem(key);
    } catch {
      /* browser storage disabled */
    }
  };
  const clash = q.data && q.data.revision !== current.revision;
  async function save() {
    try {
      await post("draft", { revision: current.revision || "", body: current.body || "" });
      change(null);
    } finally {
      await q.refetch();
    }
  }
  return (
    <div className="fg">
      <small>
        수정하는 동안 이 기기에 임시 저장됩니다. 계정에 저장하면 다른 기기에서 이어 쓸 수 있습니다.
      </small>
      <textarea
        aria-label="이어서 작성할 내용"
        maxLength={12000}
        rows={6}
        value={current.body || ""}
        onChange={(e) => change({ ...current, body: e.target.value })}
      />
      {clash && (
        <div className="lab-card">
          <strong>다른 기기에서 변경됨</strong>
          <pre>{q.data.body}</pre>
          <div className="hc-row">
            <button onClick={() => change(null)}>서버 내용 사용</button>
            <button
              disabled={(current.body + q.data.body).length > 11998}
              onClick={() => change({ ...q.data, body: [q.data.body, current.body].join("\n\n") })}
            >
              두 내용 병합
            </button>
            <button onClick={() => change({ ...q.data, body: current.body })}>내 내용 유지</button>
          </div>
        </div>
      )}
      <div className="hc-row">
        <button onClick={() => q.refetch()}>최신 내용 확인</button>
        <button disabled={!local || !!clash} onClick={() => h.perform(save)}>
          계정에 저장
        </button>
        <button disabled={!current.body} onClick={() => h.forge.setCapture(current.body.slice(0, 160))}>
          빠른 입력으로
        </button>
      </div>
    </div>
  );
}
function SearchAll() {
  const h = useCenter(),
    [term, set] = useState(""),
    [query, find] = useState(""),
    q = useLab("search?q=" + encodeURIComponent(query), !!query);
  return (
    <div className="fg">
      <div className="hc-row">
        <input
          placeholder="앱 기록 · 북마크 · 할 일 · 파일명 · 메모"
          maxLength={120}
          value={term}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              find(term.trim());
            }
          }}
          onChange={(e) => set(e.target.value)}
        />
        <button onClick={() => find(term.trim())}>계정에서 검색</button>
      </div>
      <QueryState query={q} />
      {q.data && <small>{q.data.length}건 · 최대 150건</small>}
      {q.data?.map((v, i) => (
        <div className="lab-card" key={i}>
          <strong>
            {v.kind} · {v.title}
          </strong>
          <div>{v.snippet}</div>
          {v.kind === "내 앱" && <button onClick={() => h.forge.launch(v.ref)}>{tr("앱 열기")}</button>}
        </div>
      ))}
    </div>
  );
}
function Variables() {
  const [tools, save] = useTools(),
    [key, set] = useState(""),
    [v, change] = useState("");
  return (
    <div className="fg">
      <small>
        대시보드 메모, 위젯 표시 내용, 지표와 수식에서 {"{이름}"}으로 참조하세요. 비밀번호나 토큰은 넣지
        마세요.
      </small>
      {Object.entries(tools.variables).map(([k, n]) => (
        <div key={k} className="hc-row">
          <strong>{"{" + k + "}"}</strong>
          {n}
          <button
            onClick={() => {
              set(k);
              change(n);
            }}
          >
            {tr("수정")}
          </button>
          <button
            onClick={() => {
              const copy = { ...tools.variables };
              delete copy[k];
              save({ variables: copy });
            }}
          >
            {tr("삭제")}
          </button>
        </div>
      ))}
      <div className="hc-row">
        <input
          placeholder="영문 이름 · host"
          value={key}
          maxLength={48}
          onChange={(e) => set(e.target.value)}
        />
        <input placeholder="값" maxLength={300} value={v} onChange={(e) => change(e.target.value)} />
        <button
          disabled={!/^[a-zA-Z][\w-]*$/.test(key) || /^(value|[A-F])$/.test(key)}
          onClick={async () => {
            if (await save({ variables: { ...tools.variables, [key]: v } })) {
              set("");
              change("");
            }
          }}
        >
          변수 저장
        </button>
      </div>
    </div>
  );
}
function Links() {
  const h = useCenter(),
    [tools, save] = useTools(),
    [a, pick] = useState(""),
    [b, choose] = useState("");
  const notes = h.widgets
    .filter((w) => w.widget_type === "personal.note")
    .map((w) => ({ ...w, name: w.name + " · " + w.config.text.slice(0, 45) }));
  function toggle(id) {
    const values = tools.relations[a] || [];
    return save({
      relations: {
        ...tools.relations,
        [a]: values.includes(id) ? values.filter((i) => i !== id) : [...values, id],
      },
    });
  }
  return (
    <div className="fg">
      <div className="hc-row">
        <Options items={h.links} label="대상 북마크" value={a} choose={pick} empty="북마크" />
        <Options label="연결할 메모" items={notes} value={b} choose={choose} empty="빠른 메모" />
        <button disabled={!a || !b} onClick={() => toggle(b)}>
          {tools.relations[a]?.includes(b) ? "연결 해제" : "서로 연결"}
        </button>
      </div>
      {Object.entries(tools.relations).flatMap(([key, ids]) =>
        ids
          .filter((id) => (!a || key === a) && (!b || id === b))
          .map((id) => {
            const link = h.links.find((l) => l.id === key),
              note = notes.find((n) => n.id === id);
            return (
              <div key={key + id} className="hc-row">
                {link ? (
                  <a href={link.url} rel="noreferrer" target="_blank">
                    {link.title} ↗
                  </a>
                ) : (
                  "삭제한 링크"
                )}{" "}
                ⇄ {note?.name || "삭제한 메모"}
                <button
                  onClick={() => {
                    pick(key);
                    choose(id);
                  }}
                >
                  {tr("선택")}
                </button>
              </div>
            );
          }),
      )}
    </div>
  );
}
function Routines() {
  const [tools, save] = useTools(),
    [name, set] = useState(""),
    [text, change] = useState(""),
    [period, pick] = useState(7),
    items = text
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
  return (
    <div className="fg">
      <div className="hc-row">
        <input
          value={name}
          maxLength={80}
          placeholder="체크리스트 이름"
          onChange={(e) => set(e.target.value)}
        />
        <select value={period} onChange={(e) => pick(+e.target.value)}>
          {[1, 7, 14, 30].map((n) => (
            <option key={n} value={n}>
              {n}일마다
            </option>
          ))}
        </select>
      </div>
      <textarea placeholder="한 줄에 한 작업" value={text} onChange={(e) => change(e.target.value)} />
      <button
        disabled={!name.trim() || !items.length}
        onClick={async () => {
          if (await save({ routines: [{ id: newKey(), name, items, period }, ...tools.routines] })) {
            set("");
            change("");
          }
        }}
      >
        체크리스트 만들기
      </button>
      {tools.routines.map((v) => (
        <div key={v.id} className="lab-card">
          <Checklist id={v.id} />
          <button
            onClick={async () =>
              await askUser("체크리스트와 이력을 삭제할까요?") &&
              save({ routines: tools.routines.filter((r) => r.id !== v.id) })
            }
          >
            체크리스트 삭제
          </button>
        </div>
      ))}
    </div>
  );
}
function Projects() {
  const h = useCenter(),
    [tools, save] = useTools(),
    [draft, set] = useState(null),
    [id, focus] = useState(""),
    p = tools.projects.find((p) => p.id === id),
    d = h.forge.desk;
  const sources = {
    links: [h.links, "북마크"],
    services: [endpoints(h), "서비스"],
    apps: [d.apps, "내 앱"],
    boards: [d.boards, "대시보드"],
  };
  return (
    <div className="fg">
      <div className="hc-row">
        <Options
          items={tools.projects}
          value={id}
          choose={(v) => {
            focus(v);
            set(null);
          }}
          label="프로젝트 선택"
        />
        <button
          onClick={() =>
            set({ id: newKey(), name: "", notes: "", links: [], apps: [], boards: [], services: [] })
          }
        >
          새 프로젝트
        </button>
        {p && <button onClick={() => set(p)}>프로젝트 편집</button>}
      </div>
      {draft ? (
        <>
          <input
            placeholder="프로젝트 이름"
            maxLength={80}
            value={draft.name}
            onChange={(e) => set({ ...draft, name: e.target.value })}
          />
          <textarea
            placeholder="자료와 메모"
            maxLength={4000}
            value={draft.notes}
            onChange={(e) => set({ ...draft, notes: e.target.value })}
          />
          {Object.entries(sources).map(([key, [list, title]]) => (
            <details key={key}>
              <summary>
                {title} · {draft[key].length}
              </summary>
              {list.map((row) => (
                <label className="hc-row" key={row.id}>
                  <input
                    type="checkbox"
                    checked={draft[key].includes(row.id)}
                    onChange={(e) =>
                      set({
                        ...draft,
                        [key]: e.target.checked
                          ? [...draft[key], row.id]
                          : draft[key].filter((v) => v !== row.id),
                      })
                    }
                  />
                  {row.name}
                </label>
              ))}
            </details>
          ))}
          <div className="hc-row">
            <button
              disabled={!draft.name.trim()}
              onClick={async () => {
                if (await save({ projects: [draft, ...tools.projects.filter((q) => q.id !== draft.id)] })) {
                  focus(draft.id);
                  set(null);
                }
              }}
            >
              프로젝트 저장
            </button>
            <button onClick={() => set(null)}>{tr("취소")}</button>
          </div>
        </>
      ) : (
        p && (
          <>
            <pre>{p.notes}</pre>
            {Object.entries(sources).map(([k, [list, label]]) => (
              <div className="hc-row" key={k}>
                <strong>{label}</strong>
                {list
                  .filter((r) => p[k].includes(r.id))
                  .map((r) =>
                    k === "links" ? (
                      <a key={r.id} href={r.url} target="_blank" rel="noreferrer">
                        {r.title} ↗
                      </a>
                    ) : (
                      <button
                        key={r.id}
                        onClick={() =>
                          k === "services"
                            ? h.setPanel("상태", r.id)
                            : k === "boards"
                              ? h.forge.openBoard(r.id)
                              : h.forge.launch(r.id)
                        }
                      >
                        {r.name}
                        {k === "services" ? (r.error ? " · 오류" : r.at ? " · 정상" : " · 대기") : ""}
                      </button>
                    ),
                  )}
              </div>
            ))}
            {d.service_dates
              .filter((s) => p.services.includes(s.server))
              .map((r) => (
                <small key={r.id}>
                  {r.date} · {r.name}
                </small>
              ))}
            <button
              onClick={async () =>
                await askUser("프로젝트 분류를 삭제할까요? 원본은 유지됩니다.") &&
                save({ projects: tools.projects.filter((v) => v.id !== id) })
              }
            >
              프로젝트 삭제
            </button>
          </>
        )
      )}
    </div>
  );
}
function Kit() {
  const h = useCenter(),
    [data, set] = useState(null);
  return (
    <div className="fg">
      <small>
        앱 구조, 대시보드, 위젯, 흐름을 함께 내보냅니다. 앱의 행과 인증정보는 제외합니다. 메모 패널, 쿼리와
        흐름에 적은 내용은 파일에 남습니다.
      </small>
      <button
        onClick={() =>
          h.perform(async () => file("dock-kit.json", await api("hub/lab/templates")), "내보냈습니다.")
        }
      >
        구성 패키지 내려받기
      </button>
      <input
        type="file"
        aria-label="구성 패키지 선택"
        accept=".json"
        onChange={(e) => {
          const f = e.target.files[0];
          set(null);
          if (f)
            h.perform(async () => {
              if (f.size > 4194304) throw Error("4 MiB 이하 파일을 선택하세요.");
              const p = JSON.parse(await f.text());
              if (
                p.format !== "dock-kit-1" ||
                !["apps", "boards", "widgets", "graphs"].every((k) => Array.isArray(p[k]))
              )
                throw Error("구성 패키지를 선택하세요.");
              set(p);
            }, "");
        }}
      />
      {data && (
        <>
          <small>
            {tr("앱")} {data.apps.length} · 대시보드 {data.boards.length} {tr("· 위젯")} {data.widgets.length} · 흐름{" "}
            {data.graphs.length}개. 같은 ID의 앱과 흐름은 유지합니다. 위젯은 꺼진 상태로 추가됩니다.
          </small>
          <button
            onClick={() =>
              h.perform(async () => {
                await post("templates", data, "POST");
                await Promise.all([h.forge.refresh(), h.board.dashboard.refetch(), h.forge.graphs.refetch()]);
                set(null);
              })
            }
          >
            패키지 가져오기
          </button>
        </>
      )}
    </div>
  );
}
export function Workshop() {
  const h = useCenter();
  useEffect(() => {
    if (!h.forge.capture || h.panel !== "자료") return;
    const first = document.querySelector("dialog.hub-center .hc-content details");
    if (first) first.open = true;
  }, [h.panel, h.forge.capture]);
  if (!h.forge.desk || !names[h.panel]) return null;
  const contents = {
    자료: [
      <Quick key={h.forge.capture} />,
      <SearchAll key="SearchAll" />,
      <Handoff key="Handoff" />,
      <Servers key="mail" kinds={["imap"]}>
        {(s) => <Mail server={s} />}
      </Servers>,
    ],
    배치: [<Variables key="Variables" />],
    세션: [<Projects key="Projects" />, <Routines key="Routines" />],
    북마크: [<Links key="Links" />],
    템플릿: [<Kit key="Kit" />],
  };
  return names[h.panel].map((name, i) =>
    h.forge.desk.tools.hidden.includes(name) ? null : (
      <Section key={name} name={name} open={name === "빠른 입력" && !!h.forge.capture}>
        {contents[h.panel][i]}
      </Section>
    ),
  );
}
