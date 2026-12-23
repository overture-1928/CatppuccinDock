import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter, write } from "../../dock/center/useHub";
import { usePages } from "../knowledge/Knowledge";
import { Pick } from "../../dock/panels/Shared";
import { linksOf, nextDestination, readStatus, address } from "../../bookmarks/sites/sites";

const now = () => Math.floor(Date.now() / 1000);
const date = (t) => new Date(t * 1000).toLocaleString(displayLocale(), { dateStyle: "short", timeStyle: "short" });
const options = [
  { id: "visit", name: "다음에 열면 완료" },
  { id: "archive", name: "페이지를 보관하면 완료" },
  { id: "manual", name: "직접 완료 표시" },
];
function setRule(d, id, rule) {
  const once = { ...d.prefs.utility.once };
  if (rule) once[id] = rule;
  else delete once[id];
  return d.configure({ once });
}
export function Activity({ link, service, events }) {
  const h = useCenter(),
    d = h.desk,
    pages = usePages(h),
    id = link.id;
  const [note, text] = useState(""),
    [task, pick] = useState(""),
    [to, change] = useState(""),
    [days, set] = useState("7"),
    [mode, choose] = useState("visit");
  if (!d.prefs || h.forge.masked) return null;
  const u = d.prefs.utility,
    rows = u.activity[id] || [],
    last = d.visits[id]?.[1],
    rule = u.once[id];
  const tasks = h.today?.tasks || [],
    related = tasks.filter((t) => t.name.includes(link.url)),
    match = pages.data?.find((r) => r.id === id),
    annotation = h.extra.notes?.[id];
  const timeline = [
    ...rows.map((r) => ({
      ...r,
      user: true,
      body: [
        r.note,
        r.task && (tasks.find((t) => t.id === r.task)?.name || "삭제된 할 일"),
        r.destination && "도착 주소 · " + r.destination,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    ...events.filter((e) => ["alarm", "recovery"].includes(e.kind)).map((e) => ({ ...e, body: e.message })),
    ...Object.values(d.prefs.reminders)
      .filter((r) => r.bookmark === id)
      .map((r) => ({ ...r, body: "리마인더 · " + r.label })),
    ...Object.values(d.prefs.marks)
      .filter((r) => service && r.server === service.id)
      .map((r) => ({ ...r, body: r.kind + " · " + r.label })),
    ...(match ? [{ body: "웹 페이지 보관", at: match.at, open: () => h.openPage(id) }] : []),
    ...(last ? [{ at: last, body: "최근 방문 · 누적 " + d.visits[id][0] + "회" }] : []),
  ].sort((a, b) => b.at - a.at);
  async function save(list) {
    if (await d.configure({ activity: { ...u.activity, [id]: list } })) {
      text("");
      change("");
      pick("");
    }
  }
  return (
    <details className="dk-body">
      <summary>사이트별 작업 기록 · {timeline.length}{tr("건")}</summary>
      <div className="dk-body">
        {annotation && <p>{annotation}</p>}
        {related.map((t) => (
          <small key={t.id}>
            {t.done ? "완료" : "할 일"} · {t.name}
          </small>
        ))}
        <label>
          방문 이유와 메모
          <input value={note} maxLength={500} onChange={(e) => text(e.target.value)} />
        </label>
        <Pick label="관련 할 일" items={tasks} value={task} set={pick} empty="연결 안 함" />
        {!link.managed && (
          <label>
            직접 확인한 최종 도착 주소
            <input
              placeholder="https://…"
              value={to}
              onChange={(e) => change(e.target.value.trim())}
              maxLength={2048}
            />
          </label>
        )}
        <button
          disabled={d.saving || (!note.trim() && !task && !to) || (!!to && !address(to))}
          onClick={() =>
            save(
              [
                { note: note.trim(), task: task || null, destination: address(to)?.href || null, at: now() },
                ...rows,
              ].slice(0, 60),
            )
          }
        >
          기록 남기기
        </button>
        <div className="hz-scroll">
          {timeline.map((r, i) => (
            <div key={i} className="hz-box">
              <small>{date(r.at)}</small>
              {r.body}
              {r.open && <button onClick={r.open}>보관본 열기</button>}
              {r.user && (
                <button
                  disabled={d.saving}
                  onClick={() =>
                    save(
                      rows.filter(
                        (v) =>
                          v !==
                          rows.find(
                            (v) =>
                              v.at === r.at &&
                              v.note === r.note &&
                              v.destination === r.destination &&
                              v.task === r.task,
                          ),
                      ),
                    )
                  }
                >
                  {tr("기록 지우기")}
                </button>
              )}
            </div>
          ))}
        </div>
        <strong>한 번만 읽을 링크</strong>
        {rule ? (
          <div className="hz-line">
            <small>
              {options.find((o) => o.id === rule.condition)?.name} · {date(rule.until)}
            </small>
            <button onClick={() => setRule(d, id, null)}>해제</button>
          </div>
        ) : (
          <>
            <Pick items={options} value={mode} set={choose} label="완료 조건" />
            <label>
              기한까지 남은 일수
              <input type="number" min={1} max={365} value={days} onChange={(e) => set(e.target.value)} />
            </label>
            <button
              disabled={!(+days >= 1 && +days <= 365 && Number.isInteger(+days)) || d.saving}
              onClick={() =>
                setRule(d, id, {
                  since: now(),
                  until: now() + days * 86400,
                  condition: mode,
                  state: "waiting",
                })
              }
            >
              주간 정리함에 추가
            </button>
          </>
        )}
        {d.issue && <small role="alert">{d.issue}</small>}
      </div>
    </details>
  );
}

export function Review() {
  const h = useCenter(),
    d = h.desk,
    pages = usePages(h),
    links = linksOf(h.raw),
    u = d.prefs.utility;
  const [all, toggle] = useState(false),
    [confirm, set] = useState(""),
    [notice, tell] = useState("");
  const list = links
    .flatMap((l) => {
      const rule = u.once[l.id];
      if (!rule) return [];
      const status = readStatus(rule, d.visits[l.id]?.[1], pages.data?.find((r) => r.id === l.id)?.at, now());
      return [{ ...l, status, rule }];
    })
    .filter(
      (l) =>
        all ||
        (!["note", "kept"].includes(l.status) && (l.status === "done" || l.rule.until < now() + 604800)),
    )
    .sort((a, b) => a.rule.until - b.rule.until);
  const changed = links
    .filter((l) => !l.managed)
    .map((l) => ({ ...l, hit: nextDestination(u.activity[l.id] || [], l.url) }))
    .filter((l) => l.hit);
  async function replace(link) {
    const group = h.settings.aliases?.[link.id];
    const targets = links.filter((l) => l.id === link.id || (group && h.settings.aliases[l.id] === group));
    try {
      const { undo_id } = await write("sites/relocate", {
        changes: Object.fromEntries(targets.map((l) => [l.id, { before: l.url, after: link.hit.url }])),
      });
      h.rememberMove(undo_id);
      await h.reloadPortal();
      set("");
      tell("변경했습니다. Ctrl+Z로 되돌릴 수 있습니다.");
    } catch (e) {
      tell(e.message);
    }
  }
  if (h.forge.masked) return <small>화면 가리기를 해제하세요.</small>;
  return (
    <div className="dk-body">
      <small>북마크의 서비스 상세 → 사이트별 작업 기록에서 완료 조건과 방문 이유를 설정합니다.</small>
      <div className="hz-line">
        <strong>주간 정리함 · {list.length}{tr("개")}</strong>
        <button onClick={() => toggle(!all)}>{all ? "이번 주만" : "보관 포함 전체"}</button>
        <button onClick={() => d.refresh()}>{tr("새로고침")}</button>
      </div>
      {list.map((l) => (
        <div key={l.id} className="hz-box">
          <a target="_blank" rel="noreferrer" {...h.linkActions(l.id, l.url)} href={l.url}>
            {l.name}
          </a>
          <small>
            {{ done: "읽음", waiting: "읽기 전", overdue: "기한 경과", kept: "보관", note: "메모" }[l.status]}{" "}
            · {date(l.rule.until)}
          </small>
          <div className="hz-line">
            {["overdue", "waiting"].includes(l.status) ? (
              <button onClick={() => setRule(d, l.id, { ...l.rule, state: "done" })}>읽음 표시</button>
            ) : (
              <>
                <button
                  onClick={() =>
                    setRule(d, l.id, { ...l.rule, state: l.status === "kept" ? "done" : "kept" })
                  }
                >
                  {l.status === "kept" ? "보관 해제" : "보관"}
                </button>
                <button
                  onClick={() => {
                    d.tray.add([{ title: l.name, url: l.url, body: h.extra.notes?.[l.id], read: l.id }]);
                    h.setPanel("");
                    d.tray.open({ kind: "basket" });
                  }}
                >
                  메모로 전환
                </button>
                <button
                  onClick={() => {
                    h.setPanel("");
                    h.removeLink({ kind: "bookmark", item: l });
                  }}
                >
                  북마크 삭제
                </button>
              </>
            )}
          </div>
        </div>
      ))}
      <strong>주소 변경 후보 · {changed.length}{tr("개")}</strong>
      <small>
        같은 주소를 연속 두 번 이상, 한 시간 간격을 두고 확인하면 이전 후보가 됩니다. 별칭도 함께 바뀝니다.
      </small>
      {changed.map((l) => (
        <div className="hz-box" key={l.id}>
          <span>
            {l.name} · {l.hit.repeat ? "이전 후보" : "일시 경유 가능"} · {l.hit.count}{tr("회")}
          </span>
          <small>{l.url}</small>
          <span>→ {l.hit.url}</span>
          {l.hit.repeat && (
            <button onClick={() => (confirm === l.id ? replace(l) : set(l.id))}>
              {confirm === l.id ? "별칭 포함 변경 확인" : "주소 교체"}
            </button>
          )}
        </div>
      ))}
      {notice && <small>{notice}</small>}
    </div>
  );
}
