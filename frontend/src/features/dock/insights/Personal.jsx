import {DateField, FormInput} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import {matchBill} from "../activity/logic"
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter } from "../center/useHub";
import { useOps } from "../center/Desk";
import { Pick } from "../panels/Shared";
import { fmt } from "../../bookmarks/tools/History";
import { newKey } from "../../studio/core";
import { api } from "../../../shared/lib/api";
import { shift } from "../../apps/math";
import { plan, receipt, renewals, delivery } from "./planning";

export function useDocument(name) {
  const h = useCenter(),
    cache = useQueryClient(),
    key = ["workspace", h.owner, name],
    path = "workspace/" + name;
  const q = useQuery({ queryKey: key, queryFn: () => api(path) });
  const [message, say] = useState(""),
    [busy, lock] = useState(false);
  async function save(records, label) {
    if (!q.data || busy) return false;
    lock(true);
    say("");
    try {
      const next = await api(path, {
        method: "PUT",
        body: JSON.stringify({ revision: q.data.revision, records }),
      });
      cache.setQueryData(key, next);
      cache.invalidateQueries({queryKey:["monthly-forecast",h.owner]})
      for (const prefix of ["orbit", "forge-index", "dock-records", "workspace-index"])
        cache.invalidateQueries({ queryKey: [prefix, h.owner] });
      say(label);
      return true;
    } catch (e) {
      say(e.message);
      q.refetch();
      return false;
    } finally {
      lock(false);
    }
  }
  return {
    rows: q.data?.records || [],
    busy: busy || !q.data,
    message: message || q.error?.message,
    save,
    say,
  };
}
export function Replan() {
  const h = useCenter(),
    calendar = useDocument("calendar");
  const [opt, set] = useState({ start: "09:00", end: "18:00", days: 7, minutes: 30, weekdays: true }),
    [skip, omit] = useState([]);
  const update = (patch) => set({ ...opt, ...patch });
  const { selected, skipped } = plan(h.today.tasks, calendar.rows, h.desk.prefs, {
    day: h.date,
    now: h.clockTime,
    ...opt,
  });
  const picked = selected.filter((v) => !skip.includes(v.task.id));
  return (
    <div className="dk-body">
      <small>
        중요한 일과 마감이 가까운 일부터 배치합니다. 기존 일정은 유지하고 선행 작업이 남은 일은 건너뜁니다.
      </small>
      <div className="or-pair">
        {["start", "end"].map((key) => (
          <label key={key}>
            {key === "start" ? "업무 시작" : "업무 종료"}
            <DateField
              type="time"
              value={opt[key]}
              onChange={(e) => {
                if (e.target.value) update({ [key]: e.target.value });
              }}
            />
          </label>
        ))}
        <Pick
          label="계획 기간"
          value={opt.days}
          set={(n) => update({ days: +n })}
          items={[1, 3, 7, 14, 30].map((id) => ({ id, name: id + "일" }))}
        />
        <Pick
          label="한 작업 시간"
          value={opt.minutes}
          set={(n) => update({ minutes: +n })}
          items={[15, 30, 45, 60, 90, 120].map((id) => ({ id, name: id + "분" }))}
        />
      </div>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={opt.weekdays}
          onChange={(e) => update({ weekdays: e.target.checked })}
        />
        주말 제외
      </label>
      {selected.map(({ event: e, task, late }) => (
        <label key={task.id} className="checkbox-label">
          <input
            type="checkbox"
            checked={!skip.includes(task.id)}
            onChange={(ev) =>
              omit(ev.target.checked ? skip.filter((id) => id !== task.id) : [...skip, task.id])
            }
          />
          {e.day.slice(5)} {e.time} · {e.title}
          {late ? " · 마감 이후" : ""}
        </label>
      ))}
      {!selected.length && <small>배치할 작업이나 빈 시간이 없습니다.</small>}
      {skipped.length > 0 && (
        <details>
          <summary>제외한 작업 {skipped.length}{tr("개")}</summary>
          {skipped.map(([t, why]) => (
            <p key={t.id}>
              {t.name} · {why}
            </p>
          ))}
        </details>
      )}
      <button
        disabled={calendar.busy || !picked.length}
        onClick={() =>
          calendar.save(
            [...calendar.rows, ...picked.map((v) => ({ ...v.event, id: newKey() }))],
            picked.length + "개를 캘린더에 추가했습니다.",
          )
        }
      >
        {tr("선택한")} {picked.length}개 일정 추가
      </button>
      <small role="status">{calendar.message}</small>
    </div>
  );
}

export function Receipt() {
  const h = useCenter(),
    doc = useDocument("ledger"),
    [busy, set] = useState(false),
    [raw, read] = useState(""),
    [item, edit] = useState(() => receipt("", h.date));
  const file = async (f) => {
    if (!f) return;
    set(true);
    doc.say("");
    try {
      const { text } = await api("hub/forge/read/ocr", {
        method: "POST",
        body: f,
        headers: { "Content-Type": "application/octet-stream" },
      });
      read(text);
      edit(receipt(text, h.date));
      doc.say(text ? "인식한 상호, 날짜, 합계를 확인하세요." : "인식한 문자가 없습니다.");
    } catch (e) {
      doc.say(e.message);
    } finally {
      set(false);
    }
  };
  const duplicate = doc.rows.some(
    (v) => v.title === item.title && v.day === item.day && v.amount === item.amount,
  );
  return (
    <form
      className="dk-body"
      onSubmit={async (e) => {
        e.preventDefault();
        if (duplicate && !await askUser("같은 지출이 있습니다. 한 번 더 등록할까요?")) return;
        if (await doc.save([{ ...item, id: newKey() }, ...doc.rows], "가계부에 지출을 기록했습니다.")) {
          read("");
          edit(receipt("", h.date));
        }
      }}
    >
      <label>
        영수증 이미지 또는 PDF 첫 페이지
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          disabled={busy}
          onChange={(e) => {
            file(e.target.files[0]);
            e.target.value = "";
          }}
        />
      </label>
      <small>독 서버에서 인식합니다. 원본 파일과 인식한 전문은 가계부에 저장하지 않습니다.</small>
      <label>
        영수증 내용
        <textarea
          rows="4"
          value={raw}
          placeholder="인식할 영수증 내용을 붙여 넣을 수도 있습니다."
          onChange={(e) => read(e.target.value)}
        />
      </label>
      <button type="button" disabled={!raw || busy} onClick={() => edit(receipt(raw, h.date))}>
        내용에서 합계 읽기
      </button>
      <div className="or-pair">
        {Object.entries({ title: "상호명", day: "결제일", category: "지출 분류", amount: "합계 (원)" }).map(
          ([k, label]) => (
            <label key={k}>
              {label}
              <FormInput
                required
                maxLength={200}
                type={k === "day" ? "date" : k === "amount" ? "number" : "text"}
                min={k === "amount" ? 1 : undefined}
                value={item[k]}
                onChange={(e) => edit({ ...item, [k]: k === "amount" ? +e.target.value : e.target.value })}
              />
            </label>
          ),
        )}
      </div>
      {duplicate && <small>같은 날짜와 상호, 금액의 기록이 있습니다.</small>}
      <button disabled={busy || doc.busy}>{busy ? "영수증 인식 중…" : "가계부에 지출 추가"}</button>
      <small role="status">{doc.message}</small>
    </form>
  );
}

function Bills({ doc, compact }) {
  const h = useCenter(),
    day = h.date,
    items = renewals(doc.rows, day);
  const monthly = items.reduce((n, r) => n + r.monthly, 0);
  const coming = items.filter((v) => v.next < shift(day, 30));
  return (
    <>
      <strong>월 환산 {fmt(Math.round(monthly))}{tr("원")}</strong>
      <small>
        다음 30일 · {coming.length}{tr("건 ·")} {fmt(coming.reduce((n, v) => n + v.amount, 0))}{tr("원")}
      </small>
      {items.slice(0, compact ? 2 : 1000).map((v) => (
        <small key={v.id}>
          {v.next.slice(5)} · {v.title} · {fmt(v.amount)}{tr("원")}
        </small>
      ))}
    </>
  );
}
export function Payments() {
  const h = useCenter(),
    doc = useDocument("subscriptions"),
    ledger = useDocument("ledger");
  const list = renewals(doc.rows, h.date);
  const [selected, pick] = useState("");
  const row = doc.rows.find((r) => r.id === selected);
  const info = list.find((r) => r.id === selected);
  const save = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const v = Object.fromEntries(new FormData(form));
    v.amount = +v.amount;
    if (
      await doc.save(
        row
          ? doc.rows.map((r) => (r === row ? { ...r, ...v } : r))
          : [...doc.rows, { ...v, id: newKey(), paused: false }],
        "정기결제를 저장했습니다.",
      )
    ) {
      pick("");
      form.reset();
    }
  };
  return (
    <div className="dk-body">
      <Bills doc={doc} />
      <Pick label="정기결제 관리" value={selected} items={doc.rows} set={pick} empty="새 정기결제" />
      <form key={selected} className="dk-body" onSubmit={save}>
        <div className="or-pair">
          <label>
            구독명
            <input required name="title" maxLength={200} defaultValue={row?.title} />
          </label>
          <label>
            결제 금액
            <input required name="amount" type="number" min="0" defaultValue={row?.amount} />
          </label>
          <label>
            첫 결제일
            <DateField type="date" required name="first" defaultValue={row?.first || h.date} />
          </label>
          <label>
            주기
            <select name="cycle" defaultValue={row?.cycle}>
              <option>월간</option>
              <option>연간</option>
            </select>
          </label>
        </div>
        <div className="dk-row">
          <button disabled={doc.busy}>정기결제 저장</button>
          {row && (
            <>
              <button
                type="button"
                onClick={() =>
                  doc.save(
                    doc.rows.map((r) => (r === row ? { ...r, paused: !r.paused } : r)),
                    "상태를 변경했습니다.",
                  )
                }
              >
                {row.paused ? "재개" : "일시 중지"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (
                    await askUser("이 정기결제를 삭제할까요?") &&
                    (await doc.save(
                      doc.rows.filter((r) => r !== row),
                      "삭제했습니다.",
                    ))
                  )
                    pick("");
                }}
              >
                {tr("삭제")}
              </button>
            </>
          )}
        </div>
      </form>
      {info && (
        <button
          disabled={
            ledger.busy ||
            matchBill(info,ledger.rows).some(v=>v.amount===info.amount)
          }
          onClick={() =>
            ledger.save(
              [
                {
                  id: newKey(),
                  day: info.next,
                  category: "구독",
                  title: info.title,
                  kind: "지출",
                  amount: info.amount,
                },
                ...ledger.rows,
              ],
              "지출을 추가했습니다.",
            )
          }
        >
          {info.next} 결제 가계부에 기록
        </button>
      )}
      <small>
        {doc.message} {ledger.message}
      </small>
    </div>
  );
}

function Shipments({ compact = false }) {
  const h = useCenter(),
    ops = useOps(),
    d = h.desk;
  const [key, set] = useState(""),
    [filter, view] = useState(false);
  const parcels = Object.entries(d.prefs.parcels)
    .map(([id, p]) => ({ id, ...delivery(p, ops.data) }))
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.eta || "9999").localeCompare(b.eta || "9999"));
  const row = d.prefs.parcels[key];
  const items = parcels.filter((r) => !r.done || (!compact && filter));
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget,
      p = Object.fromEntries(new FormData(form));
    p.server = p.server || null;
    if (await d.put("parcels", key || newKey(), p)) {
      set("");
      form.reset();
    }
  };
  return (
    <>
      {compact ? (
        <strong>배송 대기 {items.length}{tr("건")}</strong>
      ) : (
        <label className="checkbox-label">
          <input type="checkbox" checked={filter} onChange={(e) => view(e.target.checked)} />
          배송 완료 포함
        </label>
      )}
      {items.slice(0, compact ? 3 : 100).map((p) =>
        compact ? (
          <small key={p.id}>
            {p.name} · {p.carrier} · {p.status} {p.eta?.slice(5)}
          </small>
        ) : (
          <article key={p.id} className="or-item">
            <b>
              {p.name} · {p.status}
            </b>
            <span>
              {p.carrier} · {p.number} {p.eta && " · 도착 예정 " + p.eta}
            </span>
            <small>{p.live ? "연동된 센서" : p.server ? "센서 값 없음 · 수동 상태 표시" : "직접 관리"}</small>
            <div className="dk-row">
              <button onClick={() => set(p.id)}>배송 정보 수정</button>
              {p.url && (
                <a href={p.url} target="_blank" rel="noopener noreferrer">
                  운송장 조회 ↗
                </a>
              )}
              <button onClick={async () => await askUser("배송 기록을 삭제할까요?") && d.put("parcels", p.id, null)}>
                {tr("삭제")}
              </button>
            </div>
          </article>
        ),
      )}
      {!compact && (
        <form key={key} className="dk-body" onSubmit={submit}>
          <div className="or-pair">
            {Object.entries({
              name: "물품명",
              carrier: "배송사",
              number: "운송장 번호",
              eta: "도착 예정일",
              url: "배송 조회 주소 (HTTPS)",
            }).map(([k, v]) => (
              <label key={k}>
                {v}
                <FormInput
                  name={k}
                  required={["name", "number"].includes(k)}
                  defaultValue={row?.[k]}
                  type={k === "eta" ? "date" : k === "url" ? "url" : "text"}
                  maxLength={k === "url" ? 512 : k === "carrier" ? 50 : 80}
                />
              </label>
            ))}
            <label>
              배송 상태
              <select name="status" defaultValue={row?.status}>
                {["접수", "이동 중", "배송 중", "배송 완료", "지연"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          <details>
            <summary>배송 센서 연동</summary>
            <small>
              Home Assistant 배송 센서 등 기존 서비스에서 상태와 도착일을 가져옵니다. 송장 번호를 외부로
              전송하지 않습니다.
            </small>
            <label>
              {tr("연결")}
              <select name="server" defaultValue={row?.server || ""}>
                <option value="">수동 관리</option>
                {h.services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="or-pair">
              <label>
                상태 필드
                <input name="metric" defaultValue={row?.metric || "value"} />
              </label>
              <label>
                예정일 필드
                <input name="eta_metric" defaultValue={row?.eta_metric || ""} />
              </label>
            </div>
          </details>
          <div className="dk-row">
            <button disabled={d.saving}>{row ? "배송 정보 저장" : "배송 등록"}</button>
            {row && (
              <button type="button" onClick={() => set("")}>
                {tr("취소")}
              </button>
            )}
          </div>
        </form>
      )}
    </>
  );
}
export function Parcels() {
  return (
    <div className="dk-body">
      <Shipments />
    </div>
  );
}
export function ParcelTile() {
  return <Shipments compact />;
}
export function BillTile() {
  const doc = useDocument("subscriptions");
  return <Bills compact doc={doc} />;
}
