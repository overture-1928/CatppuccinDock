import { textMatcher } from "./textMatcher.js";

// Common Korean city names supplement the browser's list of IANA identifiers.
const cities = {
  "Asia/Seoul":"서울 한국 대한민국 부산 제주", "Asia/Tokyo":"도쿄 일본 오사카",
  "Asia/Shanghai":"상하이 중국 베이징", "Asia/Hong_Kong":"홍콩", "Asia/Taipei":"타이베이 대만",
  "Asia/Singapore":"싱가포르", "Asia/Bangkok":"방콕 태국", "Asia/Manila":"마닐라 필리핀",
  "Asia/Dubai":"두바이", "Asia/Kolkata":"콜카타 인도", "Asia/Ho_Chi_Minh":"호찌민 베트남 하노이",
  "Europe/London":"런던 영국", "Europe/Paris":"파리 프랑스", "Europe/Berlin":"베를린 독일",
  "Europe/Madrid":"마드리드 스페인", "Europe/Rome":"로마 이탈리아", "Europe/Moscow":"모스크바 러시아",
  "America/New_York":"뉴욕 미국", "America/Los_Angeles":"로스앤젤레스 미국 샌프란시스코 LA",
  "America/Chicago":"시카고 미국", "America/Denver":"덴버 미국", "Pacific/Honolulu":"호놀룰루 하와이 미국",
  "America/Toronto":"토론토 캐나다", "America/Vancouver":"밴쿠버 캐나다",
  "Australia/Sydney":"시드니 호주", "Pacific/Auckland":"오클랜드 뉴질랜드", UTC:"협정세계시",
};
export function zoneChoices(device, fallback, current, available=Intl.supportedValuesOf?.("timeZone") || []) {
  const ids = new Set([device, fallback, current, "UTC", ...Object.keys(cities), ...available]);
  return [...ids].filter(Boolean).map(id => {
    const aliases = cities[id] || "";
    return { id, city: aliases.split(" ")[0], search: [id, id.replaceAll("_", " "), aliases].join(" ") };
  });
}
export function matchZones(rows, input) {
  const test = textMatcher(input);
  const exact = input.trim().toLowerCase();
  const matches = rows.filter(row => test(row.search));
  if (exact) matches.sort((a,b)=>Number(test(b.city))-Number(test(a.city)));
  const index = matches.findIndex(row => row.id.toLowerCase() === exact);
  if (index > 0) matches.unshift(...matches.splice(index,1));
  return matches;
}
export function zoneClock(zone, format, locale, now) {
  if (!zone) return "";
  try {
    return new Intl.DateTimeFormat(locale, {timeZone: zone, weekday:"short", hour:"2-digit", minute:"2-digit",
      hour12:format==="12h", timeZoneName:"shortOffset"}).format(now);
  } catch { return ""; }
}
