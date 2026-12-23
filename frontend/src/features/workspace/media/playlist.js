export const sourceKey = (t) =>
  t?.file ? "local:" + [t.file.name, t.file.size, t.file.lastModified].join("/") : t?.id || "";
export function fairQueue(list) {
  const pending = list.map((r, i) => ({ ...r, queueIndex: i })),
    result = [],
    counts = new Map();
  while (pending.length) {
    const last = result.at(-1)?.requester;
    const eligible = pending.some((v) => v.requester !== last)
      ? pending.filter((v) => v.requester !== last)
      : pending;
    const score = (v) => v.votes - 2 * (counts.get(v.requester) || 0);
    const item = eligible.sort((a, b) => score(b) - score(a) || a.queueIndex - b.queueIndex)[0];
    const times = counts.get(item.requester) || 0;
    counts.set(item.requester, times + 1);
    result.push({
      ...item,
      why:
        item.votes +
        "표 · 앞서 선정 " +
        times +
        "회 · 대기 " +
        result.length +
        "곡" +
        (eligible.length < pending.length ? " · 연속 신청자 제외" : ""),
    });
    pending.splice(pending.indexOf(item), 1);
  }
  return result;
}
export function fitQueue(options, seconds) {
  const limit = Math.max(0, Math.min(21600, Math.floor(seconds)));
  const scores = new Float64Array(limit + 1).fill(-1),
    prev = Array(limit + 1);
  scores[0] = 0;
  for (const row of options.slice(0, 160)) {
    const n = Math.ceil(row.seconds);
    if (!Number.isFinite(n) || n < 1 || n > limit) continue;
    for (let i = limit; i >= n; i--) {
      if (scores[i - n] < 0) continue;
      const candidate = scores[i - n] + Math.max(0, row.score || 0);
      if (scores[i] >= candidate) continue;
      scores[i] = candidate;
      prev[i] = { row, chain: prev[i - n] };
    }
  }
  let chosen = 0;
  for (let i = 1; i <= limit; i++) if (scores[i] >= 0 && i + scores[i] > chosen + scores[chosen]) chosen = i;
  const result = [];
  for (let v = prev[chosen]; v; v = v.chain) result.push(v.row);
  return { seconds: chosen, rows: result.reverse() };
}
export function alternateSet(groups, key) {
  return groups.find((g) => g.keys.includes(key)) || { keys: [key], preferred: key };
}
export function mergeSources(groups, first, second, preferred) {
  const keys = [...new Set([first, second].flatMap((k) => alternateSet(groups, k).keys))];
  return [{ keys, preferred }, ...groups.filter((g) => !g.keys.some((k) => keys.includes(k)))].slice(0, 80);
}
export function replaceSong(rows, old, replacement) {
  return rows.filter((t) => t.id !== replacement.id).map((t) => (t.id === old.id ? replacement : t));
}
export function transferReady(pending, devices, active, now) {
  if (!pending || now > pending.expires || pending.source !== active) return false;
  return devices.some(
    (v) =>
      v.id === pending.target && v.playing && v.playing_id === pending.source && v.transfer === pending.token,
  );
}
// Read formatting in a single pass. Cue text is rendered only as React text.
function cueText(raw) {
  let text = "", tag = false;
  for (const ch of raw) {
    if (ch === "<") tag = true;
    else if (tag && ch === ">") tag = false;
    else if (!tag) text += ch;
  }
  return text.trim().slice(0, 1600);
}
export function subtitles(text) {
  function toSeconds(stamp) {
    const parts = stamp.replace(",", ".").split(":").reverse().map(Number);
    return parts[0] + parts[1] * 60 + (parts[2] || 0) * 3600;
  }
  return text
    .replaceAll("\r", "")
    .split(/\n\s*\n/)
    .slice(0, 5000)
    .flatMap((block) => {
      const match = block.match(
        /(?:^|\n)((?:\d+:)?\d\d:\d\d[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d\d:\d\d[.,]\d{1,3})[^\n]*\n([\s\S]+)/,
      );
      if (!match) return [];
      const start = toSeconds(match[1]),
        end = toSeconds(match[2]);
      if (start < 0 || end <= start || end > 864000) return [];
      return [
        {
          start,
          end,
          text: cueText(match[3]),
        },
      ];
    });
}
