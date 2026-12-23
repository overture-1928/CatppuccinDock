import {FormInput} from "../../../shared/ui/DateField";
import { useState } from "react";
import { Pencil, Trash2, Plus, Check, X } from "lucide-react";
import { uid } from "../kit";
import { useBook } from "./book";
import "./records.css";
export function Book({ h, name, children }) {
  const book = useBook(h.owner, h.ready, h.perform, name);
  if (!book.data)
    return book.error ? (
      <button onClick={() => book.retry()}>다시 불러오기</button>
    ) : (
      <small>자료를 여는 중…</small>
    );
  return children(book);
}
export const choices = (list) => list.map((r) => [r.id, r.name]);
export const label = (list, id) => list.find((v) => v.id === id)?.name || "—";
export function Choice({ name, value, onChange, list, empty = "선택하세요" }) {
  return (
    <label>
      {name}
      <select aria-label={name} value={value} onChange={(e) => onChange(e.target.value)}>
        {empty && <option value="">{empty}</option>}
        {list.map((x) => (
          <option key={x[0]} value={x[0]}>
            {x[1]}
          </option>
        ))}
      </select>
    </label>
  );
}
export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export const field = (name, type = "text", optional = false, init = "") => ({ name, type, optional, init });
export const num = (name, init = 0) => field(name, "number", false, init);
export const pick = (name, opts) =>
  field(
    name,
    opts.split("|").map((x) => [x, x]),
  );
export const opt = (name, type) => field(name, type, true);
export function Records({
  book,
  group,
  title,
  fields = {},
  children,
  seed = {},
  note = "메모",
  rows,
  after,
  canAdd = true,
  editExtra,
  validate,
}) {
  const all = book.data[group],
    visible = rows || all;
  const [draft, set] = useState(null),
    [pending, busy] = useState(false),
    [confirm, ask] = useState(""),
    [error, warn] = useState(""),
    [limit, more] = useState(18);
  const schema = {
    name: field(title + " 이름"),
    ...fields,
    ...(note ? { note: opt(note, "textarea") } : {}),
  };
  function open(item) {
    warn("");
    ask("");
    set(
      item || {
        id: uid(),
        ...Object.fromEntries(
          Object.entries(schema).map(([k, f]) => [
            k,
            f.init !== "" ? f.init : Array.isArray(f.type) && !f.optional ? f.type[0]?.[0] || "" : f.init,
          ]),
        ),
        ...seed,
      },
    );
  }
  const change = (k, v) => set((old) => ({ ...old, [k]: v }));
  async function commit(remove) {
    if (pending) return;
    const msg = remove ? null : validate?.(draft);
    if (msg) {
      warn(msg);
      return;
    }
    busy(true);
    warn("");
    try {
      const next = remove
        ? all.filter((v) => v.id !== remove)
        : all.some((v) => v.id === draft.id)
          ? all.map((v) => (v.id === draft.id ? draft : v))
          : [...all, draft];
      if (await book.save({ [group]: next })) {
        ask("");
        set(null);
        after?.(remove ? null : draft);
      } else warn("입력값과 다른 항목의 연결을 확인하세요.");
    } finally {
      busy(false);
    }
  }
  return (
    <div className="wa-list">
      <header>
        <strong>
          {title} <small>{visible.length}</small>
        </strong>
        {canAdd && (
          <button type="button" onClick={() => open()} disabled={!!draft}>
            <Plus size={14} />
            {title} 추가
          </button>
        )}
      </header>
      {draft && (
        <form
          className="wa-grid"
          onSubmit={(e) => {
            e.preventDefault();
            commit();
          }}
        >
          {Object.entries(schema).map(([k, { name, type, optional }]) => {
            const props = {
              value: draft[k] ?? "",
              required: !optional,
              "aria-label": name,
              onChange: (e) =>
                change(
                  k,
                  type === "number" && e.target.value !== "" ? Number(e.target.value) : e.target.value,
                ),
            };
            return (
              <label key={k} className={type === "textarea" ? "wa-wide" : ""}>
                {name}
                {Array.isArray(type) ? (
                  <select {...props}>
                    <option value="">{optional ? "연결 안 함" : "선택하세요"}</option>
                    {type
                      .filter(([id]) => k !== "needs" || id !== draft.id)
                      .map(([id, v]) => (
                        <option key={id} value={id}>
                          {v}
                        </option>
                      ))}
                  </select>
                ) : type === "textarea" ? (
                  <textarea {...props} rows={3} maxLength={800} />
                ) : (
                  <FormInput
                    {...props}
                    type={type}
                    min={type === "number" ? (k === "lat" ? -90 : k === "lon" ? -180 : 0) : undefined}
                    step={type === "number" ? "any" : undefined}
                    maxLength={k === "name" ? 80 : 180}
                  />
                )}
              </label>
            );
          })}
          {editExtra?.(draft, change)}
          <div className="wf-row wa-wide">
            <button disabled={pending}>
              <Check size={14} />
              {title} 저장
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                set(null);
                warn("");
              }}
            >
              취소
            </button>
          </div>
        </form>
      )}
      {error && <small role="alert">{error}</small>}
      {visible.slice(0, limit).map((item) => (
        <article key={item.id}>
          <div>
            <b>{item.name}</b>
            {children?.(item, (change) =>
              book.save({ [group]: all.map((v) => (v.id === item.id ? { ...item, ...change } : v)) }),
            )}
            {note && item.note && <small>{item.note}</small>}
          </div>
          {confirm === item.id ? (
            <div className="wf-row">
              <button disabled={pending} onClick={() => commit(item.id)}>
                삭제 확인
              </button>
              <button aria-label="삭제 취소" onClick={() => ask("")}>
                <X size={14} />
              </button>
            </div>
          ) : (
            <div className="wf-row">
              <button aria-label={item.name + " 수정"} disabled={!!draft} onClick={() => open(item)}>
                <Pencil size={14} />
              </button>
              <button aria-label={item.name + " 삭제"} disabled={!!draft} onClick={() => ask(item.id)}>
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </article>
      ))}
      {visible.length > limit && (
        <button onClick={() => more(limit + 36)}>더 보기 · {visible.length - limit}</button>
      )}
    </div>
  );
}
