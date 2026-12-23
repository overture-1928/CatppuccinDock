import {accountFetch} from "../../shared/lib/accountRequests.js";
import {ask as askUser} from "../../shared/core/confirm";
import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js"
import { Multi } from "../dock/appearance/Customize";
import { Intake, Stages } from "../workspace/teams/Intake";
import { pin } from "./core";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../shared/lib/api";
import { appUrl } from "../../shared/lib/navigation";
import { useCenter } from "../dock/center/useHub";
import { QueryState, Section } from "../dock/center/Bridge";
import { newKey, format, recordName, values } from "./core";
import "./bench.css";

export function removeColumn(fs, f) {
  const i = fs.indexOf(f),
    letter = String.fromCharCode(65 + i);
  const rest = fs.filter((v) => v !== f);
  if (i < 6 && rest.some((v) => v.type === "formula" && v.option.includes(letter))) return null;
  return rest.map((v) =>
    v.type === "formula"
      ? {
          ...v,
          option: v.option.replace(/[A-F]/g, (l) =>
            l > letter ? String.fromCharCode(l.charCodeAt(0) - 1) : l,
          ),
        }
      : v,
  );
}
export function impact(h, id) {
  const d = h.forge.desk;
  return [
    ...(h.board.dashboard.data?.widgets || [])
      .filter((w) => w.config.source === id || w.config.blocks?.some?.((b) => b.querySource === id))
      .map((w) => "위젯 " + w.title),
    ...d.apps
      .filter((a) =>
        a.fields.some((f) => ["link", "rollup"].includes(f.type) && f.option.split(":")[0] === id),
      )
      .map((a) => "연결 앱 " + a.name),
    ...d.boards.filter((b) => b.blocks.some((c) => c.ref === id)).map((b) => "대시보드 " + b.name),
    ...(h.forge.graphs.data?.graphs || []).filter((g) => g.app === id).map((g) => "자동화 " + g.name),
  ];
}
export function Rollup({ app, value, set }) {
  const h = useCenter();
  const options = h.forge.desk.apps.flatMap((a) =>
    a.fields
      .filter((f) => f.type === "link" && f.option === app.id)
      .flatMap((f) => [
        [a.id + ":" + f.id + "::count", a.name + " · " + f.name + " · 연결 건수"],
        ...a.fields
          .filter((c) => c.type === "number")
          .flatMap((c) =>
            Object.entries({ sum: "합계", mean: "평균", min: "최솟값", max: "최댓값" }).map(([op, s]) => [
              [a.id, f.id, c.id, op].join(":"),
              a.name + " · " + f.name + " · " + c.name + " " + s,
            ]),
          ),
      ]),
  );
  return (
    <select
      style={{ gridColumn: "2/-1" }}
      aria-label="집계할 연결 기록"
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">{options.length ? "집계할 열 선택" : "다른 앱에서 이 앱을 연결해 주세요"}</option>
      {options.map(([id, s]) => (
        <option key={id} value={id}>
          {s}
        </option>
      ))}
    </select>
  );
}
function useShared(h) {
  return useQuery({
    queryKey: ["bench-sharing", h.owner],
    queryFn: () => api("hub/workbench/shared"),
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 30000,
    refetchOnWindowFocus: false,
  });
}
function Grants({ app }) {
  const h = useCenter(),
    q = useShared(h),
    [name, set] = useState(""),
    [mode, pick] = useState("read"),
    [fields, choose] = useState([]),
    [rows, check] = useState([]);
  const partial = mode === "partial";
  const update = (username, mode) =>
    h.perform(async () => {
      await api("hub/workbench/share/" + app.id, {
        method: "PUT",
        body: JSON.stringify(
          mode === "partial"
            ? { username, mode: "read", fields, rows: rows.length ? rows : null }
            : { username, mode },
        ),
      });
      await q.refetch();
      set("");
    });
  return (
    <div className="fg">
      <QueryState query={q} />
      <small>
        {partial
          ? "선택한 열만 공개합니다. 행을 고르지 않으면 이후에 추가된 행도 포함합니다."
          : "전체 공유는 숨긴 열도 포함합니다. 편집 시 기록이 바뀌고 연결된 자동화도 실행됩니다."}
      </small>
      <div className="hc-row">
        <input placeholder="상대 계정 이름" value={name} onChange={(e) => set(e.target.value)} />
        <select value={mode} onChange={(e) => pick(e.target.value)}>
          <option value="partial">선택한 행과 열만 열람</option>
          <option value="read">전체 열람</option>
          <option value="edit">{tr("기록 편집")}</option>
        </select>
        <button disabled={!name.trim() || (partial && !fields.length)} onClick={() => update(name, mode)}>
          권한 저장
        </button>
      </div>
      {partial && (
        <>
          <strong>공개 열</strong>
          <Multi
            items={app.fields.filter((f) => !f.hidden && !["formula", "link", "rollup"].includes(f.type))}
            value={fields}
            set={choose}
          />
          <details>
            <summary>{rows.length ? rows.length + "행 선택" : "모든 행 · 행 선택하기"}</summary>
            <Multi
              items={app.rows.map((r) => ({ id: r.id, name: recordName(r, app) }))}
              value={rows}
              set={check}
              limit={1000}
            />
          </details>
        </>
      )}
      {q.data?.sent
        .filter((s) => s.id === app.id)
        .map((s) => (
          <div className="hc-row" key={s.name}>
            {s.name} · {s.mode === "edit" ? tr("편집") : "열람"}
            {s.scope && (
              <button
                onClick={() => {
                  set(s.name);
                  pick("partial");
                  choose(Object.keys(s.scope.fields));
                  check(s.scope.rows || []);
                }}
              >
                {Object.keys(s.scope.fields).length}열 · {s.scope.rows?.length || "전체"}행 범위 수정
              </button>
            )}
            <button onClick={() => update(s.name, "remove")}>{tr("공유 해제")}</button>
          </div>
        ))}
    </div>
  );
}
function Incoming({ Records }) {
  const h = useCenter(),
    q = useShared(h),
    [key, set] = useState("");
  const [term, search] = useState("");
  const id = (s) => s.owner + "/" + s.app.id,
    record = q.data?.received.find((s) => id(s) === key);
  if (record) {
    const { app } = record;
    const data = searchShared(app, term);
    if (record.mode === "edit")
      return (
        <Records
          key={record.revision}
          app={app}
          all={[app]}
          shared
          back={() => set("")}
          commit={(v) =>
            h.perform(async () => {
              await api("hub/workbench/shared/" + key, {
                method: "PUT",
                body: JSON.stringify({ revision: record.revision, rows: v.rows }),
              });
              await q.refetch();
            })
          }
        />
      );
    return (
      <div className="fg">
        <div className="hc-row">
          <button onClick={() => set("")}>공유 목록</button>
          <strong>{app.name}</strong>
        </div>
        <div className="hc-row">
          <input value={term} onChange={(e) => search(e.target.value)} placeholder="공개 범위 검색" />
          {data.length}{tr("건")}
          {record.ref && (
            <button onClick={() => pin(h, term, "scope_" + record.ref, app.name)}>공유 요약 배치</button>
          )}
        </div>
        <Exchange app={app} data={data} />
        {data.map(({ r }) => (
          <div className="fg-record" key={r.id}>
            {values(app, r, [app]).map(({ f, label }) => (
              <span key={f.id}>
                {f.name} ·{" "}
                {f.type === "image" && r.values[f.id] ? (
                  <img width="70" src={r.values[f.id]} alt="" />
                ) : (
                  label || "—"
                )}
              </span>
            ))}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="fg">
      <QueryState query={q} />
      {q.data?.received.map((s) => (
        <button key={id(s)} onClick={() => set(id(s))}>
          {s.name} · {s.app.name} · {s.mode === "edit" ? "기록 편집" : "열람"}
        </button>
      ))}
      {q.data && !q.data.received.length && <small>다른 계정에서 공유한 앱이 없습니다.</small>}
    </div>
  );
}
export function Shared({ Records }) {
  return (
    <Section name="공유받은 앱">
      <Incoming Records={Records} />
    </Section>
  );
}
function Restore() {
  const h = useCenter(),
    q = useQuery({ queryKey: ["bench-history", h.owner], queryFn: () => api("hub/workbench/history") });
  async function restore(k, v) {
    if (!await askUser(v.name + " 버전을 복원할까요? 앱 기록을 변경하면 해당 자동화도 실행됩니다.")) return;
    const items = h.forge.desk[k];
    if (await h.forge.save({ [k]: [v, ...items.filter((i) => i.id !== v.id)] })) q.refetch();
  }
  const restoreWidget = (w) =>
    h.perform(async () => {
      const d = h.board.dashboard.data;
      const y = Math.max(0, ...d.widgets.map((i) => i.layout.h + i.layout.y));
      await api("dashboard/layout", {
        method: "PUT",
        body: JSON.stringify({
          revision: d.revision,
          widgets: [...d.widgets, { ...w, id: null, layout: { ...w.layout, y } }],
        }),
      });
      await h.board.dashboard.refetch();
    });
  return (
    <div className="fg">
      <QueryState query={q} />
      <small>저장 직전의 앱 또는 대시보드를 골라 되돌립니다. 삭제된 위젯은 위젯 탭에 추가됩니다.</small>
      {q.data?.desk.map((r) => (
        <div key={r.at} className="hc-row">
          <small>{format(r.at)}</small>
          {["apps", "boards"].flatMap((k) =>
            r.data[k].map((a) => (
              <button key={k + a.id} onClick={() => restore(k, a)}>
                {a.name} · {a.rows?.length ?? a.blocks.length}
                {k === "apps" ? "행" : "칸"} {tr("복원")}
              </button>
            )),
          )}
        </div>
      ))}
      {q.data?.widgets.map((r) => (
        <div key={r.at} className="hc-row">
          {format(r.at)}{" "}
          <button onClick={() => restoreWidget(r.data)}>
            {r.data.title || r.data.widget_type} 위젯 복원
          </button>
        </div>
      ))}
      {!q.data?.desk.length && !q.data?.widgets.length && <small>이전 버전이 없습니다.</small>}
    </div>
  );
}
export function History() {
  return (
    <Section name="내 앱 · 대시보드 · 삭제한 위젯 복원">
      <Restore />
    </Section>
  );
}
export function Chart({ app, data, commit }) {
  const group = app.fields.filter((f) => f.type !== "image"),
    nums = group.filter((f) => ["number", "formula", "rollup"].includes(f.type));
  const [label, metric, style] = app.chart || [];
  const key = group.find((f) => f.id === label)?.id || group[0]?.id;
  const field =
    nums.find((f) => metric === f.id)?.id || (metric === "count" ? "count" : nums[0]?.id || "count");
  const sums = new Map();
  for (const r of data) {
    const title = r.cells.find((c) => c.f.id === key)?.label || "미지정";
    const n = field === "count" ? 1 : r.cells.find((c) => c.f.id === field)?.num || 0;
    sums.set(title, (sums.get(title) || 0) + n);
  }
  const list = [...sums.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const max = Math.max(1, ...list.map(([, v]) => Math.abs(v)));
  return (
    <div className="fg">
      {commit && (
        <div className="hc-row">
          <select
            aria-label="분류 열"
            value={key || ""}
            onChange={(e) => commit({ ...app, chart: [e.target.value, field, style || "bar"] })}
          >
            {group.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select
            aria-label="집계 열"
            disabled={!key}
            value={field}
            onChange={(e) => commit({ ...app, chart: [key, e.target.value, style || "bar"] })}
          >
            <option value="count">건수</option>
            {nums.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} {tr("합계")}
              </option>
            ))}
          </select>
          <button
            disabled={!key}
            onClick={() => commit({ ...app, chart: [key, field, style === "table" ? "bar" : "table"] })}
          >
            {style === "table" ? "막대 그래프" : "통계표"}
          </button>
        </div>
      )}
      {list.map(([name, n]) => (
        <div key={name} className="wb-bar">
          <span>{name}</span>
          <i style={{ width: style === "table" ? "0" : (Math.abs(n) / max) * 100 + "%" }} />
          <b>{n.toLocaleString(displayLocale())}</b>
        </div>
      ))}
      <small>
        {data.length}{tr("건 ·")} {sums.size}그룹 · 상위 12개까지 표시
      </small>
    </div>
  );
}
function Exchange({ app, commit, data }) {
  const h = useCenter(),
    [draft, set] = useState(null);
  const columns = app.fields.filter((f) => !["image", "rollup", "formula"].includes(f.type));
  const download = (fmt) =>
    h.perform(async () => {
      const rows = [
        columns.map((c) => c.name),
        ...data.map(({ r }) => columns.map((c) => r.values[c.id] || "")),
      ];
      const res = await accountFetch(appUrl("api/hub/sheets/" + fmt), {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CatppuccinDock": "1" },
        body: JSON.stringify({ data: rows }),
      });
      if (!res.ok) throw Error("표 크기를 확인하세요.");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = app.name + "." + fmt;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, "내보냈습니다.");
  const read = (file) =>
    h.perform(async () => {
      set(null);
      const [head, ...rows] = await api("hub/sheets/read", {
        method: "POST",
        body: file,
        headers: { "Content-Type": "application/octet-stream" },
      });
      const map = columns.map((c) => [c, head.indexOf(c.name)]);
      if (
        new Set(head).size !== head.length ||
        !map.some(([, i]) => i >= 0) ||
        map.some(([c, i]) => c.required && i < 0)
      )
        throw Error("첫 행에 중복 없이 앱의 열 이름을 적어 주세요.");
      if (app.rows.length + rows.length > 1000) throw Error("앱당 최대 1,000행입니다.");
      set(
        rows.map((row) => ({
          id: newKey(),
          values: Object.fromEntries(map.filter(([, i]) => i >= 0).map(([c, i]) => [c.id, row[i] || ""])),
        })),
      );
    }, "첫 세 행을 확인하고 추가하세요.");
  if (!commit)
    return (
      <div className="hc-row">
        {["csv", "xlsx"].map((fmt) => (
          <button key={fmt} onClick={() => download(fmt)}>
            {fmt.toUpperCase()} {tr("내보내기")}
          </button>
        ))}
      </div>
    );
  return (
    <div className="fg">
      <small>
        첫 행의 열 이름이 일치하는 값만 가져옵니다. 날짜는 YYYY-MM-DD, 연결은 기록 ID, 체크는 1 또는 0입니다.
        사진과 계산 결과는 제외합니다.
      </small>
      <div className="hc-row">
        {["csv", "xlsx"].map((fmt) => (
          <button key={fmt} onClick={() => download(fmt)}>
            {fmt.toUpperCase()} {tr("내보내기")}
          </button>
        ))}
        <input
          type="file"
          accept=".csv,.xlsx"
          onChange={(e) => {
            if (e.target.files[0]) read(e.target.files[0]);
            e.target.value = "";
          }}
        />
      </div>
      {draft?.slice(0, 3).map((r) => (
        <small key={r.id}>
          {recordName(r, app)} · {Object.values(r.values).join(" · ").slice(0, 120)}
        </small>
      ))}
      {!!draft?.length && (
        <button
          onClick={async () => {
            if (await commit({ ...app, rows: [...app.rows, ...draft] })) set(null);
          }}
        >
          {draft.length}행 추가
        </button>
      )}
    </div>
  );
}
export function AppTools(props) {
  const [tool, set] = useState("");
  return (
    <div className="fg">
      <div className="hc-row">
        {["차트와 통계", "CSV · Excel", "공유 설정", "외부 제출", "처리 절차"].map((t) => (
          <button key={t} aria-pressed={tool === t} onClick={() => set(tool === t ? "" : t)}>
            {t}
          </button>
        ))}
      </div>
      {tool === "차트와 통계" ? (
        <Chart {...props} />
      ) : tool === "CSV · Excel" ? (
        <Exchange {...props} />
      ) : tool === "공유 설정" ? (
        <Grants {...props} />
      ) : tool === "외부 제출" ? (
        <Intake {...props} />
      ) : tool === "처리 절차" ? (
        <Stages {...props} />
      ) : null}
    </div>
  );
}

function searchShared(app, term) {
  return app.rows
    .map((r) => ({ r, cells: values(app, r, [app]) }))
    .filter(
      (v) =>
        !term ||
        v.cells.some((c) => c.f.type !== "image" && c.label.toLowerCase().includes(term.toLowerCase())),
    );
}
export function SharedTile({ config, small }) {
  const h = useCenter(),
    q = useShared(h);
  const app = q.data?.received.find((s) => s.ref && "scope_" + s.ref === config.source)?.app;
  if (!app || q.isError)
    return <small>{q.isFetching ? "공유 범위 확인 중…" : "공유 범위가 바뀌었습니다."}</small>;
  const rows = searchShared(app, config.term);
  return (
    <div className="fg-view">
      <b>
        {app.name} · {rows.length}{tr("건")}
      </b>
      {app.fields
        .filter((f) => f.type === "number")
        .map((f) => (
          <small key={f.id}>
            {f.name} {tr("합계")} {rows.reduce((n, v) => n + Number(v.r.values[f.id] || 0), 0)}
          </small>
        ))}
      {rows.slice(0, small ? 2 : 25).map((v) => (
        <div key={v.r.id}>
          {v.cells
            .filter((c) => c.f.type !== "image")
            .map((c) => c.label)
            .filter(Boolean)
            .join(" · ")}
        </div>
      ))}
    </div>
  );
}
