import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { api } from "../../../shared/lib/api";
import { fmt } from "../../bookmarks/tools/History";

function useReport(h) {
  return useQuery({
    queryKey: ["monthly-forecast", h.owner, h.date, h.desk.prefs.revision],
    queryFn: () => api("hub/orbit/briefing"),
    refetchInterval: 120000,
  });
}
const kinds = {
  bills: "정기결제 예정",
  budget: "예산 소진",
  warranty: "보증 만료",
  stock: "재고 부족",
  parcels: "배송 변경과 도착 예정",
};
const jump = (h, panel, section) => {
  h.forge.setJump({ panel, section });
  h.setPanel(panel);
};

export function ForecastTile() {
  const h = useCenter(),
    q = useReport(h);
  if (h.forge.masked) return <small>개인 기록 가림</small>;
  if (!q.data) return <small>{q.isError ? "전망을 가져올 수 없습니다." : "계산 중…"}</small>;
  return (
    <>
      <strong>월말 예상 잔액 {fmt(q.data.available)}{tr("원")}</strong>
      <small>남은 지출 {fmt(q.data.pending)}{tr("원")}</small>
      <small>확인할 항목 {q.data.events.length}{tr("건")}</small>
    </>
  );
}
export function Briefing() {
  const h = useCenter(),
    d = h.desk,
    q = useReport(h),
    r = q.data;
  const [v, set] = useState(d.prefs.briefing),
    [message, say] = useState("");
  if (h.forge.masked) return <small>개인 자료 가리기를 해제하면 볼 수 있습니다.</small>;
  return (
    <div className="dk-body">
      <div className="dk-row">
        <b>{h.date.slice(0, 7)} 지출 전망</b>
        <button disabled={q.isFetching} onClick={() => q.refetch()}>
          다시 계산
        </button>
      </div>
      {q.error && <small role="alert">{q.error.message}</small>}
      {r && (
        <>
          <div className="or-pair or-forecast">
            {[
              ["월 수입", r.income],
              ["누적 지출", r.spent],
              ["남은 지출", r.pending],
              ["월말 예상 잔액", r.available],
            ].map(([k, n]) => (
              <article className="or-item" key={k}>
                <small>{k}</small>
                <b>{fmt(n)}{tr("원")}</b>
              </article>
            ))}
          </div>
          <small>
            이번 달 가계부 수입에서 기록된 지출과 아직 기록하지 않은 정기결제를 뺍니다. 결제일, 이름과 금액이
            일치하면 한 번만 셉니다.
          </small>
          {r.levels.map((g) => (
            <div className="dk-row" key={g.name}>
              <span>
                {g.name || "미분류"} · {fmt(g.total)} / {fmt(g.limit)}{tr("원")}
              </span>
              <progress aria-label={g.name + " 소진율"} max={100} value={Math.min(100, g.percent)} />
              <b>{fmt(g.percent)}%</b>
            </div>
          ))}
          <details>
            <summary>앞으로 31일간 미기록 결제 {r.future.length}{tr("건")}</summary>
            {r.future.map((b) => (
              <p key={b.id}>
                {b.day} · {b.title} · {fmt(b.amount)}{tr("원")}
              </p>
            ))}
          </details>
          <div className="dk-row">
            <button onClick={() => jump(h, "자료", "구독과 정기결제")}>정기결제 관리</button>
            <button onClick={() => jump(h, "자료", "영수증 인식과 가계부")}>영수증 입력</button>
            <button onClick={() => jump(h, "자료", "택배 배송 관리")}>배송 관리</button>
          </div>
          <b>확인할 항목 {r.events.length}{tr("건")}</b>
          {r.events.slice(0, 12).map((event) => (
            <small key={event.id}>{event.label}</small>
          ))}
          {r.events.length > 12 && (
            <details>
              <summary>{tr("나머지")} {r.events.length - 12}{tr("건")}</summary>
              {r.events.slice(12).map((e) => (
                <p key={e.id}>{e.label}</p>
              ))}
            </details>
          )}
        </>
      )}
      <form
        className="dk-body"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await d.save({ briefing: v })) {
            say("생활 알림을 저장했습니다.");
            q.refetch();
          }
        }}
      >
        <b>알림 센터에서 받을 항목</b>
        <div className="or-pair">
          {Object.entries(kinds).map(([key, label]) => (
            <label key={key} className="checkbox-label">
              <input
                type="checkbox"
                checked={v.kinds.includes(key)}
                onChange={(e) =>
                  set({
                    ...v,
                    kinds: e.target.checked ? [...v.kinds, key] : v.kinds.filter((k) => k !== key),
                  })
                }
              />
              {label}
            </label>
          ))}
        </div>
        <div className="or-pair">
          <label>
            며칠 전부터
            <input
              type="number"
              min="0"
              max="31"
              required
              value={v.days}
              onChange={(e) => set({ ...v, days: Number(e.target.value) })}
            />
          </label>
          <label>
            예산 주의 (%)
            <input
              type="number"
              min="1"
              max="100"
              required
              value={v.threshold}
              onChange={(e) => set({ ...v, threshold: Number(e.target.value) })}
            />
          </label>
          <label>
            매일 알림 시작
            <DateField
              type="time"
              required
              value={v.after}
              onChange={(e) => set({ ...v, after: e.target.value })}
            />
          </label>
        </div>
        <small>포털 시간대 기준으로 새 항목만 알립니다. 모든 선택을 해제하면 알림이 중지됩니다.</small>
        <button disabled={d.saving}>생활 알림 저장</button>
        <small role="status">{message}</small>
      </form>
    </div>
  );
}
