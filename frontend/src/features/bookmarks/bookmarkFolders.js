import { safeAddress } from "./collections.js";

// Keep these limits in sync with hub.schemas.Folder and Settings.
export const folderSize = 64;
export const folderLimit = 40;
export const batchSize = 10;

export function planFolder(folders, original, value, ids) {
  const name = value.trim();
  const index = original ? folders.findIndex(f => f.name === original.name) : -1;
  if (original && folders[index]?.ids.join(" ") !== original.ids.join(" ")) {
    return { error: "폴더가 변경됐습니다. 다시 열어 주세요." };
  }
  if (!name || name.length > 80 || [...name].some(c => c.charCodeAt(0) < 32)) return { error: "폴더 이름을 입력하세요." };
  if (folders.some((f, i) => i !== index && f.name === name)) return { error: "이미 사용 중인 폴더 이름입니다." };
  const members = new Set(ids);
  if (!members.size) return { error: "북마크를 선택하세요." };
  if (members.size > folderSize) return { error: "폴더 하나에 64개까지 담을 수 있습니다." };

  // A bookmark can belong to only one flat folder. Preview all transfers before saving.
  const target = { name, ids: [...members] };
  const moves = [];
  const next = [];
  for (const [i, folder] of folders.entries()) {
    if (i === index) {
      next.push(target);
      continue;
    }
    const remaining = folder.ids.filter(id => !members.has(id));
    const count = folder.ids.length - remaining.length;
    if (count) moves.push({ name: folder.name, count, empty: !remaining.length });
    if (remaining.length) next.push(count ? { ...folder, ids: remaining } : folder);
  }
  if (!original) next.push(target);
  if (next.length > folderLimit) return { error: "폴더는 40개까지 만들 수 있습니다." };
  const unchanged = name === original?.name && target.ids.join(" ") === original.ids.join(" ");
  return { folders: next, target, moves, unchanged };
}

export function destinations(rows) {
  const links = [], seen = new Set();
  let duplicates = 0;
  for (const row of rows) {
    let url;
    try { url = safeAddress(row.url); } catch { continue; }
    if (seen.has(url)) { duplicates++; continue; }
    links.push({ ...row, url });
    seen.add(url);
  }
  return { links, duplicates };
}

// With windowFeatures=noopener, window.open returns null even on success.
// Detach the blank tab before navigating it and suppress the referrer.
export function openFolderLink(url) {
  let tab;
  try {
    const address = safeAddress(url);
    tab = window.open("about:blank", "_blank");
    if (!tab || tab.closed) return false;
    tab.opener = null;
    if (tab.opener !== null) throw new Error();
    const anchor = tab.document.createElement("a");
    anchor.href = address;
    anchor.rel = "noopener noreferrer";
    anchor.referrerPolicy = "no-referrer";
    tab.document.body.append(anchor);
    anchor.click();
    return true;
  } catch {
    tab?.close();
    return false;
  }
}

export function launchBatch(links, open = openFolderLink) {
  let count = 0;
  const limit = Math.min(batchSize, links.length);
  while (count < limit && open(links[count].url)) count++;
  return { opened: links.slice(0, count), remaining: links.slice(count), blocked: count < limit };
}
