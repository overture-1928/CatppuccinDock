import { useState } from "react";
import { useCenter } from "./useHub";
import { apps } from "../../apps/catalog";
import { Section } from "./Bridge";
import { Picker, Multi, Remove } from "../appearance/Customize";
import { endpoints, metricsFor, launch, chord } from "./Surface";

const modes = [
  ["bookmarks", "북마크"],
  ["today", "캘린더"],
  ["widgets", "위젯"],
  ["tools", "앱"],
].map(([id, name]) => ({ id, name }));
const names = { view: "화면", app: "앱", tab: "북마크 탭", macro: "매크로", shield: "화면 보호" };
const items = (list) => list.map((name) => ({ name, id: name }));
export function InputSettings() {
  const h = useCenter(),
    [trigger, key] = useState(""),
    [kind, type] = useState("view"),
    [target, pick] = useState("");
  const options = {
    app: apps,
    tab: h.page.tabs,
    view: modes,
    macro: items((h.extra.macros || []).map((m) => m.name)),
    shield: items(["화면 보호"]),
  };
  const rules = h.extra.inputs || [];
  const save = (inputs) => h.saveExtra({ inputs });
  return (
    <Section name="단축키 · 제스처 · 화면 보호">
      <div className="hc-row">
        <button
          onClick={() => {
            h.setPanel("");
            h.setShield(true);
          }}
        >
          화면 보호 켜기
        </button>
        <small>Esc로 해제 · 이 창의 콘텐츠를 가립니다.</small>
      </div>
      {rules.map((r) => (
        <div key={r.trigger} className="hc-row">
          <kbd>{r.trigger}</kbd>
          <span>
            {names[r.kind]} · {options[r.kind].find((i) => i.id === r.target)?.name || "삭제됨"}
          </span>
          <Remove label="단축키" onClick={() => save(rules.filter((x) => x !== r))} />
        </div>
      ))}
      <div className="hc-pair">
        <label>
          키 조합
          <input
            readOnly
            placeholder="Ctrl, Alt, ⌘ 조합 입력"
            value={trigger.includes("+") ? trigger : ""}
            onKeyDown={(e) => {
              if (
                (e.ctrlKey || e.altKey || e.metaKey) &&
                !e.isComposing &&
                !/^(Alt|Shift|Control|Meta)/.test(e.code)
              ) {
                e.preventDefault();
                key(chord(e));
              }
            }}
          />
        </label>
        <Picker
          label="또는 드래그"
          items={items(
            ["우클릭", "두 손가락"].flatMap((t) => ["왼쪽", "오른쪽", "위", "아래"].map((d) => t + " " + d)),
          )}
          value={trigger.includes("+") ? "" : trigger}
          onChange={key}
        />
      </div>
      <div className="hc-pair">
        <Picker
          label="실행 동작"
          items={Object.entries(names).map(([id, name]) => ({ id, name }))}
          value={kind}
          onChange={(v) => {
            type(v || "view");
            pick("");
          }}
        />
        <Picker label="연결 대상" items={options[kind]} value={target} onChange={pick} />
      </div>
      <button
        disabled={!target || !trigger}
        onClick={() => save([...rules.filter((r) => r.trigger !== trigger), { trigger, kind, target }])}
      >
        {rules.some((r) => r.trigger === trigger) ? "기존 동작 교체" : "입력 동작 저장"}
      </button>
      <small>브라우저에서 예약한 키 조합과 터치 제스처는 동작하지 않을 수 있습니다.</small>
    </Section>
  );
}
function Rule({ widget }) {
  const h = useCenter(),
    dynamic = h.extra.dynamic || {},
    original = dynamic[widget.id];
  const servers = endpoints(h).filter((s) => metricsFor(s).length);
  const [ids, set] = useState(
      original?.servers || servers.filter((s) => widget.integration_id === s.id).map((s) => s.id),
    ),
    [field, pick] = useState(original?.field || "");
  const selected = servers.filter((s) => ids.includes(s.id));
  const [promql, changeQuery] = useState(original?.promql || widget.config?.query || "");
  const hasProm = selected.some((s) => s.provider === "prometheus");
  const choices = metricsFor(selected[0])
    .filter(([id]) => selected.every((s) => metricsFor(s).some(([k]) => id === k)))
    .map(([id, name]) => ({ id, name }));
  return (
    <>
      <Multi
        items={servers}
        value={ids}
        set={(v) => {
          set(v);
          pick("");
        }}
        limit={40}
      />
      {hasProm && (
        <label>
          PromQL
          <input
            maxLength={1024}
            placeholder="sum(up)"
            value={promql}
            onChange={(e) => changeQuery(e.target.value)}
          />
        </label>
      )}
      <Picker
        label="표시 항목"
        items={[...choices, { id: "details", name: "상세 목록 · 로그" }]}
        placeholder="요약"
        value={field}
        onChange={pick}
      />
      <div className="hc-row">
        <button
          disabled={!selected.length}
          onClick={() =>
            h.saveExtra({
              dynamic: { ...dynamic, [widget.id]: { servers: ids, field, promql: hasProm ? promql : "" } },
            })
          }
        >
          공통 서버 연결
        </button>
        {original && (
          <button
            onClick={() => {
              const next = { ...dynamic };
              delete next[widget.id];
              h.saveExtra({ dynamic: next });
            }}
          >
            원래 위젯 복원
          </button>
        )}
      </div>
    </>
  );
}
export function Windows() {
  const h = useCenter(),
    [widget, select] = useState(""),
    [screen, set] = useState(""),
    [item, pick] = useState("");
  const active = h.widgets.find((w) => w.id === widget);
  return (
    <>
      <Section name="공통 서버 · 북마크에 반응하는 위젯">
        <small>
          북마크 화면에 배치한 위젯을 선택하세요. 같은 서버를 선택한 위젯은 상단 선택기에 함께 반응합니다.
          북마크 상세에서 서버를 연결하면 마우스를 올린 동안 해당 서버로 바뀝니다.
        </small>
        <Picker
          label="대상 위젯"
          items={h.widgets.map((w) => ({
            ...w,
            name: w.name + (h.extra.dynamic?.[w.id] ? " · 연결됨" : ""),
          }))}
          value={widget}
          onChange={select}
        />
        {active && <Rule key={widget} widget={active} />}
      </Section>
      <Section name="독립 창 · 모니터별 배치">
        <div className="hc-row">
          <Picker
            label="앱 또는 위젯"
            items={[...h.widgets.map((w) => ({ ...w, id: "widget-" + w.id })), ...apps]}
            value={item}
            onChange={pick}
          />
          <button disabled={!item} onClick={() => launch(item)}>
            독립 창 열기
          </button>
        </div>
        <div className="hc-row">
          <Picker
            label="창 전용 배치"
            items={items(h.settings.presets.map((p) => p.name))}
            value={screen}
            onChange={set}
            placeholder="기본 배치"
          />
          <button
            onClick={() => {
              h.setScreen(screen);
              h.setPanel("");
            }}
          >
            이 창에 적용
          </button>
          <button onClick={() => launch("", screen)}>새 독 열기</button>
        </div>
        <small>저장한 배치로 창을 열고 원하는 모니터로 이동하세요. 편집 중에는 기본 배치가 표시됩니다.</small>
      </Section>
    </>
  );
}
