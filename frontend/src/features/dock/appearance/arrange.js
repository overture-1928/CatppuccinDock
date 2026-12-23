export function activeRule(rows, date, time, code) {
  const day = new Date(date).getUTCDay();
  const season = ["winter", "spring", "summer", "autumn"][Math.floor((Number(date.slice(5, 7)) % 12) / 3)];
  const weather =
    code == null
      ? ""
      : code === 0
        ? "clear"
        : code <= 48
          ? "cloud"
          : (code >= 71 && code <= 77) || code === 85 || code === 86
            ? "snow"
            : "rain";
  return rows?.find((r) => {
    const overnight = r.end < r.start;
    const inside = overnight
      ? time >= r.start || time < r.end
      : r.start === r.end || (time >= r.start && time < r.end);
    return (
      inside &&
      r.days.includes(overnight && time < r.end ? (day + 6) % 7 : day) &&
      (!r.season || r.season === season) &&
      (!r.weather || r.weather === weather)
    );
  });
}

export function arrange(tiles, ids, mode, gap = 0, dx = 0, dy = 0) {
  const selected = tiles
    .filter((t) => ids.includes(t.i) && !t.locked)
    .map((t) => ({ ...t }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  if (!selected.length) throw Error("잠금 해제된 위젯을 선택하세요.");
  const minX = Math.min(...selected.map((t) => t.x)),
    minY = Math.min(...selected.map((t) => t.y));
  let cursor = mode === "row" ? 0 : minY;
  const width = Math.floor((12 - gap * (selected.length - 1)) / selected.length);
  if (mode === "row" && width < 3) throw Error("한 줄의 최소 너비가 부족합니다. 간격이나 개수를 줄이세요.");
  for (const t of selected) {
    if (mode === "row") {
      t.w = width;
      t.x = cursor;
      t.y = minY;
      cursor += width + gap;
    }
    if (mode === "column") {
      t.x = Math.min(minX, 12 - Math.max(...selected.map((s) => s.w)));
      t.y = cursor;
      cursor += t.h + gap;
    }
    if (mode === "move") {
      t.x += dx;
      t.y += dy;
    }
    if (mode === "size") {
      t.w = selected[0].w;
      t.h = selected[0].h;
    }
    if (t.x < 0 || t.x + t.w > 12 || t.y < 0 || t.y > 120000) throw Error("위젯이 독 밖으로 나갑니다.");
  }
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const result = tiles.map((t) => selected.find((r) => r.i === t.i) || t);
  if (selected.some((t) => result.some((r) => r.i !== t.i && overlap(t, r))))
    throw Error("다른 위젯과 겹칩니다. 빈 공간이나 다른 정렬을 선택하세요.");
  return result;
}
