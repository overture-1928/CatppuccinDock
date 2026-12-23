import {tr} from "../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../dock/center/useHub";
import { contrast, mix, confusion } from "../../shared/lib/quality";
function colors(root) {
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function parse(value) {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  }
  function sample(node, text, fg) {
    let bg = [255, 255, 255],
      image = false,
      chain = [];
    for (let p = node; p; p = p.parentElement) chain.unshift(p);
    for (const p of chain) {
      const css = getComputedStyle(p),
        color = parse(css.backgroundColor);
      bg = mix(color, bg);
      if (color[3] === 255) image = false;
      if (css.backgroundImage !== "none") image = true;
    }
    const rgb = parse(fg || getComputedStyle(node).color);
    const ratio = contrast(mix(rgb, bg), bg);
    return { text, ratio, image, fg: "rgb(" + rgb.slice(0, 3) + ")", bg: "rgb(" + bg + ")" };
  }
  const values = [];
  for (const [selector, text] of [
    [".startpage-heading h1", "제목"],
    [".category-toggle", "카테고리"],
    [".startpage-link", "링크"],
    [".home-tile strong", "위젯 값"],
    [".startpage-heading p", "날짜"],
    [".startpage-statusbar button", "하단바"],
  ]) {
    const node = Array.from(root.querySelectorAll(selector)).find(
      (n) => n.getClientRects().length && !n.closest("[inert]"),
    );
    if (node) values.push(sample(node, text));
  }
  const palette = getComputedStyle(root);
  const red = palette.getPropertyValue("--red"),
    green = palette.getPropertyValue("--green");
  for (const [name, id] of [
    ["오류", "--red"],
    ["정상", "--green"],
    ["경고", "--peach"],
    ["추이", "--blue"],
  ])
    values.push(sample(root.querySelector(".home-tile") || root, name, palette.getPropertyValue(id)));
  return { values, conflict: confusion(parse(red), parse(green)) < 85 };
}
function scan(root, stress) {
  const source = root.querySelector(".startpage-panel"),
    outer = source.getBoundingClientRect();
  const sample = source.cloneNode(true);
  sample.setAttribute("aria-hidden", "true");
  sample
    .querySelectorAll("script,iframe,embed,object,video,audio,source,style,link")
    .forEach((el) => el.remove());
  sample.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  const targets =
    ".startpage-heading h1,.startpage-category h2,.startpage-link,.home-tile strong,.home-tile button,.startpage-main button";
  Object.assign(sample.style, {
    position: "fixed",
    top: "0",
    left: "-200vw",
    width: outer.width + "px",
    height: outer.height + "px",
    visibility: "hidden",
    pointerEvents: "none",
  });
  root.append(sample);
  try {
    const elements = Array.from(sample.querySelectorAll(targets)).filter(
      (el) => !el.closest("[inert]") && el.getClientRects().length,
    );
    const labels = elements.map((el) =>
      (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent).trim().slice(0, 34),
    );
    const sizes = elements.map((el) => parseFloat(getComputedStyle(el).fontSize));
    elements.forEach((el, i) => {
      if (stress.large) el.style.setProperty("font-size", sizes[i] * 1.5 + "px", "important");
      if (stress.bold) el.style.fontWeight = "900";
      const leaf = el.querySelector("span:last-child:not(.bookmark-icon)") || el;
      if (stress.digits && el.matches(".home-tile strong")) leaf.textContent = "9,876,543,210.98 GiB";
      if (stress.text && el.matches("h1,.startpage-link,.category-toggle"))
        leaf.textContent = "서울특별시 외부 접속 서비스와 통합 운영 모니터링 현황";
    });
    const out = [],
      frame = sample.getBoundingClientRect(),
      buttons = [];
    for (const [i, node] of elements.entries()) {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const x = (rect.left + rect.width / 2 - frame.left) / frame.width,
        y = (rect.top + rect.height / 2 - frame.top) / frame.height;
      const problems = [];
      if (
        [node, ...node.querySelectorAll("span")].some(
          (el) =>
            (el.clientWidth && el.scrollWidth > el.clientWidth + 1) ||
            (el.clientHeight && el.scrollHeight > el.clientHeight + 1),
        )
      )
        problems.push("잘림");
      if (x < 0 || x > 1 || y < 0 || y > 1) problems.push("독 경계 밖");
      if (node.matches("button,a")) {
        if (rect.width < 24 || rect.height < 24) problems.push("작은 조작 영역");
        if (
          buttons.some(
            (b) =>
              b.right - 2 > rect.left &&
              rect.right - 2 > b.left &&
              b.bottom - 2 > rect.top &&
              rect.bottom - 2 > b.top,
          )
        )
          problems.push("조작 영역 겹침");
        buttons.push(rect);
      }
      if (problems.length) out.push({ x, y, problem: problems.join(" · "), name: labels[i] || "아이콘" });
    }
    return { issues: out, total: elements.length, ratio: frame.width / frame.height };
  } finally {
    sample.remove();
  }
}
export function QualityCheck() {
  const h = useCenter(),
    [stress, apply] = useState({ text: true, digits: true, bold: true, large: true }),
    [report, set] = useState(),
    [focus, choose] = useState(0);
  return (
    <div className="dk-body">
      <small>
        현재 독을 같은 너비와 높이로 복제해 가려지는 위치를 점검합니다. 실제 글자나 배치는 바뀌지 않습니다.
      </small>
      <div className="hz-line">
        {Object.entries({ text: "긴 한글 제목", digits: "큰 수치", bold: "굵게", large: "150% 글자" }).map(
          ([k, n]) => (
            <label className="hz-line" key={k}>
              <input
                type="checkbox"
                checked={stress[k]}
                onChange={() => apply({ ...stress, [k]: !stress[k] })}
              />
              {n}
            </label>
          ),
        )}
      </div>
      <button
        onClick={() => {
          const root = document.querySelector("main.startpage");
          if (root && !h.forge.masked) {
            set({ ...scan(root, stress), ...colors(root) });
            choose(0);
          }
        }}
        disabled={h.forge.masked}
      >
        현재 독 검사
      </button>
      {report && (
        <>
          <strong>
            {tr("검사")} {report.total}곳 · 확인 필요 {report.issues.length}{tr("곳")}
          </strong>
          <div className="hz-layout" style={{ aspectRatio: Math.max(0.85, report.ratio) }}>
            {report.issues.map(({ x, y, problem, name }, i) => (
              <button
                key={i}
                aria-label={i + 1 + " " + name + " " + problem}
                aria-pressed={i === focus}
                onClick={() => choose(i)}
                style={{
                  left: Math.min(96, Math.max(4, x * 100)) + "%",
                  top: Math.min(91, Math.max(9, y * 100)) + "%",
                }}
              >
                {i + 1}
              </button>
            ))}
          </div>
          {report.issues.length > 0 && (
            <select aria-label="확인할 위치" value={focus} onChange={(e) => choose(+e.target.value)}>
              {report.issues.map((i, n) => (
                <option key={n} value={n}>
                  {n + 1} · {i.name} · {i.problem}
                </option>
              ))}
            </select>
          )}
          <small>
            말줄임이나 의도한 접힘도 잘림으로 분류될 수 있습니다. 작은 조작 영역은 한 변이 24px 미만입니다.
          </small>
          <strong>글자와 상태 색의 배경 대비</strong>
          <div className="dk-grid">
            {report.values.map(({ text, ratio, image, fg, bg }) => (
              <span key={text} style={{ background: bg, color: fg, padding: 6, borderRadius: 6 }}>
                {text} · {ratio.toFixed(2)}∶1 {image ? "이미지 제외" : ratio < 4.5 ? "△" : ""}
              </span>
            ))}
          </div>
          <small>
            실제 요소의 배경색과 투명도를 합성한 근삿값입니다. △는 대비 4.5 미만입니다.{" "}
            {report.conflict
              ? "적록 구분이 어려울 수 있습니다. 경보 무늬를 권장합니다."
              : "상태는 모양으로도 구분할 수 있습니다."}
          </small>
          <label className="hz-line">
            <input
              type="checkbox"
              checked={!!h.local.value.patterns}
              onChange={(e) => h.local.change({ patterns: e.target.checked })}
            />
            오류에 빗금과 느낌표 표시
          </label>
        </>
      )}
    </div>
  );
}
