import { motionEnabled } from "../../../shared/hooks/disclosureMotion";
function card(id) {
  if (!id) return;
  const key = "widget-" + id;
  return (
    document.getElementById(key) || document.querySelector('.home-tile[data-tile="' + CSS.escape(key) + '"]')
  );
}
const current = new WeakMap();
export function signal(h, from, channel, kind = "bus", group = "") {
  if (!h?.wave?.data?.signals || !from || h.forge.masked || h.editing || (!channel && !group)) return;
  const start = card(from);
  if (!start) return;
  const targets = (h.board.dashboard.data?.widgets || [])
    .filter((w) => {
      if (w.id === from || !w.enabled) return false;
      if (kind === "view") return w.widget_type === "hub.view" && w.config.receive === channel;
      const rule = h.plus.prefs.tiles?.["widget-" + w.id];
      return (
        (channel && h.desk.prefs.utility.bus[w.id] === channel) ||
        (group && rule?.follow && rule.follow !== "기본" && (rule.group || w.integration_id) === group)
      );
    })
    .map((w) => card(w.id))
    .filter((t) => t?.getClientRects().length);
  if (!targets.length) return;
  current.get(start)?.();
  const motion = motionEnabled(start.closest(".startpage")?.dataset.motion);
  const box = start.getBoundingClientRect(),
    paths = [],
    flashes = [];
  for (const target of targets) {
    const rect = target.getBoundingClientRect();
    flashes.push(
      target.animate([{ outline: "2px solid var(--accent)" }, { outline: "2px solid transparent" }], {
        duration: motion ? 900 : 700,
        easing: motion ? "ease-out" : "steps(1)",
      }),
    );
    if (!motion || rect.width === 0) continue;
    const x = box.left + box.width / 2,
      y = box.top + box.height / 2,
      u = rect.left + rect.width / 2,
      v = rect.top + rect.height / 2;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("wv-signal");
    svg.setAttribute("aria-hidden", "true");
    const line = document.createElementNS(svg.namespaceURI, "path");
    line.setAttribute(
      "d",
      "M" + x + " " + y + " C" + (u + x) / 2 + " " + y + " " + (u + x) / 2 + " " + v + " " + u + " " + v,
    );
    line.setAttribute("pathLength", "1");
    line.setAttribute("stroke", getComputedStyle(start).getPropertyValue("--accent"));
    svg.append(line);
    document.body.append(svg);
    paths.push(svg);
    line.animate([{ strokeDashoffset: "1" }, { strokeDashoffset: "0" }, { strokeDashoffset: "-1" }], {
      duration: 760,
      easing: "ease-in-out",
      fill: "both",
    });
  }
  const timer = setTimeout(clear, 930);
  function clear() {
    clearTimeout(timer);
    paths.forEach((s) => s.remove());
    flashes.forEach((f) => f.cancel());
    current.delete(start);
  }
  current.set(start, clear);
}
