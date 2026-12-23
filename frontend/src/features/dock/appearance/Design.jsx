import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { Picker, Multi, Remove } from "./Customize";
import { appName, Section } from "../center/Bridge";
import { connections } from "../../../modules/custom/model";
import { downloadText } from "../../bookmarks/collections";
import { arrange } from "./arrange";
import { remember, stored } from "../../../shared/core/storage";

function Alignment() {
  const h = useCenter(),
    { query, update } = h.board.bookmarks;
  const tiles = query.data?.tiles || [];
  const [ids, set] = useState([]),
    [name, title] = useState(""),
    [gap, space] = useState(0),
    [plan, draw] = useState(null),
    [error, fail] = useState("");
  const groups = h.extra.groups || [];
  const label = (id) => h.widgets.find((w) => "widget-" + w.id === id)?.name || appName(id);
  const select = (value) => {
    set(value);
    draw(null);
    fail("");
  };
  function preview(mode, x = 0, y = 0) {
    try {
      fail("");
      draw({ revision: query.data.revision, tiles: arrange(plan?.tiles || tiles, ids, mode, gap, x, y) });
    } catch (e) {
      fail(e.message);
    }
  }
  const shown = plan?.tiles || tiles;
  return (
    <>
      <label>
        <input
          type="checkbox"
          checked={!!h.extra.freeGrid}
          onChange={(e) => h.saveExtra({ freeGrid: e.target.checked })}
        />
        자유 배치 · 세로 빈칸 유지
      </label>
      <small>
        현재 기기의 기본 배치를 편집합니다. 잠긴 위젯은 움직이지 않습니다. 위치 고정 모드와 좁은 화면에서는
        보이는 순서가 달라질 수 있습니다.
      </small>
      {groups.map((g, i) => (
        <div key={i} className="hc-row">
          <button onClick={() => select(g.ids.filter((id) => tiles.some((t) => t.i === id && !t.locked)))}>
            {g.name} · {g.ids.length}
          </button>
          <Remove label={g.name} onClick={() => h.saveExtra({ groups: groups.filter((v) => v !== g) })} />
        </div>
      ))}
      {!!tiles.length && (
        <div className="alignment-preview">
          {shown.map((t) => (
            <button
              key={t.i}
              disabled={t.locked}
              title={label(t.i)}
              aria-pressed={ids.includes(t.i)}
              style={{
                gridColumn: t.x + 1 + " / span " + t.w,
                gridRow: Math.min(500, t.y) + 1 + " / span " + t.h,
              }}
              onClick={() => select(ids.includes(t.i) ? ids.filter((i) => i !== t.i) : [...ids, t.i])}
            >
              {label(t.i)}
            </button>
          ))}
        </div>
      )}
      {!tiles.length && <small>하단 연필에서 위젯을 먼저 배치하세요.</small>}
      <div className="hc-row">
        <button onClick={() => select(tiles.filter((r) => !r.locked).map((r) => r.i))}>{tr("전체 선택")}</button>
        <button onClick={() => select([])}>{tr("선택 해제")}</button>
        <label>
          간격
          <select value={gap} onChange={(e) => space(+e.target.value)}>
            {[0, 1, 2, 3].map((v) => (
              <option key={v} value={v}>
                {v}{tr("칸")}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="hc-row">
        {[
          ["row", "가로 균등"],
          ["column", "세로 정렬"],
          ["size", "크기 통일"],
        ].map(([id, label]) => (
          <button disabled={!ids.length} key={id} onClick={() => preview(id)}>
            {label}
          </button>
        ))}
        {[
          [0, -1, "↑"],
          [0, 1, "↓"],
          [-1, 0, "←"],
          [1, 0, "→"],
        ].map(([x, y, d]) => (
          <button key={d} disabled={!ids.length} onClick={() => preview("move", x, y)}>
            {d}
          </button>
        ))}
      </div>
      {error && <small role="alert">{error}</small>}
      {plan && (
        <div className="hc-row">
          <button onClick={() => draw(null)}>변경 취소</button>
          <button
            className="hc-main"
            disabled={update.isPending}
            onClick={() =>
              h.perform(async () => {
                await update.mutateAsync(plan);
                draw(null);
              })
            }
          >
            배치 적용
          </button>
        </div>
      )}
      <div className="hc-row">
        <input
          maxLength={80}
          aria-label={tr("묶음 이름")}
          placeholder={tr("묶음 이름")}
          value={name}
          onChange={(e) => title(e.target.value)}
        />
        <button
          disabled={!name.trim() || ids.length < 2 || ids.length > 64}
          onClick={async () => {
            if (
              await h.saveExtra({
                groups: [...groups.filter((g) => g.name !== name.trim()), { ids, name: name.trim() }],
              })
            )
              title("");
          }}
        >
          선택 묶기
        </button>
      </div>
    </>
  );
}

export function LayoutTools() {
  return (
    <Section name="위젯 묶음 · 정렬과 간격">
      <Alignment />
    </Section>
  );
}

export function TemplateFiles() {
  const h = useCenter(),
    [draft, set] = useState(null),
    [error, fail] = useState(""),
    rows = h.settings.templates;
  async function share(row) {
    const config = structuredClone(row.config);
    for (const b of config.blocks) b.server = "";
    if (!await askUser("연결 ID는 제거됩니다. 직접 쓴 텍스트와 쿼리 내용은 파일에 포함됩니다. 내보낼까요?")) return;
    downloadText(
      JSON.stringify({ format: "CatppuccinDock.template/1", name: row.name, config }, null, 2),
      "application/json",
      "widget.json",
    );
  }
  async function load(file) {
    set(null);
    fail("");
    if (!file) return;
    try {
      if (file.size > 262144) throw Error();
      const r = JSON.parse(await file.text());
      if (
        r.format !== "CatppuccinDock.template/1" ||
        !Array.isArray(r.config.blocks) ||
        !r.config.blocks.length ||
        r.config.blocks.length > 64 ||
        typeof r.name !== "string"
      )
        throw Error();
      for (const b of r.config.blocks) {
        if (!b || typeof b.kind !== "string" || typeof b.label !== "string" || typeof b.content !== "string")
          throw Error();
        b.server = "";
      }
      set({ name: r.name, config: r.config });
    } catch {
      fail("독에서 내보낸 위젯 템플릿 JSON을 선택하세요.");
    }
  }
  return (
    <Section name="위젯 템플릿 가져오기 · 내보내기">
      {rows.map((row) => (
        <button key={row.name} onClick={() => share(row)}>
          {row.name} · JSON 다운로드
        </button>
      ))}
      <label>
        템플릿 파일
        <input type="file" accept=".json" onChange={(e) => load(e.target.files[0])} />
      </label>
      {error && <small role="alert">{error}</small>}
      {draft && (
        <>
          <label>
            가져올 이름
            <input value={draft.name} onChange={(e) => set({ ...draft, name: e.target.value })} />
          </label>
          <small>내용과 쿼리를 확인한 후 이 계정의 데이터 소스를 직접 선택하세요.</small>
          {draft.config.blocks.map((b, i) => {
            const options = connections(h.board.catalog.data || {}, b.kind);
            return (
              <div className="hc-card" key={i}>
                <strong>
                  {b.kind} · {b.label}
                </strong>
                <small>{b.content}</small>
                {options && (
                  <Picker
                    label={tr("연결")}
                    value={b.server}
                    items={Object.entries(options).map(([id, name]) => ({ id, name }))}
                    onChange={(server) => {
                      const copy = structuredClone(draft);
                      copy.config.blocks[i].server = server;
                      set(copy);
                    }}
                  />
                )}
              </div>
            );
          })}
          <button
            disabled={!draft.name.trim() || rows.some((t) => t.name === draft.name)}
            onClick={async () => {
              if (await h.save({ templates: [...rows, draft] })) set(null);
            }}
          >
            내 템플릿에 저장
          </button>
        </>
      )}
    </Section>
  );
}

export function Personalize() {
  const h = useCenter();
  const [transition, set] = useState(h.extra.transition || "slide"),
    [speed, change] = useState(h.extra.speed || 100);
  return (
    <Section name="전환 효과와 속도">
      <div className="hc-pair">
        <label>
          화면 전환
          <select value={transition} onChange={(e) => set(e.target.value)}>
            <option value="slide">밀기</option>
            <option value="fade">페이드</option>
            <option value="zoom">확대 · 축소</option>
            <option value="off">효과 끄기</option>
          </select>
        </label>
        <label>
          속도 · {speed}%
          <input
            type="range"
            min="40"
            max="200"
            step="10"
            value={speed}
            onChange={(e) => change(+e.target.value)}
          />
        </label>
      </div>
      <small>상단 메뉴와 하단 탭에 함께 적용됩니다. 기존 동작 줄이기 설정을 따릅니다.</small>
      <button onClick={() => h.saveExtra({ transition, speed })}>전환 효과 저장</button>
    </Section>
  );
}
function Rules() {
  const h = useCenter(),
    [days, pick] = useState([1, 2, 3, 4, 5]);
  const rules = h.extra.routines || [];
  return (
    <>
      <small>
        목록 위쪽부터 처음 맞는 조건을 적용합니다. 시작과 끝이 같으면 하루 종일 적용합니다. 자동 선택 뒤에도
        직접 탭을 바꿀 수 있습니다.
      </small>
      {rules.map((r, i) => (
        <div className="hc-card" key={i}>
          <div className="hc-row">
            <strong>
              {r.name} {h.routine === r ? "· 적용 중" : ""}
            </strong>
            {i > 0 && (
              <button onClick={() => h.saveExtra({ routines: [r, ...rules.filter((v) => v !== r)] })}>
                맨 위로
              </button>
            )}
            <Remove label={r.name} onClick={() => h.saveExtra({ routines: rules.filter((v) => v !== r) })} />
          </div>
          <small>
            {r.days.map((d) => "일월화수목금토"[d]).join(" ")} · {r.start}–{r.end} ·{" "}
            {h.raw.tabs.find((t) => t.id === r.tab)?.name} {r.preset}
          </small>
        </div>
      ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const next = { ...Object.fromEntries(new FormData(form)), days };
          if (await h.saveExtra({ routines: [...rules, next] })) form.reset();
        }}
      >
        <label>
          규칙 이름
          <input name="name" required placeholder="평일 아침" />
        </label>
        <div className="hc-row">
          {Array.from("일월화수목금토").map((x, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={days.includes(i)}
              onClick={() => pick(days.includes(i) ? days.filter((d) => d !== i) : [...days, i])}
            >
              {x}
            </button>
          ))}
        </div>
        <div className="hc-pair">
          <label>
            {tr("시작")}
            <DateField name="start" type="time" defaultValue="09:00" required />
          </label>
          <label>
            {tr("종료")}
            <DateField name="end" type="time" defaultValue="18:00" required />
          </label>
          <label>
            계절
            <select name="season">
              <option value="">항상</option>
              <option value="spring">봄</option>
              <option value="summer">여름</option>
              <option value="autumn">가을</option>
              <option value="winter">겨울</option>
            </select>
          </label>
          <label>
            날씨
            <select name="weather">
              <option value="">무관</option>
              <option value="clear">맑음</option>
              <option value="cloud">구름 · 안개</option>
              <option value="rain">비 · 뇌우</option>
              <option value="snow">눈</option>
            </select>
          </label>
          <label>
            열 탭
            <select name="tab" defaultValue={h.activeTab}>
              {h.page.tabs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            위젯 프리셋
            <select name="preset">
              <option value="">기본 배치</option>
              {h.settings.presets.map((p) => (
                <option key={p.name}>{p.name}</option>
              ))}
            </select>
          </label>
          <label>
            배경 가져올 탭
            <select name="background">
              <option value="">원래 배경</option>
              {h.raw.tabs
                .filter((t) => t.background_id)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <small>
          북반구 기준 계절과 설정한 도시의 날씨를 사용합니다. 배경은 해당 탭의 왼쪽 영역에만 표시됩니다.
        </small>
        <button disabled={!days.length}>자동 전환 규칙 저장</button>
      </form>
    </>
  );
}
function Display() {
  const h = useCenter(),
    key = "display:" + h.owner;
  const options = [...h.page.tabs, { id: "widgets", name: "위젯" }, { id: "today", name: "캘린더" }];
  const [items, set] = useState(() => {
    try {
      return (
        JSON.parse(stored(key) || "null")?.items.filter((id) => options.some((o) => o.id === id)) ||
        options.map((x) => x.id)
      );
    } catch {
      return [];
    }
  });
  const [seconds, change] = useState(() => {
    try {
      return JSON.parse(stored(key) || "null")?.seconds || 30;
    } catch {
      return 30;
    }
  });
  return (
    <>
      <small>
        선택 순서대로 순환합니다. 화면 공유 전에 민감한 일정과 위젯을 확인하세요. Esc로 종료합니다.
      </small>
      <Multi items={options} value={items} set={set} />
      <label>
        화면당 시간(초)
        <input type="number" min={5} max={600} value={seconds} onChange={(e) => change(+e.target.value)} />
      </label>
      <button
        disabled={items.length < 2 || seconds < 5 || seconds > 600}
        onClick={() => {
          remember(key, JSON.stringify({ items, seconds }));
          h.setPanel("");
          h.setDisplay({ items, index: 0, seconds });
          if (["today", "widgets"].includes(items[0])) h.board.selectView(items[0]);
          else h.selectTab(h.page.tabs.findIndex((t) => t.id === items[0]));
        }}
      >
        자동 순환 시작
      </button>
    </>
  );
}
export function Modes() {
  return (
    <>
      <Section name="상황별 탭 · 배경 자동 전환">
        <Rules />
      </Section>
      <Section name="디스플레이 모드">
        <Display />
      </Section>
    </>
  );
}
