import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { appName, useGo } from "../../dock/center/Bridge";
import { api } from "../../../shared/lib/api";
import { Pick } from "../../dock/panels/Shared";
import { newKey, recordName } from "../../studio/core";
import { draftStore, cleaned, errors } from "../../widgets/templates/FormDesigner";
import { simple } from "../../widgets/templates/forms";
export function useBundles() {
  const h = useCenter(),
    qc = useQueryClient(),
    queryKey = ["project-views", h.owner];
  const [error, say] = useState("");
  const q = useQuery({ queryKey, queryFn: () => api("hub/projects"), enabled: !h.forge.masked });
  async function patch(p) {
    if (!q.data) return false;
    say("");
    try {
      const v = await write("projects", { ...q.data, ...p }, "PUT");
      qc.setQueryData(queryKey, v);
      return true;
    } catch (e) {
      say(e.message);
      q.refetch();
      return false;
    }
  }
  return { h, data: q.data, error: error || q.error?.message, patch };
}
export function BundlePanel() {
  const { h, data, error, patch } = useBundles(),
    go = useGo();
  const q = useQuery({ queryKey: ["continue", h.owner], queryFn: () => api("hub/continue") });
  const [name, edit] = useState(""),
    [positions, pick] = useState([]),
    [apps, include] = useState([]),
    [message, say] = useState("");
  const [server, choose] = useState(h.server || ""),
    [comparison, toggle] = useState(true);
  if (!data || h.forge.masked) return <small>{error || "작업 묶음 불러오는 중…"}</small>;
  const all = h.forge.desk?.apps || [],
    drafts = all
      .map((a) => ({
        app: a.id,
        name: a.name,
        shape: JSON.stringify(a.fields),
        ...draftStore(h.owner, a).get(),
      }))
      .filter((v) => v.id);
  const compare = h.bundleCompare;
  const flip = (list, id) => (list.includes(id) ? list.filter((s) => s !== id) : [...list, id]);
  async function save() {
    const saved = drafts
      .filter((v) => apps.includes(v.app))
      .map((v) => ({ app: v.app, shape: v.shape, id: v.id, values: v.values }));
    if (saved.some((v) => Object.values(v.values).some((x) => x.length > 4000)))
      return say("첨부 이미지가 있는 임시 기록을 제외하세요.");
    const point = {
      id: newKey(),
      name,
      positions: (q.data || [])
        .filter((v) => positions.includes(v.device))
        .map((v) => ({ title: v.title, app: v.app, item: v.item, offset: v.offset })),
      drafts: saved,
      comparison: comparison ? compare : null,
      server,
    };
    if (await patch({ points: [point, ...data.points] })) {
      edit("");
      say("현재 작업을 저장했습니다.");
    }
  }
  async function restore(v) {
    const target = v.drafts.map((d) => ({
      draft: d,
      app: all.find((a) => a.id === d.app && JSON.stringify(a.fields) === d.shape),
    }));
    if (target.some((x) => !x.app)) return say("앱이 삭제되었거나 입력 필드가 바뀌어 복원을 중단했습니다.");
    if (
      target.some((x) => draftStore(h.owner, x.app).get()) &&
      !await askUser("선택한 앱의 현재 임시 답변을 교체할까요?")
    )
      return;
    for (const { draft, app } of target)
      if (!draftStore(h.owner, app).save({ id: draft.id, values: draft.values }))
        return say("이 탭의 저장 공간을 확인하세요.");
    h.chooseServer(h.services.some((s) => s.id === v.server) ? v.server : "");
    h.setBundleCompare(v.comparison);
    h.setActiveBundle(v.id);
    say("묶음의 필터·비교 구간과 임시 답변을 복원했습니다.");
    if (v.positions.length) go(v.positions[0]);
    else if (v.comparison) analysis();
    else if (target.length) h.forge.launch(target[0].app.id);
  }
  function analysis() {
    h.forge.setJump({ panel: "운영", section: "변경 전후 성능 요약" });
    h.setPanel("운영");
  }
  return (
    <div className="fg">
      <label>
        작업 묶음 이름
        <input
          maxLength="80"
          value={name}
          onChange={(e) => edit(e.target.value)}
          placeholder="프로젝트 또는 작업"
        />
      </label>
      <Pick label="복원할 서버 필터" items={h.services} value={server} set={choose} empty="모든 서버" />
      {compare ? (
        <label>
          <input type="checkbox" checked={comparison} onChange={(e) => toggle(e.target.checked)} />
          성능 비교 · {compare.when.replace("T", " ")} 전후 {compare.hours}{tr("시간")}
        </label>
      ) : (
        <button onClick={analysis}>운영에서 비교 구간 정하기</button>
      )}
      <small>최근 문서 위치와 이 탭의 임시 답변 중 선택한 항목을 계정에 저장합니다.</small>
      {q.data?.map((v) => (
        <label key={v.device}>
          <input
            type="checkbox"
            checked={positions.includes(v.device)}
            onChange={() => pick(flip(positions, v.device))}
          />
          {appName(v.app)} · {v.title} · {v.offset}
        </label>
      ))}
      {drafts.map((v) => (
        <label key={v.app}>
          <input type="checkbox" checked={apps.includes(v.app)} onChange={() => include(flip(apps, v.app))} />
          {v.name} {tr("· 임시 답변")}
        </label>
      ))}
      <button
        disabled={!name.trim() || (!server && !positions.length && !apps.length && !(comparison && compare))}
        onClick={save}
      >
        현재 작업 묶음 저장
      </button>
      <small role="status">{error || message || q.error?.message}</small>
      {data.points.map((v) => (
        <section className="hz-box" key={v.id}>
          <b>
            {v.name} {v.id === h.activeBundle && "· 복원 중인 작업"}
          </b>
          <small>
            {h.services.find((s) => s.id === v.server)?.name || "전체"} {tr("· 임시 답변")} {v.drafts.length} · 문서{" "}
            {v.positions.length}
          </small>
          <div className="hz-line">
            <button onClick={() => restore(v)}>한 번에 복원</button>
            {v.positions.map((p, i) => (
              <button key={i} onClick={() => go(p)}>
                {p.title || appName(p.app)}
              </button>
            ))}
            {v.comparison && (
              <button
                onClick={() => {
                  h.setBundleCompare(v.comparison);
                  analysis();
                }}
              >
                저장 구간 비교
              </button>
            )}
            <button onClick={() => patch({ points: data.points.filter((p) => p.id !== v.id) })}>
              묶음 삭제
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
export function exampleStep(app, entry) {
  const old = app.rows.find((r) => r.id === entry.id);
  const changes = app.fields
    .filter((f) => simple(f) && (old?.values[f.id] ?? "") !== (entry.values[f.id] ?? ""))
    .map((f) => ({ field: f.id, value: entry.values[f.id] ?? "", parameter: false }));
  return changes.length ? { mode: old ? "change" : "new", original: entry.id, changes } : null;
}
export function Examples({ app, commit, steps, record }) {
  const { data, error, patch } = useBundles(),
    [name, type] = useState(""),
    [selected, pick] = useState(""),
    [msg, say] = useState("");
  if (!data) return <small>{error}</small>;
  const list = data.examples.filter((v) => v.app === app.id),
    current = list.find((v) => v.id === selected) || list[0];
  const shape = JSON.stringify(app.fields);
  async function save() {
    const row = { app: app.id, id: newKey(), name, shape, steps };
    if (await patch({ examples: [row, ...data.examples] })) {
      pick(row.id);
      type("");
      record(null);
      say("절차를 저장했습니다.");
    }
  }
  return (
    <details className="hz-box" open={!!steps || !!selected}>
      <summary>작업 예시로 반복 절차 만들기{steps && " · 기록 중 " + steps.length + "단계"}</summary>
      <div className="fg">
        <small>
          기록을 켜면 이 앱에서 직접 저장한 추가·수정 중 기본 입력 필드만 담습니다. 삭제, 첨부, 계산식, 연결은
          기록하지 않습니다.
        </small>
        {steps ? (
          <>
            <input
              value={name}
              placeholder="절차 이름"
              maxLength={80}
              onChange={(e) => type(e.target.value)}
            />
            {steps.map((s, i) => (
              <section key={i}>
                <b>
                  {i + 1} · {s.mode === "new" ? "추가" : "수정"}
                </b>
                {s.changes.map((c) => (
                  <label key={c.field}>
                    <input
                      type="checkbox"
                      checked={c.parameter}
                      onChange={() =>
                        record(
                          steps.map((v) =>
                            v !== s
                              ? v
                              : {
                                  ...v,
                                  changes: v.changes.map((r) =>
                                    r !== c ? r : { ...r, parameter: !r.parameter },
                                  ),
                                },
                          ),
                        )
                      }
                    />
                    {app.fields.find((f) => f.id === c.field)?.name} · {c.value || "비움"} · 매번 입력
                  </label>
                ))}
              </section>
            ))}
            <button disabled={!name.trim() || !steps.length} onClick={save}>
              반복 절차 저장
            </button>
            <button onClick={() => record(null)}>기록 취소</button>
          </>
        ) : (
          <button onClick={() => record([])}>실행 예시 기록 시작</button>
        )}
        <small role="status">{error || msg}</small>
        {current && !steps && (
          <>
            <Pick label="저장된 절차" items={list} value={current.id} set={pick} />
            {shape === current.shape ? (
              <Replay key={current.id} app={app} example={current} commit={commit} />
            ) : (
              <small>앱 구조가 바뀌어 재실행할 수 없습니다.</small>
            )}
            <button onClick={() => patch({ examples: data.examples.filter((v) => v.id !== current.id) })}>
              절차 삭제
            </button>
          </>
        )}
      </div>
    </details>
  );
}
function Replay({ example, app, commit }) {
  const [params, set] = useState({}),
    [targets, link] = useState({}),
    [preview, show] = useState(null),
    [msg, say] = useState("");
  const originals = [
    ...new Set(
      example.steps
        .filter(
          (s) =>
            s.mode === "change" && !example.steps.some((r) => r.original === s.original && r.mode === "new"),
        )
        .map((s) => s.original),
    ),
  ];
  function trial() {
    const ids = new Map(Object.entries(targets)),
      lines = [];
    let rows = app.rows.slice();
    show(null);
    for (const [i, s] of example.steps.entries()) {
      if (s.mode === "new") ids.set(s.original, newKey());
      const id = ids.get(s.original),
        existing = rows.find((r) => r.id === id);
      if (!id || (!existing && s.mode === "change")) return say("바꿀 대상 기록을 선택하세요.");
      const values = { ...existing?.values };
      for (const c of s.changes) {
        const key = i + "-" + c.field;
        if (c.parameter && !Object.hasOwn(params, key)) return say("매번 입력할 값을 확인하세요.");
        const v = c.parameter ? params[key] || "" : c.value;
        lines.push(
          i +
            1 +
            ". " +
            (existing ? recordName(existing, app) : "새 항목") +
            " · " +
            app.fields.find((f) => f.id === c.field)?.name +
            " · " +
            (values[c.field] || "비어 있음") +
            " → " +
            (v || "비움"),
        );
        values[c.field] = v;
      }
      const row = cleaned(app, { id, values });
      if (errors(app, row)) return say(i + 1 + "단계의 필수값과 형식을 확인하세요.");
      rows = existing ? rows.map((r) => (r === existing ? row : r)) : [row, ...rows];
    }
    say("시험 결과 · 아직 저장하지 않았습니다.");
    show({ rows, lines, before: app.rows });
  }
  return (
    <div className="fg" onChange={() => show(null)}>
      {originals.map((v, i) => (
        <Pick
          key={v}
          label={"수정 대상 " + (i + 1)}
          items={app.rows.map((r) => ({ id: r.id, name: recordName(r, app) }))}
          empty="다른 항목 선택"
          value={targets[v] || ""}
          set={(id) => link({ ...targets, [v]: id })}
        />
      ))}
      {example.steps.flatMap((v, i) =>
        v.changes
          .filter((c) => c.parameter)
          .map((c) => {
            const key = i + "-" + c.field;
            return (
              <label key={key}>
                {i + 1}단계 · {app.fields.find((f) => f.id === c.field)?.name}
                <input
                  maxLength={4000}
                  value={params[key] || ""}
                  onChange={(e) => set({ ...params, [key]: e.target.value })}
                />
              </label>
            );
          }),
      )}
      <button onClick={trial}>저장 없이 시험</button>
      <small role="status">{msg}</small>
      {preview && (
        <>
          {preview.lines.map((v, i) => (
            <p key={i}>{v}</p>
          ))}
          <button
            disabled={preview.before !== app.rows}
            onClick={async () => {
              if (await commit({ ...app, rows: preview.rows })) {
                show(null);
                say("시험한 변경을 저장했습니다.");
              }
            }}
          >
            확인한 내용 적용
          </button>
        </>
      )}
    </div>
  );
}
