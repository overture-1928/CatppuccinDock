// Executed inside the browser. Limit this check to text over flat, theme-owned
// surfaces. Artwork, custom backgrounds and disabled states need visual review.
export function controlContrast(root) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const ctx = doc.createElement("canvas").getContext("2d", {willReadFrequently:true});
  const samples = new Map();
  function rgba(css) {
    if (!samples.has(css)) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      samples.set(css, [...ctx.getImageData(0, 0, 1, 1).data]);
    }
    return samples.get(css);
  }
  const over = (front, back) => front.slice(0,3).map((value,i) =>
    (value * front[3] + back[i] * (255-front[3])) / 255);
  function surface(node) {
    if (!node) return null;
    const style = view.getComputedStyle(node);
    if (style.backgroundImage !== "none" || style.opacity !== "1") return null;
    const color = rgba(style.backgroundColor);
    if (color[3] === 255) return color.slice(0,3);
    const parent = surface(node.parentElement);
    return parent && over(color,parent);
  }
  function luminance(rgb) {
    const [r,g,b] = rgb.map(n=>n/255).map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
    return .2126*r + .7152*g + .0722*b;
  }
  const failures = [];
  for (const node of root.querySelectorAll([
    ".directory-scopes button[aria-pressed=true] span", ".hc-trigger > span",
    ".tool-aside a[aria-current] > span", ".tool-aside button[aria-pressed=true]",
    ".health-badge", ".health-filters b", ".health-name span", ".health-period", ".health-observation time",
    ".settings-subnavigation button[aria-selected=true] span", ".report-summary b",
    ".ws-stats strong", ".ws-board > section > h3", ".hz-box small", ".hz-line label",
    ".hz-plan .hz-line button[aria-pressed=true]",
    ".footer-timer .timer-face span", ".footer-preferences button[aria-expanded=true]",
    ".home-placement .statusbar-widget", ".metric-row [data-status]", ".footer-metric-row strong",
  ].join(","))) {
    if (!node.getClientRects().length || !node.textContent.trim() ||
        node.closest("[inert],[hidden],:disabled,[aria-disabled=true]")) continue;
    const style = view.getComputedStyle(node);
    const background = surface(node);
    if (!background || style.visibility !== "visible") continue;
    const a = luminance(background), b = luminance(over(rgba(style.color), background));
    const ratio = (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    const large = parseFloat(style.fontSize) >= (Number(style.fontWeight)>=700 ? 18.67 : 24);
    if (ratio < (large ? 3 : 4.5)) {
      failures.push([node.parentElement.className, node.tagName, style.color, ratio.toFixed(2)]);
    }
  }
  return failures;
}
