import {ask as askUser} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { Canvas, expand, initialDesign } from "../Canvas";
import { Checklist, Filters, Form, Repeat, matches } from "../Panels";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUp, ArrowDown, GripVertical, Plus, Trash2, PanelsTopLeft } from "lucide-react";
import { useCenter } from "../../dock/center/useHub";
import { PinnedWidget } from "../../dock/layout/HomeLayout";
import { Boundary } from "../../widgets/Dashboard";
import { useHistory } from "../../operations/services/readings";
import { Readout, endpoints, metricsFor } from "../../dock/center/Surface";
import { Chart } from "../AppTools";
import { newKey, values, pin, format } from "../core";

const labels = {
  designer: "위젯 제작기 2.0",
  repeat: "서버별 반복",
  form: "입력 폼",
  checklist: "반복 체크리스트",
  status: "서비스 상태",
  history: "지표 추이",
  widget: "내 위젯",
  app: "앱 통계",
  alarms: "장애와 복구",
  maintenance: "점검 일정",
  memo: "메모",
  events: "활동 기록",
  links: "북마크",
};
const blank = (kind, span = 6) => ({
  id: newKey(),
  kind,
  name: labels[kind],
  ref: "",
  text: "",
  span,
  design: kind === "designer" ? initialDesign() : null,
  height: ["form", "designer", "repeat", "checklist"].includes(kind)
    ? 320
    : kind === "app" || kind === "widget"
      ? 300
      : 220,
});
const number = (n) => n.toLocaleString(displayLocale(), { maximumFractionDigits: 2 });
export function Spark({ list }) {
  if (!list.length) return <small>측정한 값이 없습니다.</small>;
  const lo = Math.min(...list),
    hi = Math.max(...list);
  const points = list
    .map((v, i) => [(100 * i) / Math.max(1, list.length - 1), 36 - (32 * (v - lo)) / (hi - lo || 1)])
    .join(" ");
  return (
    <div className="wb-spark">
      <strong>{number(list.at(-1))}</strong>
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        role="img"
        aria-label={"최근 값 " + number(list.at(-1))}
      >
        <polygon points={"0,40 " + points + " 100,40"} fill="currentColor" opacity=".09" />
        <polyline
          points={points}
          stroke="currentColor"
          vectorEffect="non-scaling-stroke"
          fill="none"
          strokeWidth="2"
        />
      </svg>
      <small>
        {tr("최소")} {number(lo)} · 최대 {number(hi)} {tr("· 평균")} {number(list.reduce((a, b) => a + b, 0) / list.length)}
      </small>
    </div>
  );
}
export function TrendPanel({ id, field = "", days = 30 }) {
  const q = useHistory(),
    rows = (q.data?.series?.[id] || []).filter(([t]) => t > Date.now() / 1000 - days * 86400);
  const keys = [...new Set(rows.flatMap(([, v]) => Object.keys(v)))];
  const key = field || keys[0];
  return (
    <>
      <small>
        {key || "지표"} {tr("· 최근")} {days}일 시간별 평균
      </small>
      <Spark list={rows.map(([, v]) => v[key]).filter(Number.isFinite)} />
    </>
  );
}
export function ServiceList({ h }) {
  const servers = h.services;
  const items = [
    ...servers.map((s) => [s.name, s.error ? "오류" : !s.at ? "대기" : "정상", s.at]),
    ...h.monitors.map((s) => [s.name, { up: "정상", down: "장애", auth: "인증" }[s.state] || "대기", s.at]),
  ];
  return (
    <div className="fg">
      <strong>
        {items.filter((i) => i[1] === "정상").length} / {items.length} {tr("정상")}
      </strong>
      {items.map(([n, s, t], i) => (
        <div className="hc-row" key={i}>
          <strong>{n}</strong>
          <small>{t ? format(t) : "미확인"}</small>
          <b data-bad={s !== "정상"}>{s}</b>
        </div>
      ))}
    </div>
  );
}
export function Panel({ cell: c, filter = {} }) {
  const h = useCenter(),
    [open, setOpen] = useState(null);
  const d = h.forge.desk;
  const project = d.tools.projects.find((p) => p.id === filter.project);
  if (c.kind === "designer" && c.design) return <Canvas design={c.design} days={filter.days} />;
  if (c.kind === "form") return <Form key={c.ref} app={d.apps.find((a) => a.id === c.ref)} />;
  if (c.kind === "repeat") return <Repeat provider={c.ref} filter={filter} />;
  if (c.kind === "checklist") return <Checklist id={c.ref} />;
  if (c.kind === "widget") {
    const item = h.board.dashboard.data?.widgets.find((w) => w.id === c.ref);
    const spec = h.board.catalog.data?.[item?.widget_type];
    if (!item || !spec || item.config.source?.startsWith?.("board_"))
      return <small>{tr("위젯을 다시 선택하세요.")}</small>;
    return (
      <PinnedWidget
        entry={{ item, spec, name: c.name }}
        full
        rich
        owner={h.owner}
        zone={h.page.clock.timezone}
        editing={false}
        open={open}
        setOpen={setOpen}
      />
    );
  }
  if (c.kind === "app") {
    const a = d.apps.find((a) => a.id === c.ref);
    if (!a) return <small>앱을 지정하세요.</small>;
    const day = a.fields.find((f) => f.type === "date");
    const rows =
      day && filter.days
        ? a.rows.filter((r) => {
            const age = Date.parse(h.date) - Date.parse(r.values[day.id]);
            return age >= 0 && age < filter.days * 86400000;
          })
        : a.rows;
    return (
      <>
        {day && filter.days && (
          <small>
            {day.name} {tr("· 최근")} {filter.days}{tr("일")}
          </small>
        )}
        <Chart app={a} data={rows.map((r) => ({ r, cells: values(a, r, d.apps) }))} />
        <button onClick={() => h.forge.launch(a.id)}>{tr("앱 열기")}</button>
      </>
    );
  }
  if (c.kind === "status")
    return c.ref || filter.server ? (
      <Readout server={endpoints(h).find((s) => s.id === (c.ref || filter.server))} full />
    ) : (
      <ServiceList
        h={
          project
            ? { ...h, services: h.services.filter((s) => project.services.includes(s.id)), monitors: [] }
            : h
        }
      />
    );
  if (c.kind === "history") return <TrendPanel id={c.ref} field={c.text} days={filter.days} />;
  if (c.kind === "memo")
    return (
      <div style={{ whiteSpace: "pre-wrap" }}>
        {expand(c.text, d.tools.variables) || "편집에서 메모를 입력하세요."}
      </div>
    );
  if (c.kind === "links")
    return (h.links || [])
      .filter(
        (l) =>
          (!project || project.links.includes(l.id)) &&
          (!c.text || (l.name || l.title).toLowerCase().includes(c.text.toLowerCase())),
      )
      .map((l) => (
        <a key={l.id} href={l.url} target="_blank" rel="noreferrer">
          {l.title} ↗
        </a>
      ));
  if (c.kind === "maintenance") {
    const list = d.service_dates
      .filter(
        (s) =>
          (!project || project.services.includes(s.server)) &&
          (!filter.server || filter.server === s.server) &&
          !s.done &&
          s.kind === "maintenance",
      )
      .sort((a, b) => a.date.localeCompare(b.date));
    return (
      <>
        {list.length ? (
          list.map((v) => (
            <div key={v.id}>
              {v.date} · {v.name}
            </div>
          ))
        ) : (
          <small>예정된 점검이 없습니다.</small>
        )}
        <button
          onClick={() => {
            h.forge.setJump({ panel: "운영", section: "점검 일정" });
            h.setPanel("운영");
          }}
        >
          점검 관리
        </button>
      </>
    );
  }
  const events = h.events.filter(
    (e) =>
      (!filter.days || e.at > Date.now() / 1000 - filter.days * 86400) &&
      (!filter.server || e.message.includes(h.services.find((s) => s.id === filter.server)?.name)) &&
      (c.kind === "events" || ["alarm", "recovery", "warning"].includes(e.kind)),
  );
  return events.length ? (
    events.slice(0, 25).map((e) => (
      <div key={e.id}>
        <small>{format(e.at)} </small>
        {e.message}
      </div>
    ))
  ) : (
    <small>새 기록이 없습니다.</small>
  );
}
function Board({ board, editing, change }) {
  const h = useCenter(),
    [drag, setDrag] = useState(""),
    [focus, select] = useState("");
  const [filter, setFilter] = useState({ server: "", days: 30, project: "" });
  const cells = editing ? board.blocks : board.blocks.filter((c) => matches(c, filter, h));
  const move = (from, to) => {
    const i = cells.findIndex((c) => c.id === from);
    if (i < 0 || to < 0 || to >= cells.length || i === to) return;
    const next = cells.slice();
    next.splice(to, 0, ...next.splice(i, 1));
    change(next);
  };
  return (
    <>
      {!editing && <Filters filter={filter} set={setFilter} />}
      {!cells.length && !editing && <small>선택한 조건에 표시할 패널이 없습니다.</small>}
      <div className="wb-grid">
        {cells.map((c, i) => {
          const patch = (p) => change(cells.map((v) => (v === c ? { ...c, ...p } : v)));
          const options =
            c.kind === "widget"
              ? h.widgets.filter((w) => !w.config.source?.startsWith?.("board_"))
              : c.kind === "checklist"
                ? h.forge.desk.tools.routines
                : c.kind === "repeat"
                  ? [...new Set(endpoints(h).map((v) => v.provider))].map((v) => ({ id: v, name: v }))
                  : ["app", "form"].includes(c.kind)
                    ? h.forge.desk.apps
                    : ["history", "status"].includes(c.kind)
                      ? endpoints(h)
                      : null;
          const editor = editing && focus === c.id;
          return (
            <section
              key={c.id}
              className="wb-cell"
              style={{ "--span": c.span, "--height": c.height + "px" }}
              data-edit={editor}
              data-dragging={drag === c.id}
              onDragOver={(e) => {
                if (drag) e.preventDefault();
              }}
              onDrop={(e) => {
                if (drag) {
                  e.preventDefault();
                  move(drag, i);
                  setDrag("");
                }
              }}
            >
              <div className="wb-cell-head">
                {editing && (
                  <button
                    draggable
                    aria-label={c.name + " 드래그"}
                    onDragStart={(e) => {
                      setDrag(c.id);
                      e.dataTransfer.setData("application/x-panel", c.id);
                    }}
                    onDragEnd={() => setDrag("")}
                  >
                    <GripVertical size={15} />
                  </button>
                )}
                <strong>{c.name}</strong>
                {editing && (
                  <button onClick={() => select(editor ? "" : c.id)}>{editor ? "완료" : "편집"}</button>
                )}
              </div>
              {editor ? (
                <div className="fg wb-editor">
                  <input
                    aria-label="패널 제목"
                    maxLength={80}
                    value={c.name}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                  {c.kind === "designer" && (
                    <Canvas design={c.design || initialDesign()} edit={(design) => patch({ design })} />
                  )}
                  {options && (
                    <select
                      aria-label="패널 원본"
                      value={c.ref}
                      onChange={(e) =>
                        patch({
                          ref: e.target.value,
                          text: "",
                          name: options.find((o) => o.id === e.target.value)?.name || labels[c.kind],
                        })
                      }
                    >
                      <option value="">{c.kind === "status" ? "전체 상태" : "원본 선택"}</option>
                      {options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {c.kind === "history" && (
                    <select value={c.text} onChange={(e) => patch({ text: e.target.value })}>
                      <option value="">첫 번째 지표</option>
                      {metricsFor(options.find((s) => s.id === c.ref)).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  )}
                  {["memo", "links"].includes(c.kind) && (
                    <textarea
                      placeholder={c.kind === "memo" ? "메모" : "탭 · 카테고리 · 링크 이름 필터"}
                      value={c.text}
                      maxLength={1000}
                      onChange={(e) => patch({ text: e.target.value })}
                    />
                  )}
                  <div className="hc-row">
                    <select
                      aria-label="패널 너비"
                      value={c.span}
                      onChange={(e) => patch({ span: +e.target.value })}
                    >
                      {[3, 4, 6, 12].map((x) => (
                        <option key={x} value={x}>
                          {Math.round((x / 12) * 100)}%
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="패널 높이"
                      type="range"
                      min="100"
                      max="760"
                      step="20"
                      value={c.height}
                      onChange={(e) => patch({ height: +e.target.value })}
                    />
                    {c.height}px
                    <button aria-label={tr("앞으로")} onClick={() => move(c.id, i - 1)}>
                      <ArrowUp size={13} />
                    </button>
                    <button aria-label={tr("뒤로")} onClick={() => move(c.id, i + 1)}>
                      <ArrowDown size={13} />
                    </button>
                    <button
                      className="danger"
                      aria-label="패널 삭제"
                      onClick={() => change(cells.filter((v) => v !== c))}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="wb-body">
                  <Boundary>
                    <Panel cell={c} filter={editing ? {} : filter} />
                  </Boundary>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
export function Boards() {
  const h = useCenter(),
    f = h.forge,
    boards = f.desk?.boards || [];
  const key = "dock.board.draft." + h.owner;
  const [backup, restore] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  });
  const [draft, update] = useState(null),
    [kind, pick] = useState("widget");
  function set(b) {
    if (!b) {
      restore(null);
      try {
        localStorage.removeItem(key);
      } catch {
        /* optional local storage */
      }
    }
    update(b);
  }
  useEffect(() => {
    if (draft)
      try {
        localStorage.setItem(key, JSON.stringify(draft));
      } catch {
        /* optional local storage */
      }
  }, [key, draft]);
  if (!f.desk) return <small>{tr("자료를 불러오는 중…")}</small>;
  const board = draft || boards.find((b) => b.id === f.boardId);
  const start = () =>
    set({
      id: newKey(),
      name: "홈서버 현황",
      blocks: [blank("status", 6), blank("alarms", 6), blank("maintenance", 6), blank("events", 6)],
    });
  if (!board)
    return (
      <div className="fg">
        <div className="hc-row">
          <strong>내 대시보드 · {boards.length}</strong>
          {backup && (
            <>
              <button onClick={() => set(backup)}>작성 중인 대시보드 복구</button>
              <button onClick={() => set(null)}>초안 삭제</button>
            </>
          )}
          <button disabled={boards.length >= 16} className="hc-main" onClick={start}>
            <Plus size={14} /> 대시보드 만들기
          </button>
        </div>
        {!boards.length ? (
          <div className="wb-empty">
            <div aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
            <strong>한곳에 모아 보고 싶은 정보가 있나요?</strong>
            <p>
              서비스 상태, 앱 차트와 메모를 한 화면에 배치하세요.
              <br />
              북마크에는 요약 카드로 추가할 수 있습니다.
            </p>
          </div>
        ) : (
          <small>대시보드를 열어 편집하거나 북마크에 배치하세요.</small>
        )}
        <div className="fg-pair">
          {boards.map((b) => (
            <button key={b.id} className="fg-record" onClick={() => f.chooseBoard(b.id)}>
              <strong>{b.name}</strong>
              <small>{b.blocks.map((c) => c.name).join(" · ")}</small>
            </button>
          ))}
        </div>
      </div>
    );
  const save = async () => {
    if (await f.save({ boards: [...boards.filter((b) => b.id !== board.id), board] })) {
      f.chooseBoard(board.id);
      set(null);
    }
  };
  const blocks = board.blocks;
  return (
    <div className="fg">
      <div className="hc-row">
        {draft ? (
          <>
            <input
              aria-label="대시보드 이름"
              value={board.name}
              maxLength={80}
              onChange={(e) => set({ ...board, name: e.target.value })}
            />
            <button onClick={() => set(null)}>{tr("취소")}</button>
            <button
              className="hc-main"
              disabled={
                !board.name.trim() ||
                blocks.some(
                  (c) =>
                    !c.name.trim() ||
                    (["app", "form", "checklist", "widget", "history"].includes(c.kind) && !c.ref),
                )
              }
              onClick={save}
            >
              대시보드 저장
            </button>
          </>
        ) : (
          <>
            <button onClick={() => f.chooseBoard("")}>
              <ArrowLeft size={14} />
              {tr("목록")}
            </button>
            <strong>{board.name}</strong>
            <button onClick={() => set(board)}>{tr("편집")}</button>
            <button className="hc-main" onClick={() => pin(h, "", "board_" + board.id, board.name)}>
              <PanelsTopLeft size={14} />
              {tr("북마크에 배치")}
            </button>
            <button
              className="danger"
              onClick={async () => {
                if (
                  await askUser("대시보드를 삭제할까요? 해당 요약 위젯의 연결이 끊깁니다.") &&
                  (await f.save({ boards: boards.filter((b) => b !== board) }))
                )
                  f.chooseBoard("");
              }}
            >
              {tr("삭제")}
            </button>
          </>
        )}
      </div>
      {draft && (
        <>
          <div className="hc-row">
            <select aria-label="패널 종류" value={kind} onChange={(e) => pick(e.target.value)}>
              {Object.entries(labels).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
            <button
              disabled={blocks.length >= 32}
              onClick={() => set({ ...board, blocks: [blank(kind), ...blocks] })}
            >
              <Plus size={14} />
              패널 추가
            </button>
            <small>손잡이를 다른 칸으로 끌어 순서를 바꾸세요. 편집에서 원본과 크기를 지정합니다.</small>
          </div>
        </>
      )}
      {draft && (
        <details>
          <summary>위젯 갤러리 · 미리보기</summary>
          <div className="lab-gallery">
            {Object.entries(labels).map(([k, title]) => {
              const item = blank(k);
              return (
                <div className="lab-card" key={k}>
                  <strong>{title}</strong>
                  <div className="lab-preview" inert>
                    {k === "designer" ? (
                      <Canvas design={item.design} preview />
                    ) : k === "widget" ? (
                      <div>
                        {h.widgets.slice(0, 3).map((v) => (
                          <p key={v.id}>{v.name}</p>
                        ))}
                        {!h.widgets.length && "저장한 위젯을 선택하세요."}
                      </div>
                    ) : k === "app" || k === "history" ? (
                      <Spark list={[5, 9, 6, 12, 18, 11, 13, 16]} />
                    ) : k === "form" ? (
                      <>
                        <input placeholder={tr("제목")} />
                        <input placeholder={tr("기록")} />
                        <button>{tr("기록 제출")}</button>
                      </>
                    ) : k === "repeat" ? (
                      <div className="fg-pair">
                        <span>서버 01 · 62%</span>
                        <span>서버 02 · 35%</span>
                      </div>
                    ) : k === "checklist" ? (
                      <p>☑ 업데이트 확인 · □ 백업 검사</p>
                    ) : k === "memo" ? (
                      <p>정기 점검 · 금요일 저녁</p>
                    ) : (
                      <Panel cell={item} />
                    )}
                  </div>
                  <button
                    disabled={blocks.length >= 32}
                    onClick={() => set({ ...board, blocks: [item, ...blocks] })}
                  >
                    {title} {tr("추가")}
                  </button>
                </div>
              );
            })}
          </div>
        </details>
      )}
      <Board board={board} editing={!!draft} change={(blocks) => set({ ...board, blocks })} />
    </div>
  );
}
