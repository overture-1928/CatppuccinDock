import {RecordText} from "./records/RecordText";
import {ask as askUser} from "../../shared/core/confirm";
import {LedgerTrace} from "../workspace/personal/Breakdown"
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../../shared/lib/api.js";
import { downloadText, csv } from "../bookmarks/collections.js";
import {
  useApp,
  Bar,
  Card,
  List,
  Stats,
  CopyText,
  useFilter,
  useMonth,
  title,
  field,
  num,
  area,
  dated,
  Bars,
  Meter,
} from "./kit";
import { nextDate, lines, sum, won, totalBy, splitExpenses, scoreOptions } from "./math";
export default function Management({ id }) {
  const App = {
    ledger: Ledger,
    subscriptions: Subscriptions,
    split: Split,
    meetings: Meetings,
    decisions: Decisions,
  }[id];
  return <App />;
}
import {Finance} from "../workspace/teams/Accounts"
import {SharedHome} from "../workspace/teams/SharedHome"
function Ledger() {
  const { rows, today } = useApp();
  const [month, controls, move] = useMonth();
  const entries = rows.filter((r) => r.day.startsWith(month));
  const [items, filters, group, clear] = useFilter(entries, "category", "분류");
  const spec = {
    label: "거래 입력",
    fields: [
      title("내역"),
      field("day", "날짜", "date", today.startsWith(month) ? today : month + "-01"),
      field("kind", "유형", ["지출", "수입", "예산"], "지출"),
      field("category", "분류", "text", group || "생활비"),
      num("amount", "금액 (원)", 1000, 1),
    ],
    after: (r) => move(r.day),
  };
  const total = (kind) =>
    sum(
      items.filter((r) => r.kind === kind),
      (r) => r.amount,
    );
  const budgets = totalBy(
    items.filter((r) => r.kind === "예산"),
    (r) => r.category,
    (r) => r.amount,
  );
  const spending = totalBy(
    items.filter((r) => r.kind === "지출"),
    (r) => r.category,
    (r) => r.amount,
  );
  return (
    <>
      <Bar spec={spec}>
        {controls}
        {filters}
      </Bar>
      <Finance/>
      {!!items.length && <>
      <Stats
        items={[
          ["수입", <LedgerTrace key="수입" kind="수입" rows={rows} month={month} items={items}>{won(total("수입"))}</LedgerTrace>],
          ["지출", <LedgerTrace key="지출" kind="지출" rows={rows} month={month} items={items}>{won(total("지출"))}</LedgerTrace>],
          ["잔액", <LedgerTrace key="잔액" kind="잔액" rows={rows} month={month} items={items}>{won(total("수입") - total("지출"))}</LedgerTrace>],
        ]}
      />
      {budgets.map(([category, limit]) => {
        const expense = spending.find(([k]) => k === category)?.[1] || 0;
        return (
          <Meter
            key={category}
            n={expense}
            total={limit}
            label={
              category + " 예산 · " + won(expense) + " / " + won(limit) + (expense > limit ? " 초과" : "")
            }
          />
        );
      })}
      <Bars items={spending} format={won} />
      <Bar>
        <h2>거래 내역</h2>
        <button
          disabled={!items.length}
          onClick={() =>
            downloadText(
              csv([
                ["날짜", "내역", "유형", "분류", "원"],
                ...items.map((r) => [r.day, r.title, r.kind, r.category, r.amount]),
              ]),
              "text/csv",
              month + ".csv",
            )
          }
        >
          CSV 저장
        </button>
      </Bar>
      </>}
      <List items={items.sort(dated())} empty={entries.length?undefined:"이 달의 거래가 없습니다."} scope={month} reset={entries.length?clear:undefined}>
        {(r) => (
          <Card
            row={r}
            spec={spec}
            sub={r.day + " · " + r.category}
            actions={
              <b>
                {r.kind} {won(r.amount)}
              </b>
            }
          />
        )}
      </List>
    </>
  );
}
function Subscriptions() {
  const { rows, today, patch } = useApp();
  const spec = {
    label: "정기 결제 추가",
    fields: [
      title("서비스"),
      field("first", "첫 결제일", "date", today),
      field("cycle", "주기", ["월간", "연간"], "월간"),
      num("amount", "회당 결제 금액 (원)", 10000, 1),
    ],
  };
  const next = (r) => nextDate(r.first, today, r.cycle === "연간" ? 12 : 1);
  const active = rows.filter((r) => !r.paused);
  const cost = sum(active, (r) => r.amount * (r.cycle === "연간" ? 1 : 12));
  return (
    <>
      <Bar spec={spec}>
        <small>결제 일정 기록용입니다. 실제 구독 상태는 서비스에서 변경하세요.</small>
      </Bar>
      <Stats
        items={[
          ["월평균", won(cost / 12)],
          ["연간 환산", won(cost)],
          [
            "이번 달 남은 금액",
            won(
              sum(
                active.filter((r) => next(r).slice(0, 7) === today.slice(0, 7)),
                (r) => r.amount,
              ),
            ),
          ],
        ]}
      />
      <List
        items={[...rows].sort(
          (a, b) => Number(a.paused) - Number(b.paused) || next(a).localeCompare(next(b)),
        )}
      >
        {(r) => (
          <Card
            row={r}
            spec={spec}
            sub={r.cycle + " · " + won(r.amount)}
            actions={
              <button onClick={() => patch(r, { paused: !r.paused })}>
                {r.paused ? "집계 재개" : "집계 중지"}
              </button>
            }
          >
            <b>{r.paused ? "집계 중지됨" : "다음 결제 " + next(r)}</b>
          </Card>
        )}
      </List>
    </>
  );
}
function Split() {
  const { rows } = useApp();
  const [filtered, filters, group, clear] = useFilter(rows, "group", "모임");
  const spec = {
    label: "공동 지출 추가",
    fields: [
      title("내용"),
      field("group", "모임", "text", group || "친구들"),
      field("paid", "결제한 사람"),
      field("people", "비용을 나눌 사람 (쉼표로 구분)", "text", "", { placeholder: "민준, 수연, 유진" }),
      num("amount", "총액 (원)", 10000, 1),
    ],
  };
  const groups = totalBy(
    filtered,
    (r) => r.group,
    (r) => r.amount,
  );
  return (
    <>
      <Bar spec={spec}>{filters}</Bar>
      <SharedHome tab="bills"/>
      {!!filtered.length && <small>검색 결과에 포함된 지출을 모임별로 정산합니다. 1원 단위 나머지는 입력 순으로 배분합니다.</small>}
      {groups.map(([name, total]) => {
        const payments = splitExpenses(filtered.filter((r) => r.group === name));
        const text = payments.map((p) => p.from + " → " + p.to + "   " + won(p.amount)).join("\n");
        return (
          <div className="ws-feature" key={name}>
            <small>
              {name} · 합계 {won(total)}
            </small>
            <h2>보낼 금액</h2>
            <p>{text || "정산이 끝났습니다."}</p>
            {text && <CopyText label="송금 안내 복사" text={name + "\n" + text} />}
          </div>
        );
      })}
      <List items={filtered} reset={clear}>
        {(r) => (
          <Card row={r} spec={spec} sub={r.group + " · " + r.paid + " 결제 · " + won(r.amount)}>
            <small>분담 · {r.people}</small>
          </Card>
        )}
      </List>
    </>
  );
}
import {Followup} from "../workspace/teams/Projects"
import {usePlan} from "../workspace/usePlan"
function Meetings() {
  const { rows, today, owner, notify } = useApp();
  const plan=usePlan(owner)
  const [items, filters, , clear] = useFilter(rows);
  const client = useQueryClient();
  const [adding, set] = useState(false);
  const spec = {
    label: "회의 기록",
    fields: [
      title("회의명"),
      field("day", "회의일", "date", today),
      field("people", "참석자"),
      area("body", "논의 내용"),
      area("decisions", "결정 사항", false),
      area("actions", "후속 업무 · 한 줄에 하나씩", false),
    ],
  };
  async function task(v) {
    if (adding) return;
    set(true);
    try {
      const data = await api("today/tasks", {
        method: "POST",
        body: JSON.stringify({ name: v.slice(0, 160) }),
      });
      client.setQueryData(["today", owner], data);
      client.invalidateQueries({ queryKey: ["today", owner] });
      notify("캘린더의 할 일에 추가했습니다.");
    } catch (e) {
      notify(e.message, true);
    } finally {
      set(false);
    }
  }
  return (
    <>
      <Bar spec={spec}>{filters}</Bar>
      <List items={items.sort(dated())} reset={clear}>
        {(r) => (
          <Card row={r} spec={spec} sub={r.day + " · " + r.people}>
            <RecordText>{r.body}</RecordText>
            <h3>결정 사항</h3>
            <RecordText>{r.decisions || "결정 대기"}</RecordText>
            <Followup row={r} plan={plan}/>
            {lines(r.actions).map((action, i) => (
              <div className="ws-pair" key={i}>
                {action}
                <button disabled={adding} onClick={() => task(action)}>
                  할 일에 추가
                </button>
              </div>
            ))}
            <button
              onClick={() =>
                downloadText(
                  [
                    "# " + r.title,
                    r.day,
                    r.people,
                    r.body,
                    "## 결정 사항",
                    r.decisions,
                    "## 후속 업무",
                    ...lines(r.actions).map((v) => "- [ ] " + v),
                  ].join("\n\n"),
                  "text/markdown",
                  "meeting.md",
                )
              }
            >
              회의록 저장
            </button>
          </Card>
        )}
      </List>
    </>
  );
}
function Decisions() {
  const { rows, patch } = useApp();
  const spec = {
    label: "비교표 만들기",
    fields: [
      title("결정 주제"),
      area("options", "대안 · 한 줄에 하나씩", true, "후보 A\n후보 B"),
      area("criteria", "비교 기준 | 가중치 (1~100)", true, "가격 | 3\n편의성 | 5"),
    ],
    prepare: async (r, old) => {
      const a = lines(r.options),
        c = lines(r.criteria);
      if (
        a.length < 2 ||
        a.length > 20 ||
        new Set(a).size !== a.length ||
        c.length > 20 ||
        c.some((k) => !/^[^|]+(\s*\|\s*([1-9]\d?|100))?$/.test(k))
      )
        throw Error("서로 다른 대안 2~20개와 기준 1~20개를 입력하세요.");
      if (old && (r.criteria !== old.criteria || r.options !== old.options)) {
        if (!await askUser("대안이나 기준을 변경하면 점수가 초기화됩니다. 계속할까요?"))
          throw Error("변경을 취소했습니다.");
        r.scores = {};
      }
      return r;
    },
  };
  return (
    <>
      <Bar spec={spec}>
        <small>각 기준을 1~5점으로 평가하세요. 초기 점수는 3점입니다.</small>
      </Bar>
      <List items={rows}>
        {(r) => {
          const { options, criteria } = scoreOptions(r);
          return (
            <Card row={r} spec={spec}>
              <Bars
                items={[...options].sort((a, b) => b.score - a.score).map((o) => [o.name, o.score])}
                format={(v) => v.toFixed(1) + "점"}
              />
              <div className="ws-table">
                <table>
                  <thead>
                    <tr>
                      <th>기준</th>
                      {options.map((o) => (
                        <th key={o.index}>{o.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {criteria.map((c, j) => (
                      <tr key={j}>
                        <td>
                          {c.label} × {c.weight}
                        </td>
                        {options.map((o) => {
                          const k = o.index + "_" + j;
                          return (
                            <td key={k}>
                              <select
                                aria-label={o.name + " " + c.label}
                                value={r.scores[k] || 3}
                                onChange={(e) => patch(r, { scores: { ...r.scores, [k]: +e.target.value } })}
                              >
                                {[1, 2, 3, 4, 5].map((v) => (
                                  <option key={v}>{v}</option>
                                ))}
                              </select>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          );
        }}
      </List>
    </>
  );
}
