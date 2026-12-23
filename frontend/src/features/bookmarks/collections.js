export function downloadText(text, type, filename) {
  const url = URL.createObjectURL(new Blob([text], {type}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function hostOf(value) {
  try { return new URL(value).hostname; } catch { return ''; }
}

export function safeAddress(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('인증 정보가 없는 HTTP 또는 HTTPS 주소만 사용할 수 있어요.');
  return url.href;
}

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}

export function bookmarkFile(links) {
  const groups = new Map();
  for (const link of links) {
    if (!groups.has(link.location)) groups.set(link.location, []);
    groups.get(link.location).push(link);
  }
  const lines = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>', '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>CatppuccinDock</TITLE>', '<H1>CatppuccinDock</H1>', '<DL><p>'];
  for (const [folder, items] of groups) {
    lines.push('<DT><H3>'+escapeHtml(folder)+'</H3>', '<DL><p>');
    for (const item of items) lines.push('<DT><A HREF="'+escapeHtml(safeAddress(item.url))+'">'+escapeHtml(item.name)+'</A>');
    lines.push('</DL><p>');
  }
  return [...lines,'</DL><p>'].join('\n');
}

export function inspectLinkLines(input) {
  const rows = [], invalid = [];
  const lines = input.split(/\r?\n/);
  for (const [index,line] of lines.entries()) {
    if (!line.trim()) continue;
    const content = line.trim().replace(/^(?:[-+*]|\d+[.)])\s+/, "");
    const markdown = content.match(/^\[((?:\\.|[^\]\\])*)\]\((?:<([^<>\s]+)>|([^\s<>]+))\)$/);
    const first = content.match(/^(\S+)(?:\s+(.*))?$/);
    const value = markdown ? markdown[2] || markdown[3] : first?.[1];
    const title = markdown ? markdown[1].replace(/\\([\\[\]<>])/g, "$1") : first?.[2];
    try {
      if (!value || !/^https?:\/\/[^/\\\s]/i.test(value) || value.includes("\\") || /\p{Cc}/u.test(value)) throw Error();
      const url = safeAddress(value);
      const name = title?.trim().replace(/\s+/g, " ") || hostOf(url);
      if (name.length > 120 || url.length > 2048) throw Error();
      rows.push({name, url, location:"붙여넣은 링크"});
    } catch {
      invalid.push(index+1);
    }
  }
  return { rows, invalid };
}

export function linksFromText(input) {
  const {rows, invalid} = inspectLinkLines(input);
  if (invalid.length) throw new Error(invalid[0]+"번째 줄을 확인하세요. HTTP 또는 HTTPS 주소나 Markdown 링크를 입력하세요.");
  if (!rows.length || rows.length>500) throw new Error("한 번에 1~500개 링크를 붙여넣으세요.");
  return rows;
}

export function markdownLink({name,url}) {
  return '['+name.replace(/[\r\n]/g,' ').replace(/[\\[\]<>]/g, c=>'\\'+c)+'](<'+safeAddress(url)+'>)';
}

export function markdownLinks(links) {
  return links.map(link => '- ' + markdownLink(link)).join('\n');
}

export function protectedLink(item) {
  return !!(item.favorite || item.managed || item.protected_by?.length);
}

// Protected copies always stay. Otherwise prefer the most visited, then the most recent.
export function duplicateExtras(groups, links) {
  const originals = links && new Map(links.map(link => [link.id, link]));
  return groups.flatMap(group => {
    const items = originals ? group.bookmarks.filter(row => originals.has(row.id))
      .map(row => ({...originals.get(row.id), ...row})) : group.bookmarks;
    const candidates = items.filter(item => !protectedLink(item));
    if (candidates.length === items.length) {
      candidates.sort((a,b) => (b.visits || 0) - (a.visits || 0) || (b.last_visit || 0) - (a.last_visit || 0));
      candidates.shift();
    }
    return candidates.map(item => item.id);
  });
}

export const selectionLimit = 500;

export function updateSelection(selected, ids, checked, limit = selectionLimit) {
  const next = new Set(selected);
  let skipped = 0;
  for (const id of ids) {
    if (!checked) next.delete(id);
    else if (next.size < limit) next.add(id);
    else if (!next.has(id)) skipped++;
  }
  return {ids: [...next], skipped};
}

// Group decisions replace only this group's selections, even across search pages.
export function chooseCopies(selected, group, keep) {
  const other = new Set(selected);
  for (const item of group.bookmarks) other.delete(item.id);
  const ids = keep === "skip" ? [] : keep === "suggest" ? duplicateExtras([group])
    : group.bookmarks.filter(item => !protectedLink(item) && item.id !== keep).map(item => item.id);
  return updateSelection(other, ids, true);
}

// Prefer one category across the matching groups. Do not change decisions
// for an address outside the search or one that does not occur in that category.
export function preferLocation(selected, groups, categoryId) {
  const remaining = new Set(selected);
  const candidates = [];
  for (const {bookmarks} of groups) {
    if (!bookmarks.some(item => item.category_id === categoryId)) continue;
    for (const item of bookmarks) {
      remaining.delete(item.id);
      if (item.category_id !== categoryId && !protectedLink(item)) candidates.push(item.id);
    }
  }
  return updateSelection(remaining, candidates, true);
}

export function csv(rows) {
  return '\uFEFF'+rows.map(row=>row.map(value=>{
    let text = String(value ?? '');
    if (/^\s*[=+@-]/.test(text)) text = "'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  }).join(',')).join('\r\n');
}
