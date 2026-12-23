import { contrast } from "../lib/quality.js";

export const swatches = {
  base: "배경", surface: "패널", text: "텍스트", accent: "강조", border: "테두리",
  green: "초록", blue: "파랑", red: "빨강", mauve: "보라", peach: "복숭아",
};

export function hexColor(value) {
  const token = value.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(token)) return "#" + token.replace(/./g, "$&$&");
  return /^[0-9a-f]{6}$/.test(token) ? "#" + token : null;
}

function rgb(hex) {
  return hex.slice(1).match(/../g).map(channel => parseInt(channel, 16));
}

function format(channels) {
  return "#" + channels.map(n => Math.round(n).toString(16).padStart(2, "0")).join("");
}

export function paletteFor(settings, mode) {
  // An explicit {} restores just one mode, even if the account has legacy colors.
  return settings.theme_colors?.[mode] ?? settings.colors ?? {};
}

export function resolvedColors(defaults, values) {
  // Vite can shorten #ffffff to #fff and turn rgba into #rrggbbaa.
  const merged = Object.fromEntries(Object.entries(defaults).map(([name, color]) =>
    [name, hexColor(color) ?? color]));
  Object.assign(merged,values);
  if (!values.accent) merged.accent = merged.mauve;
  // Native color inputs only accept opaque RGB. Show the default translucent
  // line over the current panel, but keep its real CSS alpha until edited.
  if (!values.border && !hexColor(defaults.border)) {
    const parts = defaults.border.startsWith("#")
      ? rgb(defaults.border.length===5 ? defaults.border.replace(/[0-9a-f]/gi,"$&$&") : defaults.border)
      : defaults.border.match(/[\d.]+/g).map(Number);
    const [r,g,b,a] = parts;
    const alpha = defaults.border.startsWith("#") ? a/255 : a;
    const base = rgb(merged.surface);
    merged.border = format([r,g,b].map((n,i) => n*alpha + base[i]*(1-alpha)));
  }
  return merged;
}

export function inkFor(background) {
  const bg = rgb(background);
  return contrast([255,255,255], bg) > contrast([0,0,0], bg) ? "#ffffff" : "#000000";
}

export function styleColors(palette) {
  const accent = palette.accent || palette.mauve;
  return accent ? { ...palette, "on-accent": inkFor(accent) } : palette;
}

// Compare foregrounds on both surfaces. Keep the original hue as far as possible.
export function readability(colors) {
  const backgrounds = [rgb(colors.base), rgb(colors.surface)];
  function grade(color) {
    const fg = rgb(color);
    return Math.min(...backgrounds.map(bg => contrast(fg, bg)));
  }
  function check(key) {
    const initial = colors[key], score = grade(initial);
    if (score >= 4.5) return { key, score };
    const channels = rgb(initial);
    for (let step = 1; step <= 100; step++) {
      for (const endpoint of [255,0]) {
        const suggestion = format(channels.map(n => n + (endpoint-n)*step/100));
        if (grade(suggestion) >= 4.5) return { key, score, suggestion };
      }
    }
    return { key, score };
  }
  return [check("text"), check("accent")];
}
