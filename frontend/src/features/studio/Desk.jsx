import {ask as askUser} from "../../shared/core/confirm";
import {tr} from "../../shared/lib/locale.js";
import {Radio} from "../dock/insights/Resume"
import { useState } from "react";
import { useNavigate } from "react-router";
import { Plus, EyeOff, ArrowUp, Trash2 } from "lucide-react";
import { useCenter, write } from "../dock/center/useHub";
import { apps } from "../apps/catalog";
import { Section } from "../dock/center/Bridge";
import { catalog, clip, filter, newKey, pin, useIndex } from "./core";
import { make } from "./Builder";
export function ordered(names, f) {
  const head = [...new Set(f.desk?.favorites || [])];
  return [...head.filter((n) => names.includes(n)), ...names.filter((n) => !head.includes(n))].filter(
    (n) => !f.desk?.hidden.includes(n) || n === "배치",
  );
}
const actions = {
  app: "내 앱",
  tool: "기본 앱",
  page: "독 센터 메뉴",
  flow: "자동화 실행",
  macro: "매크로",
  link: "북마크",
  mask: "정보 가리기",
};
export function CustomBar() {
  const h = useCenter(),
    f = h.forge,
    navigate = useNavigate();
  async function run(b) {
    const k = b.target;
    if (b.action === "mask") return f.mask(!f.masked);
    if (b.action === "tool" && apps.some((a) => a.id === k)) return h.openTool(k);
    if (b.action === "app") return f.launch(k);
    if (b.action === "link") {
      const link = h.page.tabs.flatMap((t) => t.categories.flatMap((c) => c.links)).find((l) => l.id === k);
      if (link) return window.open(link.url, "_blank", "noopener,noreferrer");
    }
    if (b.action === "page" && menus.includes(k)) return h.setPanel(k);
    if (b.action === "macro") {
      const m = h.extra.macros?.find((v) => v.name === k);
      if (m)
        return h.perform(async () => {
          const { runMacro } = await import("../dock/center/Automation");
          await runMacro(h, navigate, m);
        });
    }
    if (b.action === "flow" && f.graphs.data?.graphs.some((v) => v.id === k)) {
      if (!await askUser("저장된 흐름을 실행할까요? 연결한 모델이나 알림 채널을 사용할 수 있습니다.")) return;
      return h.perform(async () => {
        await write("graphs/" + k, { revision: f.graphs.data.revision, value: 0 });
        await f.graphs.refetch();
        h.setPanel("자동화");
      }, "흐름을 실행했습니다.");
    }
    h.setPanel("배치");
  }
  const signal = f.graphs.data?.signals.find(
    (s) => Date.now() / 1000 - s.at < 600 && h.board.dashboard.data?.widgets?.some((w) => w.id === s.key),
  );
  const { track } = f.media;
  return (
    <>
      {track && (
        <Radio track={track} key={track.url}/>
      )}
      {f.masked && (
        <button className="statusbar-widget" onClick={() => f.mask(false)}>
          <EyeOff size={13} />
          가림 해제
        </button>
      )}
      {signal && (
        <button
          className="statusbar-widget"
          onClick={() => {
            h.board.showWidgets(true);
            h.board.setIntent({ action: "open", id: signal.key });
          }}
        >
          자동화 위젯 열기
        </button>
      )}
      {f.desk?.buttons.map((b, i) => (
        <button className="statusbar-widget" key={i} title={actions[b.action]} onClick={() => run(b)}>
          {b.title}
        </button>
      ))}
    </>
  );
}
export const menus = [
  "알림",
  "상태",
  "운영",
  "자동화",
  "활동",
  "전송",
  "배치",
  "세션",
  "북마크",
  "템플릿",
  "테마",
  "플러그인",
  "AI",
  "내 앱",
  "자료",
  "대시보드",
];
export function Customize() {
  const h = useCenter(),
    f = h.forge,
    d = f.desk,
    [action, choose] = useState("app"),
    [target, pick] = useState(""),
    [title, edit] = useState("");
  if (!d) return null;
  const options = {
    app: d.apps,
    tool: apps,
    flow: f.graphs.data?.graphs || [],
    page: menus.map((name) => ({ id: name, name })),
    macro: (h.extra.macros || []).map((m) => ({ id: m.name, name: m.name })),
    link: h.links,
    mask: [],
  }[action];
  const selected = options.find((v) => v.id === target);
  function toggle(k, v) {
    f.save({ [k]: d[k].includes(v) ? d[k].filter((i) => i !== v) : [...d[k], v] });
  }
  function up(k, list, index) {
    const next = [...list];
    next.splice(index - 1, 0, ...next.splice(index, 1));
    f.save({ [k]: next });
  }
  return (
    <>
      <Section name="하단바 버튼과 화면 공유">
        <div className="fg">
          {d.buttons.map((b, i) => (
            <div className="hc-row" key={i}>
              <strong>{b.title}</strong>
              <small>{actions[b.action]}</small>
              <button disabled={!i} aria-label={tr("앞으로")} onClick={() => up("buttons", d.buttons, i)}>
                <ArrowUp size={14} />
              </button>
              <button onClick={() => f.save({ buttons: d.buttons.filter((v) => v !== b) })}>{tr("삭제")}</button>
            </div>
          ))}
          <div className="fg-pair">
            <select
              aria-label="버튼 기능"
              value={action}
              onChange={(e) => {
                choose(e.target.value);
                pick("");
              }}
            >
              {Object.entries(actions).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            {action !== "mask" && (
              <select aria-label="버튼 대상" value={target} onChange={(e) => pick(e.target.value)}>
                <option value="">대상 선택</option>
                {options.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}
            <input
              placeholder="버튼 이름"
              maxLength={16}
              value={title}
              onChange={(e) => edit(e.target.value)}
            />
            <button
              disabled={d.buttons.length >= 8 || (!selected && action !== "mask")}
              onClick={() =>
                f.save({
                  buttons: [
                    ...d.buttons,
                    {
                      title: title.trim() || (selected?.title || selected?.name || "가리기").slice(0, 16),
                      target,
                      action,
                    },
                  ],
                })
              }
            >
              <Plus size={13} />
              하단바에 추가
            </button>
          </div>
          <div className="hc-row">
            {Object.entries({
              links: "북마크",
              cards: "위젯 본문",
              notes: "앱 작업 영역",
              art: "배경 그림",
            }).map(([k, label]) => (
              <label key={k}>
                <input type="checkbox" checked={d.mask.includes(k)} onChange={() => toggle("mask", k)} />
                {label}
              </label>
            ))}
          </div>
          <small>이 창의 선택한 영역만 가립니다. 대화상자와 다른 창은 별개입니다.</small>
          <button
            onClick={() => {
              f.mask(!f.masked);
              h.setPanel("");
            }}
          >
            {f.masked ? "가림 해제" : "선택 영역 가리기"}
          </button>
        </div>
      </Section>
      <Section name="독 센터 메뉴 고정과 숨김">
        <div className="fg">
          {[...d.favorites, ...menus.filter((n) => !d.favorites.includes(n))].map((n, i) => (
            <div key={n} className="hc-row">
              <strong>{n}</strong>
              <button aria-pressed={d.favorites.includes(n)} onClick={() => toggle("favorites", n)}>
                {tr("고정")}
              </button>
              {d.favorites.includes(n) && (
                <button disabled={!i} onClick={() => up("favorites", d.favorites, i)}>
                  {tr("위로")}
                </button>
              )}
              {n !== "배치" && (
                <button aria-pressed={d.hidden.includes(n)} onClick={() => toggle("hidden", n)}>
                  {d.hidden.includes(n) ? "다시 표시" : "숨김"}
                </button>
              )}
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}
export function Basket() {
  const h = useCenter(),
    f = h.forge,
    d = f.desk,
    q = useIndex(h),
    [term, search] = useState(""),
    [source, scope] = useState("all"),
    [batch, select] = useState([]),
    [limit, more] = useState(30);
  if (!d) return null;
  const list = filter(catalog(h, q.data, source), term),
    items = d.basket;
  const chosen = batch.map((v) => v.clip);
  const add = async () => {
    if (await f.save({ basket: [...items, ...chosen] })) select([]);
  };
  const text = items.map((v) => v.title + "\n" + v.detail).join("\n\n");
  return (
    <Section name={"작업 바구니 · " + items.length + "개"}>
      <div className="fg">
        <div className="hc-row">
          <select aria-label="자료 범위" value={source} onChange={(e) => scope(e.target.value)}>
            {Object.entries({
              all: "전체",
              links: "북마크",
              widgets: "위젯",
              records: "앱 기록",
              ...Object.fromEntries(d.apps.map((a) => [a.id, a.name])),
            }).map(([id, l]) => (
              <option key={id} value={id}>
                {l}
              </option>
            ))}
          </select>
          <input
            placeholder="북마크, 메모, 위젯 검색"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <button onClick={() => pin(h, term, source)}>검색 위젯 만들기</button>
        </div>
        <div className="fg-scroll fg-picks">
          {list.slice(0, limit).map((r, i) => {
            const id = r.source + r.id + r.title,
              has = batch.some((b) => b.id === id);
            return (
              <label key={i}>
                <input
                  type="checkbox"
                  checked={has}
                  onChange={() =>
                    select(has ? batch.filter((b) => b.id !== id) : [...batch, { id, clip: clip(r) }])
                  }
                />
                {r.title}
                <small>{r.source}</small>
              </label>
            );
          })}
          {list.length > limit && <button onClick={() => more(limit + 50)}>{tr("더 보기")}</button>}
        </div>
        <div className="hc-row">
          <button
            onClick={() =>
              select(
                list
                  .slice(0, 150 - items.length)
                  .map((r) => ({ id: r.source + r.id + r.title, clip: clip(r) })),
              )
            }
          >
            검색 결과 일괄 선택
          </button>
          <button onClick={() => select([])}>해제</button>
          <button
            disabled={!batch.length || items.length + batch.length > 150}
            className="hc-main"
            onClick={add}
          >
            {tr("선택")} {batch.length}개 담기
          </button>
        </div>
        {items.map((r, i) => (
          <div className="hc-row" key={i}>
            <small>{r.source}</small>
            <b>{r.title}</b>
            <button
              aria-label="바구니에서 제거"
              onClick={() => f.save({ basket: items.filter((v) => v !== r) })}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
        {!!items.length && (
          <div className="hc-row">
            <button onClick={() => h.perform(() => navigator.clipboard.writeText(text), "복사했습니다.")}>
              모두 복사
            </button>
            <button
              onClick={() => h.askAI({ question: "묶은 자료를 요약해 줘", context: text.slice(0, 9000) })}
            >
              AI 요약 검토
            </button>
            <button
              onClick={async () => {
                const a = make(
                  "바구니 모음",
                  ["제목", "내용", "출처"].map((name) => ({
                    id: newKey(),
                    name,
                    type: "text",
                    option: "",
                  })),
                );
                a.rows = items.map((i) => ({
                  id: newKey(),
                  values: {
                    [a.fields[0].id]: i.title,
                    [a.fields[1].id]: i.detail,
                    [a.fields[2].id]: i.source,
                  },
                }));
                if (await f.save({ apps: [...d.apps, a] })) f.launch(a.id);
              }}
            >
              내 앱으로 변환
            </button>
            <button
              onClick={async () => await askUser("바구니를 비울까요? 원본은 유지됩니다.") && f.save({ basket: [] })}
            >
              비우기
            </button>
          </div>
        )}
      </div>
    </Section>
  );
}
