import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { usePages } from "../../workspace/knowledge/Knowledge";
import { useGo } from "../center/Bridge";
import { useKnowledge, nodeName } from "../insights/GraphPaths";
import { useDocument } from "../insights/Personal";
import { newKey } from "../../studio/core";
import { Pick } from "../panels/Shared";
import { renewals } from "../insights/planning";
import { matchBill } from "./logic";
export function Clean() {
  const h = useCenter(),
    d = h.desk,
    pages = usePages(h),
    go = useGo(),
    { nodes, index, loading, incomplete } = useKnowledge(h, pages),
    [type, set] = useState(""),
    [limit, more] = useState(20);
  if (loading || incomplete)
    return <small>{loading ? "자료를 확인하는 중…" : "자료가 일부 누락되어 정리를 중지했습니다."}</small>;
  const problems = [],
    title = new Set(nodes.map((n) => n.title)),
    edges = d.prefs.edges,
    seen = new Set(),
    known = new Map();
  for (const [id, e] of Object.entries(edges)) {
    const signature = JSON.stringify([[e.left, e.right].sort(), e.label]);
    const stale = !index.items.has(e.left) || !index.items.has(e.right) || e.left === e.right;
    if (stale || seen.has(signature))
      problems.push({
        id,
        kind: stale ? "끊어진 연결" : "중복 연결",
        detail: [
          index.items.get(e.left)?.title || "삭제됨",
          e.label,
          index.items.get(e.right)?.title || "삭제됨",
        ].join(" · "),
      });
    seen.add(signature);
  }
  for (const n of nodes) {
    if (!index.adjacent(n.key).size) problems.push({ kind: "고립 자료", n });
    const key = n.url || n.title?.trim().toLowerCase();
    if (key && known.has(key)) problems.push({ kind: "중복 후보", n, detail: nodeName(known.get(key)) });
    else known.set(key, n);
    for (const [, ref] of (n.snippet || "").matchAll(/\[\[([^\]]{1,180})\]\]/g))
      if (!title.has(ref.trim())) problems.push({ kind: "없는 문서 참조", detail: ref, n });
  }
  function open(n) {
    if (n.app === "link") h.inspect(n.id);
    else if (n.app === "note") {
      h.setPanel("");
      h.board.showWidgets(true);
      h.board.setIntent({ action: "open", id: n.id });
    } else go(n);
  }
  const rows = problems.filter((p) => !type || p.kind === type),
    ids = rows.filter((v) => v.id).map((v) => v.id);
  return (
    <>
      <Pick
        label={"점검 결과 · " + rows.length + "건"}
        value={type}
        set={set}
        items={[...new Set(problems.map((v) => v.kind))].map((id) => ({ id, name: id }))}
        empty="전체"
      />
      {ids.length > 0 && (
        <button
          disabled={d.saving}
          onClick={async () =>
            await askUser("끊어졌거나 중복된 수동 연결 " + ids.length + "개를 정리할까요? 문서는 유지됩니다.") &&
            d.save({ edges: Object.fromEntries(Object.entries(edges).filter(([id]) => !ids.includes(id))) })
          }
        >
          {tr("연결")} {ids.length}개 정리
        </button>
      )}
      {rows.slice(0, limit).map(({ n, id, detail, kind }, i) => (
        <div key={i} className="pu-row">
          <span>
            {n && nodeName(n)}
            <small>
              {kind} · {detail}
            </small>
          </span>
          {n ? (
            <button onClick={() => open(n)}>{tr("열기")}</button>
          ) : (
            <button disabled={d.saving} onClick={() => d.put("edges", id, null)}>
              {tr("연결 삭제")}
            </button>
          )}
        </div>
      ))}
      {rows.length > limit && <button onClick={() => more(limit + 20)}>{tr("더 보기")}</button>}
    </>
  );
}
export function Reconcile() {
  const h = useCenter(),
    doc = useDocument("subscriptions"),
    ledger = useDocument("ledger"),
    [month, set] = useState(h.date.slice(0, 7)),
    d = h.desk;
  const bills = month ? renewals(doc.rows, month + "-01").filter((v) => v.next.startsWith(month)) : [];
  const rows = bills.map((b) => ({ ...b, matches: matchBill(b, ledger.rows) }));
  const seen = new Set(),
    missing = rows.filter((b) => {
      if (b.matches.length) return false;
      const key = JSON.stringify([b.title, b.amount, b.next]);
      if (seen.has(key)) return false;
      seen.add(key);
      return b.next <= h.date;
    });
  async function add(bills) {
    if (!await askUser("미기록 결제 " + bills.length + "건을 지출로 기록할까요? 실제 결제 여부를 먼저 확인하세요."))
      return;
    ledger.save(
      [
        ...bills.map((b) => ({
          id: newKey(),
          title: b.title,
          day: b.next,
          kind: "지출",
          category: "구독",
          amount: b.amount,
        })),
        ...ledger.rows,
      ],
      "지출을 기록했습니다.",
    );
  }
  return (
    <>
      <label>
        결제 월<DateField type="month" value={month} onChange={(e) => set(e.target.value)} />
      </label>
      <small>
        영수증 인식으로 등록한 지출을 포함해 상호가 비슷하고 예정일 전후 3일 이내인 항목을 찾습니다.
      </small>
      <label>
        <input
          type="checkbox"
          disabled={d.saving}
          checked={d.prefs.utility.auto_bill}
          onChange={(e) => d.configure({ auto_bill: e.target.checked })}
        />
        월말 전망에서 같은 상호와 금액의 날짜 차이 자동 대조
      </label>
      {!rows.length && <small>이 달에 예정된 정기결제가 없습니다.</small>}
      {rows.map((b) => (
        <div className="pu-card" key={b.id}>
          <strong>
            {b.title} · {b.amount.toLocaleString()}{tr("원")}
          </strong>
          <small>
            {b.next} ·{" "}
            {b.matches.length > 1
              ? "중복 청구 후보"
              : b.matches.length
                ? b.matches[0].amount !== b.amount
                  ? "금액 다름"
                  : "일치 후보"
                : b.next > h.date
                  ? "결제 예정"
                  : "미기록"}
          </small>
          {b.matches.map((r) => (
            <div key={r.id} className="pu-row">
              <span>
                {r.day} · {r.title} · {r.amount.toLocaleString()}{tr("원")}
              </span>
              <button
                onClick={() => {
                  h.setPanel("");
                  h.openTool("ledger");
                }}
              >
                가계부 열기
              </button>
            </div>
          ))}
        </div>
      ))}
      <button disabled={ledger.busy || doc.busy || !missing.length} onClick={() => add(missing)}>
        지난 미기록 결제 {missing.length}건 확인 후 기록
      </button>
      <small>{ledger.message || doc.message}</small>
    </>
  );
}
