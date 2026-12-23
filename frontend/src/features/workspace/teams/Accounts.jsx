import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useMemo } from "react";
import { Pick } from "../../dock/panels/Shared";
import { useApp, uid } from "../../apps/kit";
import { shift, won } from "../../apps/math";
import { parseSheet } from "../../apps/files";
import { useDocument } from "../../dock/insights/Personal";
import { useHouse } from "../usePlan";
import { cash, reconcile } from "../../operations/inventory/house";
const blank = { date: "", title: "", reference: "", out: "", income: "", amount: "" };
function Mapping({ house }) {
  const { rows, busy, save } = useApp(),
    subs = useDocument("subscriptions"),
    banks = house.data.banks;
  const [bank, name] = useState(""),
    [map, edit] = useState(blank),
    [records, show] = useState([]),
    [message, note] = useState(""),
    [overrides, check] = useState({}),
    [only, filter] = useState(true),
    [encoding, choose] = useState("utf-8");
  const cols = records[0] || [];
  const available =
    !!records.length &&
    !!bank.trim() &&
    !!map.title &&
    !!map.date &&
    !!(map.amount || map.income || map.out) &&
    Object.values(map).every((v) => !v || cols.includes(v));
  const list = useMemo(
    () => (available ? reconcile(records, map, bank.trim(), rows, subs.rows) : []),
    [records, map, bank, rows, subs.rows],
  );
  const selected = list.filter((v) => !v.issue && (overrides[v.index] ?? v.add));
  async function load(file) {
    if (!file) return;
    note("");
    show([]);
    check({});
    try {
      if (file.size > 2e6) throw Error("2MB 이하 CSV를 선택하세요.");
      const text = new TextDecoder(encoding, { fatal: true })
        .decode(await file.arrayBuffer())
        .replace(/^\uFEFF/, "");
      const data = parseSheet(text, text.split("\n")[0].includes("\t") ? "\t" : ",");
      if (data.length > 2001) throw Error("한 번에 2,000행까지 대조합니다.");
      data[0] = data[0].map((v) => v.trim());
      if (new Set(data[0]).size !== data[0].length) throw Error("겹치는 열 이름을 수정하세요.");
      show(data);
      if (!Object.hasOwn(banks, bank)) {
        const guess = (pattern) => data[0].find((c) => pattern.test(c)) || "";
        edit({
          date: guess(/날짜|일시|일자|date/i),
          title: guess(/내역|내용|적요|가맹점|title/i),
          reference: guess(/거래번호|승인번호|reference/i),
          amount: guess(/^(거래)?금액$|^amount$/i),
          out: guess(/출금/),
          income: guess(/입금/),
        });
      }
    } catch (e) {
      note(e.message);
    }
  }
  return (
    <div className="hz-box">
      <small>
        파일은 브라우저에서 대조합니다. 원 단위 입출금 내역을 사용하세요. 같은 통장의 거래 번호와 기존
        영수증·정기 결제·다른 통장 이체를 비교합니다.
      </small>
      <SuggestInput
        aria-label="통장 별칭" placeholder="통장 별칭"
        maxLength={80}
        items={Object.keys(banks)}
        value={bank}
        onValueChange={next => {
          const key = next;
          name(key);
          if (Object.hasOwn(banks, key)) edit(banks[key]);
          check({});
        }}
      />
      <select aria-label="거래 파일 인코딩" value={encoding} onChange={(e) => choose(e.target.value)}>
        <option value="utf-8">UTF-8</option>
        <option value="euc-kr">EUC-KR</option>
      </select>
      <label>
        통장 CSV
        <input
          type="file"
          accept=".csv,.tsv,.txt"
          onChange={(e) => {
            load(e.target.files[0]);
            e.target.value = "";
          }}
        />
      </label>
      {!!records.length && (
        <>
          <small>
            부호가 붙은 금액 열을 지정하면 입금·출금 열보다 먼저 사용합니다. 형식을 저장하면 다음부터 같은
            통장 별칭으로 불러옵니다.
          </small>
          {Object.entries({
            date: "거래 날짜",
            title: "거래 내용",
            reference: "거래 번호",
            amount: "부호 있는 금액",
            out: "출금 열",
            income: "입금 열",
          }).map(([k, label]) => (
            <Pick
              key={k}
              label={label}
              value={map[k]}
              set={(value) => {
                edit({ ...map, [k]: value });
                check({});
              }}
              empty="사용 안 함"
              items={cols.filter(Boolean).map((v) => ({ id: v, name: v }))}
            />
          ))}
          <button
            disabled={!available || house.saving}
            onClick={() => house.save({ banks: { ...banks, [bank.trim()]: map } })}
          >
            이 통장 열 매핑 저장
          </button>
          {available && (
            <>
              <b>
                {tr("전체")} {list.length}건 · 선택 {selected.length}건 · 확인{" "}
                {list.filter((v) => v.uncertain || v.issue).length}{tr("건")}
              </b>
              <label>
                <input type="checkbox" checked={only} onChange={(e) => filter(e.target.checked)} />
                확인이 필요한 내역만 보기
              </label>
              <div className="hz-scroll">
                {list
                  .filter((v) => !only || v.issue || v.uncertain)
                  .map((v) => (
                    <label key={v.index}>
                      <input
                        type="checkbox"
                        disabled={!!v.issue}
                        checked={!!(overrides[v.index] ?? v.add)}
                        onChange={(e) => check({ ...overrides, [v.index]: e.target.checked })}
                      />
                      {v.entry
                        ? v.entry.day +
                          " · " +
                          v.entry.title +
                          " · " +
                          v.entry.kind +
                          " " +
                          won(v.entry.amount)
                        : v.title}
                      <small>
                        {v.issue || v.reason} {v.detail}
                      </small>
                    </label>
                  ))}
              </div>
              <button
                disabled={!selected.length || busy || subs.busy}
                onClick={async () => {
                  if (await save([...selected.map((v) => ({ ...v.entry, id: uid() })), ...rows])) {
                    note(selected.length + "건을 저장했습니다.");
                    show([]);
                    check({});
                  }
                }}
              >
                선택한 거래 가계부에 추가
              </button>
            </>
          )}
        </>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  );
}
function Flow({ house }) {
  const { today } = useApp(),
    accounts = house.data.accounts;
  const [id, pick] = useState(""),
    [name, title] = useState(""),
    [balance, open] = useState(0),
    [day, start] = useState(today);
  const [when, set] = useState(today),
    [payment, type] = useState(""),
    [amount, price] = useState(0),
    [repeat, monthly] = useState(false);
  const [scenario, choose] = useState(""),
    [date, move] = useState(today),
    [days, span] = useState(60);
  const account = accounts.find((v) => v.id === id) || accounts[0];
  const until = account ? shift(account.day, days) : today;
  const current = account && cash(account, until),
    selected = current?.entries.find((v) => v.key === scenario);
  const after =
    selected && date >= account.day && date <= until
      ? cash(account, until, { key: scenario, day: date })
      : null;
  function update(fields) {
    return house.save({ accounts: accounts.map((v) => (v === account ? { ...v, ...fields } : v)) });
  }
  return (
    <div className="hz-box">
      <small>입력한 시작 잔액과 예정 거래만 합산합니다. 같은 날에는 출금부터 반영합니다.</small>
      <details open={!account || undefined}>
        <summary>{tr("통장 추가")}</summary>
        <input
          placeholder="잔액을 볼 통장 이름"
          maxLength={80}
          value={name}
          onChange={(e) => title(e.target.value)}
        />
        <label>
          기준일
          <DateField type="date" value={day} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          시작 잔액
          <input type="number" value={balance} onChange={(e) => open(+e.target.value)} />
        </label>
        <button
          disabled={!name.trim() || !day || house.saving}
          onClick={async () => {
            const id = uid();
            if (await house.save({ accounts: [...accounts, { id, name, day, balance, payments: [] }] })) {
              pick(id);
              title("");
              set(day);
            }
          }}
        >
          {tr("통장 추가")}
        </button>
      </details>
      {account && (
        <>
          <Pick
            label="잔액 통장"
            items={accounts}
            value={account.id}
            set={(key) => {
              pick(key);
              choose("");
              set(accounts.find((v) => v.id === key).day);
            }}
          />
          <b>
            {account.day} · {won(account.balance)}
          </b>
          <input
            placeholder="월급, 카드 출금 등"
            value={payment}
            maxLength={80}
            onChange={(e) => type(e.target.value)}
          />
          <label>
            발생일
            <DateField type="date" value={when} onChange={(e) => set(e.target.value)} />
          </label>
          <label>
            거래 금액 · 출금은 음수
            <input type="number" value={amount} onChange={(e) => price(+e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={repeat} onChange={(e) => monthly(e.target.checked)} />
            매월 같은 날(없는 날은 말일)
          </label>
          <button
            disabled={!when || !payment.trim() || !amount || house.saving}
            onClick={async () => {
              if (
                await update({
                  payments: [
                    ...account.payments,
                    { id: uid(), day: when, title: payment, amount, monthly: repeat },
                  ],
                })
              ) {
                type("");
                price(0);
              }
            }}
          >
            예정 거래 추가
          </button>
          <details>
            <summary>등록 내역 · {account.payments.length}{tr("건")}</summary>
            {account.payments.map((v) => (
              <button
                key={v.id}
                onClick={() => update({ payments: account.payments.filter((t) => t !== v) })}
              >
                {v.title} · {won(v.amount)} {tr("삭제")}
              </button>
            ))}
            <button
              onClick={async () => {
                if (await askUser("이 통장의 예상 잔액과 계획을 지울까요?"))
                  house.save({ accounts: accounts.filter((v) => v !== account) });
              }}
            >
              계획 통장 삭제
            </button>
          </details>
          <label>
            표시 일수
            <input
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(e) => span(Math.min(365, Math.max(1, +e.target.value)))}
            />
          </label>
          <b>
            {until}까지 최저 {won(current.minimum)} · 최종 {won(current.balance)}
          </b>
          <div className="hz-scroll">
            {current.entries.map((r) => (
              <button
                key={r.key}
                aria-pressed={scenario === r.key}
                onClick={() => {
                  choose(r.key);
                  move(r.day);
                }}
              >
                {r.day} · {r.title} {won(r.amount)} → {won(r.balance)}
              </button>
            ))}
          </div>
          {selected && (
            <>
              <label>
                {selected.title} 날짜 변경 가정
                <DateField
                  type="date"
                  value={date}
                  min={account.day}
                  max={until}
                  onChange={(e) => move(e.target.value)}
                />
              </label>
              {after && (
                <small>
                  최저 예상 잔액 · {won(current.minimum)} → {won(after.minimum)} {tr("· 차이")}{" "}
                  {won(after.minimum - current.minimum)}
                </small>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
export function Finance() {
  const { owner } = useApp(),
    house = useHouse(owner),
    [mode, pick] = useState("bank");
  return (
    <details className="hz-plan">
      <summary>통장 가져오기와 현금 흐름 달력</summary>
      <div className="hz-line">
        <button aria-pressed={mode === "bank"} onClick={() => pick("bank")}>
          거래 대조
        </button>
        <button aria-pressed={mode === "flow"} onClick={() => pick("flow")}>
          현금 흐름 달력
        </button>
      </div>
      {house.data && (mode === "bank" ? <Mapping house={house} /> : <Flow house={house} />)}
      <small role="status">{house.message}</small>
    </details>
  );
}
