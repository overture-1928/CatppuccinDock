import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useState, useRef } from "react";
import { useCenter } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { defaults, roles, screens, scripts, options } from "../research/readability";
const choices = (obj) => Object.entries(obj).map(([id, name]) => ({ id, name }));
const modes = choices({ system: "기본 설정", light: "약하게", off: "끄기" });
const names = {
  hand: "한 손 조작",
  guard: "연속 입력 제한",
  press: "길게 누르기",
  drag: "드래그 시작 거리",
  pageMotion: "화면 전환",
  sceneMotion: "배경 효과",
  numberMotion: "수치 애니메이션",
  screen: "화면 종류",
  patterns: "경보 무늬",
  readChart: "기본 차트 보기",
};
for (const [k, name] of Object.entries(scripts)) {
  names[k] = name + " 글꼴";
  names[k + "Base"] = name + " 기준선";
}
for (const s in screens) for (const r in roles) names[s + r] = screens[s] + " " + roles[r];
function Lab({ v }) {
  const start = useRef(),
    last = useRef(0),
    [result, report] = useState("");
  return (
    <>
      <button
        style={{ touchAction: "none", minHeight: 62 }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = e;
        }}
        onPointerUp={(e) => {
          const p = start.current;
          if (!p) return;
          const ms = Math.round(e.timeStamp - p.timeStamp),
            dx = Math.round(Math.hypot(e.clientX - p.clientX, e.clientY - p.clientY));
          const kind =
            dx >= v.drag
              ? "드래그"
              : ms >= v.press
                ? "길게 누르기"
                : e.timeStamp - last.current < v.guard
                  ? "연속 입력 차단"
                  : "클릭";
          if (kind !== "연속 입력 차단") last.current = e.timeStamp;
          report(kind + " · " + dx + " px · " + ms + " ms");
        }}
      >
        {tr("이 영역에서 입력 시험")}
      </button>
      <output aria-live="polite">{result}</output>
    </>
  );
}
function Preview({ v }) {
  const [m, set] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      const links = [
        ...document.querySelectorAll(
          ".startpage-content:not([inert]) .startpage-category a[data-bookmark-id]",
        ),
      ].filter((l) => l.getClientRects().length);
      const panel = document.querySelector(".startpage-panel")?.getBoundingClientRect();
      if (!panel) return;
      const visible = links.filter((l) => {
        const b = l.getBoundingClientRect();
        return (
          b.bottom <= panel.bottom + 1 &&
          b.top >= panel.top - 1 &&
          b.left >= panel.left - 1 &&
          b.right <= panel.right + 1
        );
      });
      const cut = visible.filter((l) =>
        Array.from(l.querySelectorAll("span")).some(
          (el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth,
        ),
      );
      set(
        "현재 독 · 보이는 링크 " +
          visible.length +
          "개 · 말줄임 " +
          cut.length +
          "개 · 높이 " +
          Math.round(panel.height) +
          " px",
      );
    }, 300);
    return () => clearTimeout(t);
  }, [JSON.stringify(v)]);
  return <output aria-live="polite">{m}</output>;
}
export function AccessPanel() {
  const {
      local: { value, change, show },
    } = useCenter(),
    [device, target] = useState(innerWidth <= 700 ? "mobile" : "desktop"),
    [reset, select] = useState([]);
  const diff = Object.keys(defaults).filter((k) => value[k] != null && value[k] !== defaults[k]);
  const patch = Object.fromEntries(reset.map((k) => [k, defaults[k]]));
  const v = { ...defaults, ...value, ...patch };
  useEffect(() => {
    show(reset.length ? patch : null);
    return () => show(null);
  }, [reset]);
  function update(k, x) {
    select([]);
    change({ [k]: x });
  }
  function range(k, min, max, step, suffix) {
    return (
      <label key={k}>
        {names[k]} · {v[k]}
        {suffix}
        <input
          aria-label={names[k]}
          type="range"
          min={min}
          max={max}
          step={step}
          value={v[k]}
          onChange={(e) => update(k, +e.target.value)}
        />
      </label>
    );
  }
  function selectOne(k, list) {
    return <Pick key={k} label={names[k]} value={v[k]} items={list} set={(x) => update(k, x)} />;
  }
  return (
    <div className="dk-body">
      <small>{tr("이 계정과 브라우저에 저장합니다. 모션 기본값은 기존 독과 기기 설정을 따릅니다.")}</small>
      <div className="hz-box">
        {selectOne("hand", choices({ off: "사용 안 함", left: "왼손", right: "오른손" }))}
        {v.hand !== "off" && <small>{tr("편집을 마치고 하단바를 길게 누르면 한 손 메뉴가 펼쳐집니다.")}</small>}
        {range("press", 260, 1200, 20, " ms")}
        {range("drag", 4, 36, 1, " px")}
        {range("guard", 0, 800, 50, " ms")}
        <Lab v={v} />
      </div>
      <div className="hz-box">
        {["pageMotion", "sceneMotion", "numberMotion"].map((k) => selectOne(k, modes))}
        {selectOne("readChart", choices({ line: "그래프", text: "글 요약", table: "표" }))}
      </div>
      <details className="hz-box">
        <summary>읽기 크기와 글꼴</summary>
        {selectOne("screen", choices({ auto: "너비에 따라 자동", ...screens }))}
        <div className="hz-line">
          {Object.keys(screens).map((k) => (
            <button
              key={k}
              aria-pressed={device === k}
              onClick={() => {
                target(k);
                update("screen", k);
              }}
            >
              {screens[k]}
            </button>
          ))}
        </div>
        {Object.keys(roles).map((k) => range(device + k, 80, 175, 5, "%"))}
        <p className="hz-sample" style={{ fontSize: (13 * v[device + "link"]) / 100 }}>
          제주특별자치도 서귀포시 · Storage-primary-03
          <br />
          <code>cpu_load_1m = 103.08%</code>
          <br />
          0123456789 · 2026년 12월 17일
        </p>
        <Preview v={v} />
        {Object.keys(scripts).map((k) => (
          <div key={k} className="hz-line">
            {selectOne(k, [{ id: "", name: "기본" }, ...options(k).map((id) => ({ id, name: id }))])}
            {v[k] && range(k + "Base", -15, 15, 1, "%")}
          </div>
        ))}
        <small>
          한글과 고정폭은 기기에 설치된 글꼴을 사용합니다. 지원 글꼴이 없으면 시스템 글꼴로 표시됩니다.
        </small>
      </details>
      <details className="hz-box">
        <summary>기본값과 비교 · 변경 {diff.length}{tr("개")}</summary>
        {diff.map((k) => (
          <label key={k} className="hz-line">
            <input
              type="checkbox"
              checked={reset.includes(k)}
              onChange={(e) => select(e.target.checked ? [...reset, k] : reset.filter((x) => x !== k))}
            />
            {names[k]} · {String(value[k] || "기본")} → {String(defaults[k] || "기본")}
          </label>
        ))}
        <small>체크하면 화면에 초기화 결과를 미리 적용합니다. 창을 닫으면 취소됩니다.</small>
        <Preview v={v} />
        <div className="hz-line">
          <button
            disabled={!reset.length}
            onClick={() => {
              change(patch);
              select([]);
            }}
          >
            선택한 항목 초기화
          </button>
          <button onClick={() => select([])}>미리보기 해제</button>
        </div>
      </details>
    </div>
  );
}
