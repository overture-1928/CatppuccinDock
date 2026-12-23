const fonts = {
  korean: {
    고딕: 'local("Noto Sans CJK KR"),local("Malgun Gothic"),local("Apple SD Gothic Neo")',
    명조: 'local("Noto Serif CJK KR"),local("Batang"),local("AppleMyungjo")',
  },
  latin: {
    Roboto: 'url("' + new URL("../../../assets/fonts/roboto-400.woff2", import.meta.url).href + '")',
    Raleway: 'url("' + new URL("../../../assets/fonts/raleway-600.woff2", import.meta.url).href + '")',
  },
  digits: {
    Roboto: 'url("' + new URL("../../../assets/fonts/roboto-700.woff2", import.meta.url).href + '")',
    고정폭: 'local("Consolas"),local("Liberation Mono"),local("Menlo"),local("DejaVu Sans Mono")',
  },
  code: {
    고정폭: 'local("Consolas"),local("Liberation Mono"),local("Menlo"),local("DejaVu Sans Mono")',
    Roboto: 'url("' + new URL("../../../assets/fonts/roboto-400.woff2", import.meta.url).href + '")',
  },
};
const ranges = {
  korean: "U+1100-11FF,U+3130-318F,U+AC00-D7A3",
  latin: "U+0041-005A,U+0061-007A,U+00C0-024F",
  digits: "U+0030-0039",
  code: "U+0000-10FFFF",
};
export const scripts = { korean: "한글", latin: "영문", digits: "숫자", code: "코드" };
export const options = (k) => Object.keys(fonts[k]);
export const roles = { heading: "제목", link: "북마크 링크", amount: "수치" };
export const screens = { mobile: "휴대폰", desktop: "데스크톱", wall: "벽걸이" };
export const defaults = {
  hand: "off",
  press: 520,
  drag: 9,
  guard: 0,
  pageMotion: "system",
  sceneMotion: "system",
  numberMotion: "system",
  screen: "auto",
  patterns: false,
  readChart: "line",
  ...Object.fromEntries(
    Object.keys(scripts).flatMap((k) => [
      [k, ""],
      [k + "Base", 0],
    ]),
  ),
  ...Object.fromEntries(Object.keys(screens).flatMap((k) => Object.keys(roles).map((r) => [k + r, 100]))),
};
const safe = (v, a, b, def) => (Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : def);
export function applyReading(value) {
  const v = { ...defaults, ...value },
    root = document.documentElement;
  const sheet = document.createElement("style");
  const profile = Object.hasOwn(screens, v.screen) ? v.screen : "auto";
  const titles = ".startpage .startpage-content .startpage-main";
  const h = titles + " .startpage-heading h1",
    a = titles + " .startpage-link",
    n =
      ".startpage :is(.canvas-container strong,.widget-value,.metric-value,.home-tile output,.metric-widget strong,.widget-compact strong)";
  function scale(k) {
    const rules = [];
    for (const [r, selector, px] of [
      ["heading", h, k === "mobile" ? 22 : 26],
      ["link", a, 11],
      ["amount", n, 16],
    ]) {
      const z = safe(v[k + r], 80, 175, 100);
      if (z !== 100) rules.push(selector + "{font-size:" + (px * z) / 100 + "px!important}");
    }
    return rules.join("\n");
  }
  const families = Object.keys(scripts).filter((k) => Object.hasOwn(fonts[k], v[k]));
  sheet.textContent =
    (profile === "auto"
      ? "@media(max-width:700px){" + scale("mobile") + "}@media(min-width:701px){" + scale("desktop") + "}"
      : scale(profile)) +
    families
      .map(
        (k) =>
          "@font-face{font-family:hz" +
          k +
          ";src:" +
          fonts[k][v[k]] +
          ";font-display:swap;unicode-range:" +
          ranges[k] +
          ";ascent-override:" +
          (90 + safe(v[k + "Base"], -15, 15, 0)) +
          "%;descent-override:25%}",
      )
      .join("") +
    (families.length
      ? h +
        "," +
        a +
        "," +
        n +
        ",.hz-sample{font-family:hzdigits,hzlatin,hzkorean,system-ui,sans-serif!important;font-variant-numeric:tabular-nums}"
      : "") +
    (families.includes("code")
      ? ".startpage :is(code,pre),.hz-sample code{font-family:hzcode,monospace!important}"
      : "");
  document.head.append(sheet);
  const dataset = {
    inputDrag: v.drag,
    pageMotion: v.pageMotion,
    sceneMotion: v.sceneMotion,
    numberMotion: v.numberMotion,
    patterns: String(!!v.patterns),
  };
  Object.assign(root.dataset, dataset);
  let last;
  function double(e) {
    if (e.detail === 0 || !v.guard) return;
    const item = e.target.closest?.(
      ".startpage-link,.category-toggle,.startpage-statusbar button,.dock-views button",
    );
    if (!item) return;
    if (last?.item === item && e.timeStamp - last.time < v.guard) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    last = { item, time: e.timeStamp };
  }
  if (v.guard) document.addEventListener("click", double, true);
  return () => {
    sheet.remove();
    for (const k of Object.keys(dataset)) delete root.dataset[k];
    document.removeEventListener("click", double, true);
  };
}
