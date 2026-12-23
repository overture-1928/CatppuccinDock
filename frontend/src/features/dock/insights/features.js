const initials = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
export function matchFeature({ section, label, original }, query) {
  const s = (section + " " + label + (original?" "+original:"")).toLowerCase().replace(/[\s·]+/g, "");
  const q = query.toLowerCase().replace(/[\s·]+/g, "");
  return (
    s.includes(q) ||
    (/^[ㄱ-ㅎ]+$/.test(q) &&
      s.replace(/[가-힣]/g, (c) => initials[Math.floor((c.charCodeAt(0) - 44032) / 588)]).includes(q))
  );
}

export function recommend(links, desk, statuses, now = Date.now() / 1000) {
  const week = new Map();
  for (const id of desk?.opened || []) week.set(id, (week.get(id) || 0) + 1);
  return links
    .flatMap((link) => {
      const [total, at] = desk?.visits?.[link.id] || [0, 0];
      const lastWeek = week.get(link.id) || 0;
      const health = statuses?.[link.id];
      if (!total || ["down", "offline"].includes(health?.state || health?.status || health)) return [];
      const days = Math.max(0, (now - at) / 86400);
      return [
        {
          ...link,
          score: Math.log1p(total) + 2 * Math.log1p(lastWeek) + 2 / (1 + days) + (link.favorite ? 0.5 : 0),
          reason: "최근 7일 " + lastWeek + "회 · 전체 " + total + "회" + (link.favorite ? " · 즐겨찾기" : ""),
        },
      ];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);
}
