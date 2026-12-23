import {RecordText} from "./records/RecordText";
import {ask as askUser} from "../../shared/core/confirm";
import {SharedGroceries} from "../workspace/personal/Lifestyle"
import {TravelKit} from "../workspace/personal/Trips"
import {Pantry,Connections} from "../workspace/personal/Daily"
import {Possessions} from "../operations/inventory/Possessions"
import { useState } from "react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../../shared/lib/api.js";
import { daysUntil } from "../../shared/lib/planner.js";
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
  uid,
  dated,
  Tabs,
} from "./kit";
import { nextDate, lines, sum, won, unique, ingredient } from "./math";
export default function Life({ id }) {
  const App = { recipes: Recipes, shopping: Shopping, travel: Trips, contacts: People, assets: Assets }[id];
  return <App />;
}
function Recipes() {
  const { rows } = useApp();
  const [items, filters, , clear] = useFilter(rows);
  const spec = {
    label: "레시피 추가",
    fields: [
      title("요리 이름"),
      num("servings", "기준 인분", 2, 1, 1000),
      area("ingredients", "재료 · 한 줄에 이름 | 수량 | 단위", true, "쌀 | 200 | g\n소금 | 1 | 작은술"),
      area("body", "조리 순서", true, "한 줄에 한 단계씩 작성하세요."),
    ],
    prepare: (r) => {
      if (lines(r.ingredients).some((v) => !v.split("|")[0].trim() || v.length > 200))
        throw Error("재료 이름과 한 줄 길이(200자 이내)를 확인하세요.");
      return r;
    },
  };
  return (
    <>
      <Bar spec={spec}>
        {filters}
        <Link className="ws-btn" to="?app=shopping">
          장보기 열기
        </Link>
      </Bar>
      <Pantry/>
      <List items={items} grid reset={clear}>
        {(r) => <Recipe key={r.id + r.servings} r={r} spec={spec} />}
      </List>
    </>
  );
}
function Recipe({ r, spec }) {
  const client = useQueryClient();
  const { owner, notify } = useApp();
  const [count, set] = useState(r.servings);
  const [busy, wait] = useState(false);
  const ingredients = lines(r.ingredients).map((s) => ingredient(s, count / r.servings));
  async function transfer() {
    wait(true);
    try {
      const path = "workspace/shopping";
      const doc = await api(path);
      const add = ingredients.map((v) => ({ ...v, id: uid(), shop: r.title, done: false }));
      const next = await api(path, {
        method: "PUT",
        body: JSON.stringify({ ...doc, records: [...add, ...doc.records] }),
      });
      client.setQueryData(["workspace", owner, "shopping"], next);
      client.invalidateQueries({ queryKey: ["reading", owner, "personal", "apps"] });
      notify(r.title + " 재료 " + add.length + "개를 장보기에 추가했습니다.");
    } catch (e) {
      notify(e.message, true);
    } finally {
      wait(false);
    }
  }
  return (
    <Card row={r} spec={spec} sub={r.servings + "인분 기준"}>
      <div className="ws-inline">
        <button disabled={count <= 1} onClick={() => set(count - 1)}>
          −
        </button>
        <b>{count}인분</b>
        <button onClick={() => set(count + 1)}>+</button>
        <button disabled={busy} onClick={transfer}>
          장보기에 담기
        </button>
      </div>
      {ingredients.map((item, i) => (
        <div className="ws-pair" key={i}>
          {item.title}
          <b>{item.quantity}</b>
        </div>
      ))}
      <details>
        <summary>조리 순서</summary>
        <ol>
          {lines(r.body).map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      </details>
    </Card>
  );
}
function Shopping() {
  const { rows, patch, save } = useApp();
  const [items, filters, shop, clear] = useFilter(rows, "shop", "장보기 목록");
  const [only, set] = useState(false);
  const spec = {
    label: "품목 추가",
    fields: [
      title("품목"),
      field("shop", "매장 또는 목록", "text", shop || "마트"),
      field("quantity", "수량", "text", "1개"),
    ],
  };
  const open = items.filter((r) => !r.done);
  const done = new Set(items.filter((r) => r.done).map((r) => r.id));
  return (
    <>
      <Bar spec={spec}>{filters}</Bar>
      <SharedGroceries/>
      {!!items.length && <>
      <Meter label={"구매 완료 " + done.size + " / " + items.length} n={done.size} total={items.length} />
      <Bar>
        <button aria-pressed={only} onClick={() => set(!only)}>
          남은 품목만
        </button>
        <CopyText
          label="남은 목록 복사"
          text={open.map((r) => r.shop + " · " + r.title + " " + r.quantity).join("\n")}
        />
        <button
          disabled={!done.size}
          onClick={async () => {
            if (await askUser("현재 목록에서 구매 완료한 " + done.size + "개를 지울까요?"))
              save(rows.filter((r) => !done.has(r.id)));
          }}
        >
          구매 완료 정리
        </button>
      </Bar>
      </>}
      <List items={(only ? open : items).sort(dated("shop", true))}
        empty={only && items.length ? "남은 품목이 없습니다." : undefined}
        scope={only ? "남은 품목만" : ""} reset={()=>{set(false);clear(true);}}>
        {(r) => (
          <Card
            row={r}
            spec={spec}
            sub={r.shop + " · " + r.quantity}
            actions={
              <CheckRow checked={r.done} action={() => patch(r, { done: !r.done })}>
                {r.done ? "구매함" : "구매"}
              </CheckRow>
            }
          />
        )}
      </List>
    </>
  );
}
function Trips() {
  const { rows, today, patch } = useApp();
  const [items, filters, trip, clear] = useFilter(rows, "trip", "여행");
  const spec = {
    label: "여정 추가",
    fields: [
      title("활동"),
      field("trip", "여행 이름", "text", trip || "이번 여행"),
      field("city", "장소"),
      field("day", "방문 날짜", "date", today),
      field("time", "시각", "time", "10:00"),
      num("cost", "예상 비용 (원)", 0),
      area("body", "이동 방법과 예약 메모", false),
      area("packing", "준비물 · 한 줄에 하나씩", false),
    ],
  };
  const sorted = items.sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
  return (
    <>
      <Bar spec={spec}>
        {filters}
        <CopyText
          label="일정표 복사"
          text={sorted.map((r) => r.day + " " + r.time + " · " + r.city + " · " + r.title).join("\n")}
        />
      </Bar>
      <TravelKit/>
      {!!items.length && <Stats
        items={[
          ["여행 일수", unique(items.map((r) => r.day)).length + "일"],
          ["방문 장소", unique(items.map((r) => r.city)).length + "곳"],
          ["예상 경비", won(sum(items, (r) => r.cost))],
        ]}
      />}
      <List items={sorted} reset={clear}>
        {(r, _index, previous) => (
          <>
            {previous?.day !== r.day && <h2>{r.day}</h2>}
            <Card row={r} spec={spec} sub={r.time + " · " + r.trip + " / " + r.city + " · " + won(r.cost)}>
              <RecordText>{r.body}</RecordText>
              <div className="ws-actions">
                {unique(lines(r.packing)).map((v) => (
                  <CheckRow
                    key={v}
                    checked={r.packed.includes(v)}
                    action={() =>
                      patch(r, {
                        packed: r.packed.includes(v) ? r.packed.filter((p) => p !== v) : [...r.packed, v],
                      })
                    }
                  >
                    {v}
                  </CheckRow>
                ))}
              </div>
            </Card>
          </>
        )}
      </List>
    </>
  );
}
function People() {
  const { rows, today, patch } = useApp();
  const [items, filters, , clear] = useFilter(rows, "company", "소속");
  const [soon, set] = useState(false);
  const spec = {
    label: "연락처 추가",
    fields: [
      title("이름"),
      opt("company", "소속"),
      field("phone", "전화번호", "tel", "", { required: false }),
      field("email", "이메일", "email", "", { required: false }),
      field("birthday", "생일", "date", "", { required: false }),
    ],
  };
  const next = (r) => (r.birthday ? nextDate(r.birthday, today, 12) : "");
  const visible = soon
    ? items
        .filter((r) => r.birthday && daysUntil(next(r), today) <= 30)
        .sort((a, b) => next(a).localeCompare(next(b)))
    : items;
  return (
    <>
      <Bar spec={spec}>
        {filters}
        <button aria-pressed={soon} onClick={() => set(!soon)}>
          30일 내 생일
        </button>
      </Bar>
      <Connections/>
      <List grid items={visible} scope={soon?"30일 내 생일":""} reset={()=>{set(false);clear(true);}}>
        {(r) => (
          <Card
            row={r}
            spec={spec}
            sub={[r.company, r.birthday && "다가오는 생일 " + next(r)].filter(Boolean).join(" · ")}
          >
            <div className="ws-actions">
              {r.phone && (
                <a className="ws-btn" href={"tel:" + r.phone.replace(/[^0-9+]/g, "")}>
                  {r.phone}
                </a>
              )}
              {r.email && (
                <a className="ws-btn" href={"mailto:" + encodeURIComponent(r.email)}>
                  {r.email}
                </a>
              )}
            </div>
            <Trigger
              label="연락 메모"
              action={(v) => patch(r, { history: [today + " · " + v, ...r.history] })}
            />
            <details>
              <summary>연락 기록 · {r.history.length}</summary>
              {r.history.map((v, i) => (
                <p key={i}>{v}</p>
              ))}
            </details>
          </Card>
        )}
      </List>
    </>
  );
}
function Assets() {
  const { rows, today, patch } = useApp();
  const [items, filters, place, clear] = useFilter(rows, "location", "위치");
  const [tab, set] = useState("전체");
  const spec = {
    label: "물품 등록",
    fields: [
      title("물품명"),
      field("location", "보관 위치", "text", place),
      num("quantity", "현재 수량"),
      num("minimum", "최소 수량"),
      field("warranty", "보증 만료일", "date", "", { required: false }),
    ],
    prepare: (r, old) =>
      old && r.quantity !== old.quantity
        ? { ...r, history: [today + " · " + old.quantity + " → " + r.quantity, ...old.history] }
        : r,
  };
  const visible = items.filter(
    (r) =>
      tab === "전체" ||
      (tab === "보충 필요" ? r.quantity < r.minimum : r.warranty && daysUntil(r.warranty, today) <= 30),
  );
  return (
    <>
      <Bar spec={spec}>{filters}</Bar>
      <Possessions/>
      <Tabs items={["전체", "보충 필요", "보증 만료·임박"]} value={tab} set={set} />
      <List grid items={visible} scope={tab==="전체"?"":tab} reset={()=>{set("전체");clear(true);}}>
        {(r) => (
          <Card row={r} spec={spec} sub={r.location + (r.warranty ? " · 보증 " + r.warranty + "까지" : "")}>
            <div className="ws-inline">
              {[-1, 1].map((n) => (
                <button
                  key={n}
                  disabled={r.quantity + n < 0}
                  onClick={() =>
                    patch(r, {
                      quantity: r.quantity + n,
                      history: [
                        today + " · " + (n < 0 ? "출고" : "입고") + " → " + (r.quantity + n),
                        ...r.history,
                      ],
                    })
                  }
                >
                  {n < 0 ? "출고 −" : "입고 +"}
                </button>
              ))}
              <strong>재고 {r.quantity}</strong>
            </div>
            {r.quantity < r.minimum && <p className="warn">{r.minimum - r.quantity}개 보충 필요</p>}
            <details>
              <summary>재고 변동 내역</summary>
              {r.history.map((v, i) => (
                <p key={i}>{v}</p>
              ))}
            </details>
          </Card>
        )}
      </List>
    </>
  );
}
