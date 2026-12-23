import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { newKey } from "../../studio/core";
import { Select, launch } from "../../dock/tools/Tools";
import { useCenter } from "../../dock/center/useHub";
import { endpoints, metricsFor } from "../../dock/center/Surface";
import { blank, metric } from "../../../modules/custom/model";
import { apps } from "../../apps/catalog";
import { Chart, types, findServer, hours, cardFields } from "./Chart";
export function draftFromBookmark(h, row) {
  const l = h.page.tabs.flatMap((t) => t.categories.flatMap((c) => c.links)).find((x) => x.id === row.id);
  if (!l) throw Error("북마크가 사라졌습니다.");
  const catalog = h.board.catalog.data;
  if (!catalog?.["custom.canvas"]) throw Error("커스텀 위젯을 활성화하세요.");
  const binding = h.studio.data?.bindings?.[l.id];
  const ids = [binding?.server, row.service, ...(h.extra.bindings?.[l.id] || [])];
  const s = endpoints(h).find((s) => ids.includes(s.id));
  const fields = metricsFor(s),
    host = new URL(l.url, location.origin).hostname;
  const blocks = fields.length
    ? [...fields]
        .sort(([a], [b]) => Number(b === binding?.field) - Number(a === binding?.field))
        .slice(0, 4)
        .map((f, i) => ({
          ...blank(s.provider, i, catalog),
          ...metric(f),
          server: s.id,
          ...(s.provider === "prometheus" && binding?.query ? { content: binding.query } : {}),
        }))
    : [{ ...blank("text", 0, catalog), label: l.name.slice(0, 40), content: host || l.name }];
  blocks[0] = { ...blocks[0], action: "bookmark", target: l.id };
  launch(h, l.name, blocks, blocks.length > 1 ? 2 : 1);
}
const tabs = ["분석", "추이", "변환", "진단", "컨테이너"];
const actions = ["기본", "확대", "설정", "새로고침", "추이", "진단"];
export function Policy() {
  const h = useCenter(),
    p = h.plus.prefs;
  const items = [...h.widgets.map((w) => ({ id: "widget-" + w.id, name: w.name, w })), ...apps];
  const entry = items.find((v) => v.id === h.plus.configure) || items[0];
  return (
    <>
      <Select label="설정할 카드" value={entry.id} items={items} set={h.plus.setConfigure} />
      <PolicyForm key={entry.id} entry={entry} original={p.tiles[entry.id] || {}} />
    </>
  );
}
function PolicyForm({ entry, original }) {
  const h = useCenter(),
    p = h.plus.prefs,
    s = findServer(h, entry.w),
    fields = cardFields(s, entry.w);
  const [v, set] = useState(original),
    [time, t] = useState(p.horizon),
    [clock, display] = useState(p.show_time);
  const setProp = (k, x) => set((v) => ({ ...v, [k]: x }));
  const select = (label, key, items) => (
    <Select
      key={key}
      label={label}
      items={items}
      value={v[key] ?? (items[0]?.id || items[0])}
      set={(x) => setProp(key, x)}
    />
  );
  const disabled = !s,
    choices = disabled ? ["기본", "확대", "설정"] : actions;
  const data = [14, 21, 38, 23, 31, 42, 51, 40, 26, 42, 65, 47].map((v, i) => [
    Math.floor(Date.now() / 1000) - (12 - i) * 600,
    v,
  ]);
  const selected = v.tabs ?? tabs;
  const tile = { ...v, field: fields.find(([k]) => k === v.field)?.[0] || fields[0]?.[0] || "" };
  return (
    <>
      <div className="pd-row">
        {select("표시 조건", "condition", [
          "항상",
          "장애",
          "재생 중",
          ...(s ? ["기준 이상", "기준 이하"] : []),
        ])}
        <label>
          <input type="checkbox" checked={!!v.hover} onChange={(e) => setProp("hover", e.target.checked)} />
          제목에 머무르면 미리보기
        </label>
      </div>
      {v.condition === "재생 중" && <small>다른 화면에서 시작한 음악이 재생되면 표시됩니다.</small>}
      {s && (
        <>
          <div className="pd-row">
            {select(
              "표시할 수치",
              "field",
              fields.map(([id, name]) => ({ id, name })),
            )}
            {v.condition?.startsWith("기준") && (
              <label>
                {tr("기준값")}
                <input
                  type="number"
                  value={v.threshold ?? 80}
                  onChange={(e) => setProp("threshold", +e.target.value)}
                />
              </label>
            )}
            {select("차트 모양", "chart", types)}
            <label>
              {tr("단위")}
              <input maxLength={14} value={v.unit || ""} onChange={(e) => setProp("unit", e.target.value)} />
            </label>
            <label>
              게이지 최댓값
              <input
                type="number"
                min={1}
                value={v.maximum ?? 100}
                onChange={(e) => setProp("maximum", Math.max(1, +e.target.value))}
              />
            </label>
          </div>
          <div className="pd-row">
            <label>
              VM 연결 그룹
              <input
                maxLength={24}
                value={v.group || ""}
                placeholder="예) 홈랩"
                onChange={(e) => setProp("group", e.target.value)}
              />
            </label>
            {select("선택한 VM 따라가기", "follow", [
              "기본",
              "CPU",
              "메모리",
              "가동 상태",
              "네트워크 수신",
              "네트워크 송신",
              "기록",
            ])}
          </div>
          <small>
            Proxmox 카드의 분석 탭에서 VM을 선택하면 같은 그룹의 카드가 따라갑니다. 그룹을 비우면 같은 서버를
            사용합니다. VM을 선택하면 해당 값이 차트보다 우선합니다.
          </small>
        </>
      )}
      <div className="pd-row">
        {select("제목 클릭", "click", choices)}
        {select("두 번 클릭", "double", choices)}
        {select("오른쪽 클릭", "menu", choices)}
      </div>
      {entry.w && (
        <details>
          <summary>상세 탭 구성</summary>
          {tabs.map((k, i) => (
            <div key={k} className="pd-row">
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(k)}
                  onChange={(e) =>
                    setProp("tabs", e.target.checked ? [...selected, k] : selected.filter((n) => n !== k))
                  }
                />
                {k}
              </label>
              <input
                aria-label={k + " 탭 이름"}
                value={v.captions?.["t" + i] || ""}
                maxLength={30}
                placeholder={k}
                onChange={(e) => {
                  const captions = { ...v.captions };
                  if (e.target.value.trim()) captions["t" + i] = e.target.value;
                  else delete captions["t" + i];
                  setProp("captions", captions);
                }}
              />
            </div>
          ))}
          <small>서비스가 지원하는 탭만 표시합니다.</small>
        </details>
      )}
      <div className="pd-row">
        <Select label="공통 시간 범위" items={Object.keys(hours)} value={time} set={t} />
        <label>
          <input type="checkbox" checked={clock} onChange={(e) => display(e.target.checked)} />
          상단에 시간 선택 표시
        </label>
      </div>
      <article className="nx-example">
        <b>{entry.name} · 적용 전 미리보기</b>
        {v.chart && v.chart !== "기본" ? (
          <Chart type={v.chart} name="예시 데이터" data={data} maximum={v.maximum} unit={v.unit} />
        ) : (
          <p>
            제목 클릭 · {v.click || "기본"} / 표시 · {v.condition || "항상"}
          </p>
        )}
        <small>표시할 탭 · {selected.map((k) => v.captions?.["t" + tabs.indexOf(k)] || k).join(" · ")}</small>
      </article>
      <div className="pd-row">
        <button
          onClick={() => {
            set(original);
            t(p.horizon);
            display(p.show_time);
          }}
        >
          변경 취소
        </button>
        <button onClick={() => set({})}>카드 기본값</button>
        <button
          onClick={async () => {
            if (
              await h.plus.save({ tiles: { ...p.tiles, [entry.id]: tile }, horizon: time, show_time: clock })
            )
              h.plus.setRange("");
          }}
        >
          설정 일괄 적용
        </button>
      </div>
    </>
  );
}
export function Templates() {
  const h = useCenter(),
    p = h.plus.prefs,
    items = h.widgets.filter((w) => w.widget_type === "custom.canvas");
  const [id, choose] = useState(""),
    [title, name] = useState(""),
    [input, edit] = useState("HOST=nas\nVM=101\nNIC=eth0");
  const w = items.find((v) => v.id === id) || items[0];
  if (!w) return <small>커스텀 위젯을 먼저 저장하세요.</small>;
  const params = Object.fromEntries(
    input
      .split("\n")
      .filter((l) => l.includes("="))
      .map((l) => [l.split("=")[0].trim(), l.slice(l.indexOf("=") + 1).trim()])
      .filter(([k, v]) => /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k) && v && v.length <= 80),
  );
  const expand = (s) =>
    s?.replace(/\{\{(\w+)\}\}/g, (all, k) => (Object.hasOwn(params, k) ? params[k] : all));
  const begin = () =>
    launch(
      h,
      expand(title || w.name),
      w.config.blocks.map((b) => ({
        ...b,
        label: expand(b.label).slice(0, 40),
        content: expand(b.content) || "",
      })),
      w.config.columns,
    );
  return (
    <>
      <Select label="원본 종합 위젯" value={w.id} items={items} set={choose} />
      <small>
        원본의 지표명, 텍스트 또는 PromQL에 {"{{HOST}}"}처럼 넣으세요. 아래 값으로 치환한 사본을 열어 서버를
        선택할 수 있습니다.
      </small>
      <label>
        {tr("사본 이름")}
        <input value={title} maxLength={80} placeholder={w.name} onChange={(e) => name(e.target.value)} />
      </label>
      <label>
        변수 · 한 줄에 이름=값
        <textarea rows={4} value={input} maxLength={1000} onChange={(e) => edit(e.target.value)} />
      </label>
      {w.config.blocks.map((b, i) => (
        <small key={i}>
          {expand(b.label)} · {expand(b.content) || b.field}
        </small>
      ))}
      <div className="pd-row">
        <button onClick={begin}>사본 편집</button>
        <button
          disabled={!Object.keys(params).length}
          onClick={() =>
            h.plus.save({
              recipes: { ...p.recipes, [newKey()]: { widget: w.id, name: title || w.name, params } },
            })
          }
        >
          변수 세트 저장
        </button>
      </div>
      {Object.entries(p.recipes).map(([k, r]) => (
        <div className="pd-row" key={k}>
          <button
            disabled={!items.some((v) => v.id === r.widget)}
            onClick={() => {
              choose(r.widget);
              name(r.name);
              edit(
                Object.entries(r.params)
                  .map((pair) => pair.join("="))
                  .join("\n"),
              );
            }}
          >
            {r.name}
          </button>
          <Remove field="recipes" id={k} />
        </div>
      ))}
    </>
  );
}
export function Remove({ field, id }) {
  const h = useCenter();
  return (
    <button
      onClick={() => {
        const x = { ...h.plus.prefs[field] };
        delete x[id];
        h.plus.save({ [field]: x });
      }}
    >
      {tr("삭제")}
    </button>
  );
}
