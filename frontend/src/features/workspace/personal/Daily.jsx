import {tr} from "../../../shared/lib/locale";
import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {SuggestInput} from "../../../shared/ui/SuggestInput";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp, uid } from "../../apps/kit";
import { useHouse } from "../usePlan";
import { useDocument } from "../../dock/insights/Personal";
import { api } from "../../../shared/lib/api";
import { Pick } from "../../dock/panels/Shared";
import { ingredients } from "../../operations/inventory/house";
function Food({ house }) {
  const { owner, rows, today } = useApp(),
    client = useQueryClient();
  const [food, type] = useState(""),
    [amount, set] = useState(1),
    [unit, measure] = useState("개"),
    [due, end] = useState(today);
  const [people, count] = useState(2),
    [choice, pick] = useState(""),
    [shop, include] = useState(true),
    [busy, lock] = useState(false),
    [error, say] = useState("");
  const foods = house.data.foods;
  const results = rows
    .map((r) => {
      const needs = ingredients(r, people, foods);
      const soon =
        needs
          .map((v) => v.due)
          .filter(Boolean)
          .sort()[0] || "";
      return { ...r, name: r.title + (soon ? " · 기한 " + soon : " · 재고 일치 없음"), soon, needs };
    })
    .sort((a, b) => (a.soon || "9999").localeCompare(b.soon || "9999"));
  const recipe = results.find((r) => r.id === choice) || results[0];
  async function cook() {
    if (
      !await askUser(recipe.title + " " + people + "인분을 실제로 조리했나요? 저장한 재고에서 사용량을 차감합니다.")
    )
      return;
    lock(true);
    say("");
    try {
      const version = client.getQueryData(["workspace", owner, "recipes"]).revision;
      const result = await api("hub/home/meal", {
        method: "POST",
        body: JSON.stringify({
          recipe: recipe.id,
          version,
          revision: house.data.revision,
          servings: people,
          shopping: shop,
        }),
      });
      client.setQueryData(["home", owner], result.state);
      client.invalidateQueries({ queryKey: ["workspace", owner, "shopping"] });
      say("재고 " + result.used.length + "건 변경 · 장보기 " + result.added + "건 추가");
    } catch (e) {
      say(e.message);
      client.invalidateQueries({ queryKey: ["home", owner] });
      client.invalidateQueries({ queryKey: ["workspace", owner, "recipes"] });
    } finally {
      lock(false);
    }
  }
  return (
    <div className="hz-box">
      <small>
        레시피와 재료 이름과 단위가 같은 경우에만 연결합니다. 보유한 재료는 기한이 빠른 순으로 차감합니다.
      </small>
      <SuggestInput
        items={rows.flatMap(r=>r.ingredients.split("\n").map(line=>line.split("|")[0].trim()))}
        aria-label="재료 이름"
        placeholder="재료 이름"
        maxLength={80}
        value={food}
        onValueChange={next => type(next)}
      />
      <div className="pantry-quantity">
        <label>{tr("수량")}<input
          aria-label="재료 수량"
          type="number"
          value={amount}
          min={0}
          step="any"
          onChange={(e) => set(+e.target.value)}
        /></label>
        <label>{tr("단위")}<input aria-label="재료 단위" maxLength={30} value={unit} onChange={(e) => measure(e.target.value)} /></label>
        <label>{tr("사용 기한")}<DateField aria-label="사용 기한" type="date" value={due} onChange={(e) => end(e.target.value)} /></label>
      </div>
      <button
        disabled={!food.trim() || amount <= 0 || !due || house.saving}
        onClick={async () => {
          if (await house.save({ foods: [...foods, { id: uid(), name: food, due, amount, unit }] })) type("");
        }}
      >
        보유 재료 등록
      </button>
      <div className="hz-scroll">
        {[...foods]
          .sort((a, b) => a.due.localeCompare(b.due))
          .map((v) => (
            <div key={v.id} className="hz-line">
              <span>
                {v.name} · {v.amount}
                {v.unit} · {v.due} {v.due < today && "기한 지남"}
              </span>
              <button onClick={() => house.save({ foods: foods.filter((f) => f !== v) })}>재료 제거</button>
            </div>
          ))}
      </div>
      {recipe && (
        <>
          <label>
            조리 인분
            <input type="number" value={people} min={1} max={1000} onChange={(e) => count(+e.target.value)} />
          </label>
          <Pick label="재료 기한 순 식단 후보" value={recipe.id} items={results} set={pick} />
          {recipe.needs.length ? (
            recipe.needs.map((v, i) => (
              <small key={i}>
                {v.name} · 보유 {v.stock}
                {v.unit} / 필요 {+v.need.toFixed(3)}
                {v.unit} · 부족 {+v.missing.toFixed(3)}
                {v.unit} {v.due && v.due < today && "· 기한 지남"}
              </small>
            ))
          ) : (
            <small>재료별로 이름 | 양수 수량 | 단위를 입력한 레시피가 필요합니다.</small>
          )}
          <label>
            <input type="checkbox" checked={shop} onChange={(e) => include(e.target.checked)} />
            부족한 양 장보기에 추가
          </label>
          <button
            disabled={
              busy ||
              house.saving ||
              !recipe.needs.length ||
              !Number.isInteger(people) ||
              people < 1 ||
              people > 1000 ||
              recipe.needs.some((v) => v.due && v.due < today)
            }
            onClick={cook}
          >
            조리 완료 후 재고 반영
          </button>
        </>
      )}
      <small role="status">{error || house.message}</small>
    </div>
  );
}
export function Pantry() {
  const { owner } = useApp(),
    house = useHouse(owner);
  const [open, toggle] = useState(false);
  return (
    <details className="hz-plan" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>냉장고 재료와 인분별 식단</summary>
      {open && house.data && <Food house={house} />}
    </details>
  );
}

const sources = {
  kanban: "프로젝트 카드",
  calendar: "약속",
  tasks: "할 일",
  meetings: "회의",
  travel: "여행",
  wiki: "위키",
  assets: "물품",
};
function Links({ person, house }) {
  const { owner } = useApp();
  const [app, pick] = useState("calendar"),
    [id, select] = useState("");
  const q = useQuery({ queryKey: ["today", owner], queryFn: () => api("today?reading_version=true") });
  const groups = {
    calendar: useDocument("calendar").rows,
    kanban: useDocument("kanban").rows,
    meetings: useDocument("meetings").rows,
    travel: useDocument("travel").rows,
    wiki: useDocument("wiki").rows,
    assets: useDocument("assets").rows,
    tasks: q.data?.tasks || [],
  };
  const links = house.data.links,
    chosen = links[person.id] || [];
  const available = groups[app].filter((v) => !chosen.some((c) => c.app === app && c.id === v.id)),
    item = available.find((v) => v.id === id) || available[0];
  function save(next) {
    house.save({ links: { ...links, [person.id]: next } });
  }
  const records = chosen.map((v) => ({ v, row: groups[v.app]?.find((t) => t.id === v.id) }));
  return (
    <div className="hz-box">
      <small>
        선택한 원본의 번호만 내 연락처에 연결합니다. 원본을 열 수 없으면 내용은 표시되지 않습니다.
      </small>
      <Pick
        label="연결 종류"
        value={app}
        items={Object.entries(sources).map(([id, name]) => ({ id, name }))}
        set={(v) => {
          pick(v);
          select("");
        }}
      />
      <Pick
        label="연결 원본"
        items={available}
        value={item?.id || ""}
        set={select}
        empty={item ? null : "연결할 항목 없음"}
      />
      <button disabled={!item || house.saving} onClick={() => save([...chosen, { app, id: item.id }])}>
        이 사람에게 연결
      </button>
      {house.data.loans
        .filter((v) => v.contact === person.id)
        .map((v) => {
          const asset = groups.assets.find((r) => r.id === v.asset);
          return (
            asset && (
              <a key={v.id} className="ws-btn" href={"?app=assets&record=" + asset.id}>
                {asset.title} · {v.returned ? "반납 " + v.returned : "반납 예정 " + v.due}
              </a>
            )
          );
        })}
      {records
        .sort((a, b) => (a.row?.day || a.row?.due || "").localeCompare(b.row?.day || b.row?.due || ""))
        .map(({ v, row }) => (
          <div key={v.app + v.id} className="hz-line">
            <span>
              {row ? (
                <>
                  <b>
                    {sources[v.app]} · {row.title || row.name}
                  </b>
                  <small>
                    {[
                      row.day,
                      row.time,
                      row.due,
                      row.project,
                      row.stage,
                      v.app === "tasks" && (row.done ? "완료" : "할 일"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                  {v.app !== "tasks" && <a href={"?app=" + v.app + "&record=" + v.id}>원본 열기</a>}
                </>
              ) : (
                <small>원본에 접근할 수 없습니다.</small>
              )}
            </span>
            <button onClick={() => save(chosen.filter((c) => c !== v))}>연결만 제거</button>
          </div>
        ))}
      <small>{house.message}</small>
    </div>
  );
}
export function Connections() {
  const { owner, rows } = useApp(),
    house = useHouse(owner);
  const [id, pick] = useState(""),
    [open, show] = useState(false);
  const person = rows.find((r) => r.id === id) || rows[0];
  return (
    <details className="hz-plan" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>사람별 약속과 관련 기록</summary>
      <Pick label="기록을 모을 연락처" items={rows} value={person?.id || ""} set={pick} />
      {open && person && house.data && <Links key={person.id} person={person} house={house} />}
    </details>
  );
}
