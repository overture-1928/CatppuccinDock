export function replaceLines(text, exclusions = [], from = "", to = "") {
  const kept = text
    .split("\n")
    .filter((_, i) => !exclusions.includes(i))
    .join("\n");
  return from ? kept.replaceAll(from, () => to) : kept;
}
const sentences = (s) =>
  s
    .split(/\n+|(?<=[.!?。])\s+/)
    .map((v) => v.trim())
    .filter(Boolean);
const words = (s) =>
  new Set(
    s
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}_-]{2,}/gu)
      ?.map((t) => t.replace(/(?:에서|에는|이다|으로|은|는|를|을|이|가|에|의)$/, ""))
      .filter((w) => w.length >= 2 && !/^\d+$/.test(w)) || [],
  );
const negative = (s) => /(?:실패|불가|오류|없|중단|않|아니|안됨|\b(no|not|failed|down)\b)/i.test(s);
const amounts = (s) => s.replace(/\[\d+\]/g, "").match(/-?\d+(?:\.\d+)?(?:%|ms|원|초|건|개|GB|MB)?/gi) || [];
export function evidence(text, items) {
  const source = items.flatMap((v, index) =>
    sentences(v.snippet || "")
      .slice(0, 60)
      .map((quote, n) => ({
        quote: quote.slice(0, 700),
        id: index + 1,
        title: v.title,
        key: index + "-" + n,
        words: words(quote),
        neg: negative(quote),
        numbers: amounts(quote),
      })),
  );
  return sentences(text.replace(/([.!?])\s+(\[\d+\])/g, "$2$1"))
    .slice(0, 100)
    .map((line) => {
      const claim = line.replace(/\[\d+\]/g, "").trim(),
        keys = words(claim),
        refs = [...line.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]),
        amount = amounts(claim),
        neg = negative(claim);
      const ranked = source
        .map((s) => {
          const overlap = [...s.words].filter((v) => keys.has(v)).length;
          const changed = !!(amount.length && s.numbers.length && amount.some((n) => !s.numbers.includes(n)));
          const relevant = overlap >= Math.min(2, keys.size) && overlap > 0;
          return {
            ...s,
            overlap,
            relevant,
            score: overlap + (refs.includes(s.id) ? 2 : 0),
            contrast: relevant && (s.neg !== neg || changed),
          };
        })
        .filter((s) => s.relevant || (refs.includes(s.id) && s.overlap))
        .sort((a, b) => b.score - a.score);
      const hit = ranked.find(
        (v) =>
          !v.contrast &&
          v.relevant &&
          (!refs.length || refs.includes(v.id)) &&
          amount.every((n) => v.numbers.includes(n)),
      );
      const other = ranked.find((v) => v.contrast);
      return {
        line,
        hit,
        other,
        flag: !hit ? "근거 부족" : !refs.length ? "인용 후보" : "인용 대조",
        invalid: refs.filter((i) => i < 1 || i > items.length),
      };
    });
}
export function meetingLines(text, today) {
  return sentences(text)
    .filter((line) => /결정|합의|확정|담당|하기로|까지|약속|예정|하겠|액션|TODO|마감|맡/.test(line))
    .slice(0, 32)
    .map((raw, id) => {
      const iso = raw.match(/(\d{4})[-./년 ]+\s*(\d{1,2})[-./월 ]+\s*(\d{1,2})/),
        part = raw.match(/(\d{1,2})월\s*(\d{1,2})일/);
      const date = iso ? [iso[1], iso[2], iso[3]] : part ? [today.slice(0, 4), part[1], part[2]] : null;
      const day = date
        ? date.map((t) => t.padStart(2, "0")).join("-")
        : raw.includes("내일")
          ? new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10)
          : raw.includes("오늘")
            ? today
            : "";
      const owner =
        raw.match(/(?:담당자?|맡은 사람)\s*[:=·]\s*([가-힣A-Za-z0-9_-]{1,30})/)?.[1] ||
        raw.match(/([가-힣]{2,6})(?:님이|씨가|가|이)\s.{0,60}(?:담당|맡|하기로)/)?.[1] ||
        "";
      const clock = raw.match(/\b([01]?\d|2[0-3]):([0-5]\d)/);
      return {
        id,
        raw,
        owner,
        day,
        title: raw.slice(0, 145),
        time: clock ? clock[1].padStart(2, "0") + ":" + clock[2] : "09:00",
        kind: /결정|합의|확정/.test(raw) ? "결정" : "약속",
      };
    });
}
export function against(probe, start, end, direction, threshold) {
  const width = end - start;
  const period = width <= 86400 ? "day" : width <= 604800 ? "week" : "month";
  const points = (probe.history?.[period] || [])
    .filter((r) => r[2] > 0 && r[0] <= end && r[0] >= start - width)
    .map(([at, sum, n]) => ({ at, value: sum / n }));
  const fits = (p) => (direction === "above" ? p.value >= threshold : p.value <= threshold);
  const outside = points.filter((p) => p.at < start),
    inside = points.filter((p) => p.at >= start);
  return {
    outside: outside.filter(fits),
    inside: inside.filter((p) => !fits(p)),
    count: inside.length,
    normal: outside.length,
  };
}
