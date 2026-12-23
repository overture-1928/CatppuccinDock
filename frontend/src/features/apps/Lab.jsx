import { LocalFile } from "./LocalFile";
import {tr} from "../../shared/lib/locale.js";
import {useCenter} from "../dock/center/useHub";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../../shared/lib/api.js";
import { downloadText } from "../bookmarks/collections.js";
import {
  useApp,
  Bar,
  Card,
  List,
  Stats,
  Meter,
  Trigger,
  CheckRow,
  CopyText,
  useFilter,
  title,
  field,
  num,
  opt,
  area,
  stamp,
  dated,
  Bars,
  duration,
} from "./kit";
import { shift, lines, unique, dependencyChain, totalBy } from "./math";
import { readText, analyzeLog } from "./files";
export default function Lab({ id }) {
  const App = { map: Topology, runs: Runs, incidents: Incidents, logs: Logs, snippets: Snippets }[id];
  return <App />;
}
function useServices() {
  const { links, owner, monitoring } = useApp();
  const query = useQuery({
    queryKey: ["reading", owner, "monitoring", "status"],
    queryFn: ({ signal }) => api("bookmark-status", { signal }),
    enabled: monitoring,
    refetchInterval: 60000,
  });
  const statuses = monitoring ? query.data || {} : {};
  const service = (id) => links.find((l) => l.id === id);
  const state = (row) => statuses[row.link]?.state;
  const names = links.map((l) => [l.id, l.name + (statuses[l.id]?.state === "down" ? " · 응답 없음" : "")]);
  const select = field("link", "연결할 북마크", [["", "연결 안 함"], ...names], "", { required: false });
  return { state, service, select, statuses, query, monitoring, links };
}
function Topology() {
  const h=useCenter();
  const { rows } = useApp(),
    { state, service, select, query, monitoring } = useServices();
  const ordered = rows
    .map((r) => ({ ...r, chain: dependencyChain(rows, r) }))
    .sort((a, b) =>
      [...a.chain, a]
        .map((x) => x.id)
        .join("/")
        .localeCompare([...b.chain, b].map((x) => x.id).join("/")),
    );
  const down = (r) => state(r) === "down";
  const spec = {
    label: "서비스 배치",
    fields: [
      title("지도 표시명"),
      select,
      field("parent", "의존하는 상위 서비스", [["", "최상위"], ...rows.map((r) => [r.id, r.title])], "", {
        required: false,
      }),
    ],
    prepare: (r) => {
      if (r.id === r.parent || dependencyChain(rows, r).some((n) => n.parent === r.id))
        throw Error("서로 순환하는 연결은 만들 수 없습니다.");
      return r;
    },
  };
  return (
    <>
      <Bar spec={spec}>
        {h?.ready && <button onClick={()=>{h.forge.setJump({panel:"운영",section:"장비 교체 가상 계획"});h.setPanel("운영")}}>장비 교체 계획</button>}
        {monitoring && (
          <button disabled={query.isFetching} onClick={() => query.refetch()}>
            저장된 상태 갱신
          </button>
        )}
        <Link className="ws-btn" to="?app=incidents">
          {tr("장애 대응")}
        </Link>
      </Bar>
      <Stats
        items={[
          ["등록된 서비스", rows.length],
          ["응답 없음", rows.filter(down).length],
          ["상위 장애 영향 가능", ordered.filter((r) => r.chain.some(down)).length],
        ]}
      />
      {query.error && <p role="alert">{query.error.message}</p>}
      <List
        items={ordered}
        empty="예를 들어 프록시를 먼저 배치하고, 웹 서비스를 추가할 때 상위 서비스로 프록시를 선택하세요."
      >
        {(node) => {
          const { chain, ...r } = node,
            origin = chain.find(down),
            link = service(r.link),
            status = state(r);
          return (
            <div className="ws-node" style={{ marginLeft: Math.min(5, chain.length) * 4 + "%" }}>
              <Card
                row={r}
                spec={spec}
                sub={
                  chain.length
                    ? chain.map((t) => t.title).join(" → ")
                    : r.parent
                      ? "상위 서비스 없음"
                      : "최상위"
                }
                actions={
                  <b className={down(r) ? "warn" : ""}>
                    {down(r) ? "응답 없음" : status === "up" ? "정상" : "상태 미확인"}
                  </b>
                }
              >
                {link && (
                  <a className="ws-link" href={link.url} target="_blank" rel="noreferrer">
                    {link.name} ↗
                  </a>
                )}
                {origin && <p className="warn">상위 장애 영향 가능 · {origin.title}</p>}
              </Card>
            </div>
          );
        }}
      </List>
    </>
  );
}
function Runs() {
  const { rows, today, patch } = useApp();
  const [due, set] = useState(false);
  const spec = {
    label: "점검 절차 추가",
    fields: [
      title("작업명"),
      area("steps", "점검 항목 · 한 줄에 한 단계"),
      field("due", "점검일", "date", today),
      num("interval", "반복 간격 (일)", 30, 1, 3650),
    ],
    prepare: (r, old) => (r.steps === old?.steps ? r : { ...r, checked: [] }),
  };
  return (
    <>
      <Bar spec={spec}>
        <button aria-pressed={due} onClick={() => set(!due)}>
          오늘까지 점검
        </button>
      </Bar>
      <List reset={due?()=>set(false):undefined} scope="오늘까지 점검" items={rows.filter((r) => !due || r.due <= today).sort(dated("due", true))}>
        {(r) => {
          const steps = lines(r.steps),
            done = steps.every((_, i) => r.checked.includes(String(i)));
          return (
            <Card row={r} spec={spec} sub={"예정 " + r.due + " · " + r.interval + "일마다"}>
              <Meter n={r.checked.length} total={steps.length} label="점검 진행률" />
              {steps.map((s, i) => {
                const key = String(i),
                  checked = r.checked.includes(key);
                return (
                  <CheckRow
                    key={i}
                    checked={checked}
                    action={() =>
                      patch(r, {
                        checked: checked ? r.checked.filter((k) => k !== key) : [...r.checked, key],
                      })
                    }
                  >
                    {s}
                  </CheckRow>
                );
              })}
              <button
                disabled={!done}
                onClick={() =>
                  patch(r, { history: [today, ...r.history], due: shift(today, r.interval), checked: [] })
                }
              >
                완료 기록 및 다음 점검 예약
              </button>
              <details>
                <summary>완료 이력 · {r.history.length}{tr("회")}</summary>
                <p>{r.history.join(" · ")}</p>
              </details>
            </Card>
          );
        }}
      </List>
    </>
  );
}
function Incidents() {
  const { rows, patch } = useApp(),
    { select, service, statuses, links } = useServices();
  const spec = {
    label: "장애 등록",
    fields: [title("장애 제목"), select, field("severity", "심각도", ["경미", "주의", "심각"], "주의")],
    prepare: (r) => ({ ...r, start: r.start || Date.now() }),
  };
  const [active, set] = useState(false);
  const impacted = links.filter((l) => statuses[l.id]?.state === "down");
  return (
    <>
      <Bar spec={spec}>
        <button aria-pressed={active} onClick={() => set(!active)}>
          대응 중만
        </button>
      </Bar>
      <Stats
        items={[
          ["대응 중", rows.filter((r) => !r.end).length],
          ["복구 완료", rows.filter((r) => r.end).length],
          ["현재 응답 없음", impacted.length],
        ]}
      />
      {impacted.length > 0 && <small>응답 없음 · {impacted.map((l) => l.name).join(", ")}</small>}
      <List reset={active?()=>set(false):undefined} scope="대응 중만"
        items={rows
          .filter((r) => !active || !r.end)
          .sort((a, b) => Number(!!a.end) - Number(!!b.end) || b.start - a.start)}
      >
        {(r) => {
          const name = service(r.link)?.name || "기타 서비스";
          const info = [
            r.severity,
            name,
            stamp(r.start),
            r.end ? "복구 소요 " + duration((r.end - r.start) / 1000) : "대응 중",
          ].join(" · ");
          return (
            <Card row={r} spec={spec} sub={info}>
              <ol>
                {r.history.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ol>
              <Trigger
                label="원인이나 대응 내용"
                action={(v) => patch(r, { history: [...r.history, stamp(Date.now()) + " · " + v] })}
              />
              <div className="ws-actions">
                {!r.end && (
                  <button
                    onClick={() =>
                      patch(r, {
                        end: Date.now(),
                        history: [...r.history, stamp(Date.now()) + " · 복구 완료"],
                      })
                    }
                  >
                    복구 완료
                  </button>
                )}
                <button
                  onClick={() =>
                    downloadText(
                      ["# " + r.title, info, ...r.history.map((h) => "- " + h)].join("\n\n"),
                      "text/markdown",
                      "incident.md",
                    )
                  }
                >
                  {tr("보고서 저장")}
                </button>
              </div>
            </Card>
          );
        }}
      </List>
    </>
  );
}
function Snippets() {
  const { rows } = useApp();
  const [items, filters, language, clear] = useFilter(rows, "language", "언어");
  const spec = {
    label: "코드 추가",
    fields: [
      title("코드 이름"),
      field("language", "언어", "text", language || "JavaScript"),
      opt("tags", "태그"),
      area("body", "코드", true, "{{변수}} 형식으로 빈칸을 만들 수 있습니다."),
    ],
  };
  return (
    <>
      <Bar spec={spec}>{filters}</Bar>
      <small>코드는 텍스트로만 보관합니다. 비밀키와 비밀번호는 입력하지 마세요.</small>
      <List items={items} reset={clear}>{(r) => <Snippet key={r.id} r={r} spec={spec} />}</List>
    </>
  );
}
function Snippet({ r, spec }) {
  const [values, set] = useState({});
  const pattern = /\{\{([^{}\n]{1,60})\}\}/g;
  const names = unique([...r.body.matchAll(pattern)].map((m) => m[1])).slice(0, 30);
  const text = r.body.replace(pattern, (full, key) => (Object.hasOwn(values, key) ? values[key] : full));
  return (
    <Card row={r} spec={spec} sub={r.language + " · " + r.tags}>
      {names.map((n) => (
        <label key={n}>
          {n}
          <input
            value={Object.hasOwn(values, n) ? values[n] : ""}
            onChange={(e) => set({ ...values, [n]: e.target.value })}
          />
        </label>
      ))}
      <pre>{text}</pre>
      <CopyText label="결과 복사" text={text} />
    </Card>
  );
}
function Logs() {
  const { compact } = useApp();
  const [text, set] = useState(""),
    [q, find] = useState(""),
    [level, filter] = useState(""),
    [limit, more] = useState(100);
  const rows = useMemo(() => analyzeLog(text), [text]);
  const filePicker = <LocalFile label="로그 파일" value={text} clear={() => set("")}
    read={async file => {
      const content = await readText(file);
      set(content);
      more(100);
      return content;
    }}
  />;
  if (compact)
    return (
      <>
        {filePicker}
        <div className="mini-row">
          <b>{tr("오류")} {rows.filter((r) => r.level === "ERROR").length}</b>
          <small>경고 {rows.filter((r) => r.level === "WARN").length}</small>
          <small>{tr("전체")} {rows.length}줄</small>
        </div>
        <textarea
          aria-label="로그 원문"
          placeholder="로그를 붙여넣어 확인하세요"
          maxLength={2000000}
          value={text}
          onChange={(e) => set(e.target.value)}
        />
      </>
    );
  const items = rows.filter(
    (r) => (!level || level === r.level) && r.line.toLowerCase().includes(q.toLowerCase()),
  );
  const patterns = totalBy(
    items,
    (r) => r.pattern,
    () => 1,
  )
    .filter(([, n]) => n > 1)
    .slice(0, 5);
  return (
    <>
      <Bar>
        {filePicker}
      </Bar>
      <textarea
        aria-label="로그 원문"
        placeholder="로그를 붙여넣거나 텍스트 파일을 여세요."
        rows={5}
        maxLength={2000000}
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      <Bars
        items={totalBy(
          rows,
          (r) => r.level,
          () => 1,
        )}
      />
      <Bar>
        <input
          type="search"
          aria-label="로그 검색"
          placeholder="문구 검색"
          value={q}
          onChange={(e) => find(e.target.value)}
        />
        <select aria-label="로그 수준" value={level} onChange={(e) => filter(e.target.value)}>
          <option value="">모든 수준</option>
          {unique(rows.map((r) => r.level)).map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <button
          disabled={!items.length}
          onClick={() => downloadText(items.map((r) => r.line).join("\n"), "text/plain", "selection.log")}
        >
          {items.length}줄 저장
        </button>
      </Bar>
      {!!patterns.length && (
        <details open>
          <summary>반복 패턴 · 숫자 제외</summary>
          {patterns.map(([line, n]) => (
            <p key={line}>
              {n}회 · {line}
            </p>
          ))}
        </details>
      )}
      <pre>
        {items.slice(0, limit).map((r) => (
          <span key={r.n} className={r.level === "ERROR" ? "warn" : ""}>
            {r.n + "  " + r.line + "\n"}
          </span>
        ))}
      </pre>
      {items.length > limit && <button onClick={() => more(limit + 200)}>{tr("더 보기")}</button>}
    </>
  );
}
