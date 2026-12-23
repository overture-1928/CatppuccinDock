// Compare parsed URLs, but never reserialize a user's query when removing trackers.
const tracking =
  /^(?:utm_(?:source|medium|campaign|content|term|id|source_platform|creative_format|marketing_tactic)|fbclid|gclid|dclid|msclkid|gbraid|wbraid|mc_cid|mc_eid)$/i;
const sensitive =
  /^(?:x-(?:amz|goog|oss)-|(?:.*[-_])?(?:sig(?:nature)?|tokens?|auth(?:orization)?|credentials?|password|passwd|secret|api[-_]?key|key|jwt|session(?:[-_]?id)?|code|oauth|hmac|ticket|policy|expires)$)|^(?:accessToken|refreshToken|idToken|key-pair-id)$/i;

export function normalizedUrl(url) {
  const value = url.trim();
  return /^https?:\/\//i.test(value) ? value : "https://" + value;
}

function protectedQuery(query) {
  for (const name of new URLSearchParams(query).keys()) {
    if (sensitive.test(name.trim())) return true;
  }
  return false;
}

export function analyzeBookmarkUrl(input) {
  const raw = input.trim();
  if (!raw || /^(?!https?:)[a-z][\w+.-]*:(?!\d+(?:[/?#]|$))/i.test(raw)) return null;
  let parsed;
  try {
    parsed = new URL(normalizedUrl(raw));
  } catch {
    return null;
  }
  if (!parsed.hostname || !/^https?:$/.test(parsed.protocol)) return null;
  const beforeHash = raw.split("#", 1)[0];
  const fragment = raw.slice(beforeHash.length);
  const restricted = Boolean(
    parsed.username ||
    parsed.password ||
    protectedQuery(parsed.search) ||
    protectedQuery(fragment.slice(1).replaceAll("?", "&")) ||
    /[\t\r\n]/.test(raw),
  );
  const info = { href: parsed.href, key: parsed.href, restricted, removed: [], cleaned: raw };
  const start = beforeHash.indexOf("?");
  if (restricted || start < 0) return info;
  const kept = beforeHash
    .slice(start + 1)
    .split("&")
    .filter((pair) => {
      const name = new URLSearchParams("?" + pair).keys().next().value;
      if (!tracking.test(name)) return true;
      info.removed.push(name.toLowerCase());
      return false;
    });
  if (info.removed.length) {
    info.cleaned = raw.slice(0, start) + (kept.length ? "?" + kept.join("&") : "") + fragment;
    info.key = new URL(normalizedUrl(info.cleaned)).href;
  }
  return info;
}

export function bookmarkUrlIndex(tabs) {
  const index = new Map();
  for (const tab of tabs) {
    for (const category of tab.categories) {
      for (const link of category.links) {
        const info = analyzeBookmarkUrl(link.url);
        if (!info) continue;
        if (!index.has(info.key)) index.set(info.key, []);
        index.get(info.key).push({ link, tab: tab.name, category: category.name, href: info.href });
      }
    }
  }
  return index;
}

export function bookmarkMatches(index, info, exceptId) {
  if (!info) return [];
  return (index.get(info.key) || [])
    .filter(({ link }) => link.id !== exceptId)
    .map(({ href, ...match }) => ({ ...match, exact: href === info.href }))
    .sort((a, b) => Number(b.exact) - Number(a.exact));
}
