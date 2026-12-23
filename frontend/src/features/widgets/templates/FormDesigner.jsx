import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { Pick } from "../../dock/panels/Shared";
import { simple, shown, invalidValue } from "./forms";
import { newKey, values, recordName } from "../../studio/core";
import { useCenter } from "../../dock/center/useHub";
export function Condition({ fields, f, patch }) {
  const options = fields.slice(0, fields.indexOf(f)).filter(simple);
  if (!options.length && !f.when) return null;
  return (
    <>
      <Pick
        label={f.name + " 표시 조건"}
        items={options}
        value={f.when || ""}
        set={(when) => patch({ when: when || null, equals: "" })}
        empty="항상 표시"
      />
      {f.when && (
        <input
          aria-label={f.name + " 기준 답변"}
          maxLength={200}
          placeholder="이 답변일 때 표시 · 체크는 1"
          value={f.equals || ""}
          onChange={(e) => patch({ equals: e.target.value })}
        />
      )}
    </>
  );
}
export function Preview({ app, draft, preview, merge, set }) {
  const [filter, find] = useState("");
  const texts = app.fields.filter((f) => f.type === "text");
  if (!app.rows.length) return null;
  const { issues, affected, examples } = preview;
  const items = issues.filter((it) => !filter || (it.i + 1 + " " + it.f.name).includes(filter));
  return (
    <div className="fg">
      <strong>저장 전 확인 · {app.rows.length}{tr("행")}</strong>
      <small>저장 직전 버전은 내 앱의 복원 목록에 보관합니다.</small>
      {texts.length > 1 && (
        <div className="hc-row">
          <Pick
            label="합칠 원본 열"
            items={texts}
            value={merge.from}
            set={(from) => set({ ...merge, from, to: "" })}
            empty="합치지 않음"
          />
          {merge.from && (
            <>
              <Pick
                label="뒤에 붙일 대상"
                items={draft.fields.filter((f) => f.type === "text" && f.id !== merge.from)}
                value={merge.to}
                set={(to) => set({ ...merge, to })}
                empty="대상 선택"
              />
              <input
                aria-label="열 구분자"
                value={merge.sep}
                maxLength={12}
                onChange={(e) => set({ ...merge, sep: e.target.value })}
              />
              <small>원본 열을 삭제해도 저장 전 값을 합칩니다.</small>
            </>
          )}
        </div>
      )}
      {affected.length > 0 && <small>영향받는 식 · {affected.join(" · ")}</small>}
      {examples.map(([n, k, v], i) => (
        <small key={i}>
          {n}{tr("행 ·")} {k} → {v}
        </small>
      ))}
      {!!issues.length && (
        <>
          <strong role="alert">변환 불가 {issues.length}건 · 기존 값을 확인하세요</strong>
          <input placeholder="행 번호 또는 열 이름" value={filter} onChange={(e) => find(e.target.value)} />
          <div style={{ maxHeight: 155, overflow: "auto" }}>
            {items.map(({ i, f, reason }) => (
              <p key={i + f.id}>
                {i + 1}{tr("행 ·")} {f.name} · {reason} · {app.rows[i].values[f.id]?.slice(0, 60)}
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
export function EditableFields({ app, entry, all, set, Cell }) {
  const visible = shown(app.fields, entry.values);
  return (
    <div className="fg-pair">
      {values(app, entry, all)
        .filter((c) => visible.has(c.f.id))
        .map(({ f, label }) => {
          const issue = invalidValue(f, entry.values[f.id]);
          return (
            <label key={f.id} style={f.wide ? { gridColumn: "1/-1" } : {}}>
              {f.name}
              {f.required ? " *" : ""}
              {f.hint && <small>{f.hint}</small>}
              <Cell
                f={f}
                label={label}
                value={entry.values[f.id] || ""}
                all={all}
                set={(value) => set((r) => ({ ...r, values: { ...r.values, [f.id]: value } }))}
              />
              {issue && <small style={{ color: "var(--peach)" }}>{issue}</small>}
            </label>
          );
        })}
    </div>
  );
}
export function cleaned(app, entry) {
  const visible = shown(app.fields, entry.values);
  return {
    ...entry,
    values: Object.fromEntries(
      app.fields
        .filter((f) => (!f.when || visible.has(f.id)) && entry.values[f.id] != null)
        .map((f) => [f.id, entry.values[f.id]]),
    ),
  };
}
export function errors(app, entry) {
  const visible = shown(app.fields, entry.values);
  return app.fields.some((f) => visible.has(f.id) && invalidValue(f, entry.values[f.id]));
}
export function Related({ app, entry, all, Cell }) {
  const h = useCenter(),
    [target, open] = useState(null),
    [row, set] = useState(null);
  const inbound = all.flatMap((a) =>
    a.fields
      .filter((f) => f.type === "link" && f.option === app.id)
      .map((f) => ({ a, f, rows: a.rows.filter((r) => r.values[f.id] === entry.id) })),
  );
  const outbound = app.fields
    .filter((f) => f.type === "link")
    .map((f) => {
      const a = all.find((v) => v.id === f.option);
      return { a, f, row: a?.rows.find((r) => r.id === entry.values[f.id]) };
    })
    .filter((x) => x.row);
  if (!inbound.length && !outbound.length) return null;
  const inspect = (a, r) => {
    open(a.id);
    set(r);
  };
  const a = all.find((i) => i.id === target);
  const save = async () => {
    const item = cleaned(a, row);
    const rows = a.rows.some((v) => v.id === row.id)
      ? a.rows.map((v) => (v.id === row.id ? item : v))
      : [item, ...a.rows];
    if (await h.forge.save({ apps: all.map((v) => (v.id === a.id ? { ...a, rows } : v)) })) open(null);
  };
  return (
    <details>
      <summary>연결된 기록 · {outbound.length + inbound.reduce((n, x) => n + x.rows.length, 0)}{tr("건")}</summary>
      {outbound.map(({ a, f, row }) => (
        <button key={f.id} onClick={() => inspect(a, row)}>
          {a.name} · {recordName(row, a)}
        </button>
      ))}
      {inbound.map(({ a, f, rows }) => (
        <div className="hc-row" key={a.id + "-" + f.id}>
          <b>
            {a.name} · {f.name}
          </b>
          {rows.map((r) => (
            <button key={r.id} onClick={() => inspect(a, r)}>
              {recordName(r, a)}
            </button>
          ))}
          <button onClick={() => inspect(a, { id: newKey(), values: { [f.id]: entry.id } })}>
            {a.name} {tr("연결 추가")}
          </button>
        </div>
      ))}
      {a && (
        <div className="fg">
          <b>{a.name}</b>
          <EditableFields app={a} entry={row} all={all} set={set} Cell={Cell} />
          <div className="hc-row">
            <button onClick={() => open(null)}>{tr("돌아가기")}</button>
            <button disabled={errors(a, row)} onClick={save}>
              연결 기록 저장
            </button>
          </div>
        </div>
      )}
    </details>
  );
}
export function draftStore(owner, app) {
  const key = "dock:entry:" + JSON.stringify([owner, app.id]);
  return {
    get() {
      try {
        const item = JSON.parse(sessionStorage.getItem(key));
        return item?.shape === JSON.stringify(app.fields) ? item.entry : null;
      } catch {
        return null;
      }
    },
    save(entry) {
      try {
        sessionStorage.setItem(key, JSON.stringify({ shape: JSON.stringify(app.fields), entry }));
        return true;
      } catch {
        return false;
      }
    },
    clear() {
      try {
        sessionStorage.removeItem(key);
      } catch {
        /* storage is unavailable */
      }
    },
  };
}
