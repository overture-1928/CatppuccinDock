import { hostOf } from "./collections.js";
import { bookmarkColor } from "./bookmarkColors.js";
import { daysUntil } from "../../shared/lib/planner.js";

export function readingText(link, location) {
  const tags = Array.isArray(link.tags) ? link.tags.map(tag => "#"+tag) : [];
  return [link.name, link.url, location, ...tags].join(" ");
}

// Use a single formatter per projection. A saved day is a calendar day in
// the dock's configured zone, including on days shorter or longer than 24h.
export function readingDetails(tabs, savedAt, zone) {
  const details = new Map();
  const formatter = new Intl.DateTimeFormat("sv-SE", {timeZone:zone, year:"numeric",month:"2-digit",day:"2-digit"});
  for (const tab of tabs) for (const category of tab.categories) for (const [index,link] of category.links.entries()) {
    if (!Object.hasOwn(savedAt,link.id)) continue;
    const timestamp = savedAt[link.id];
    const location = tab.name+" · "+category.name;
    details.set(link.id, {
      location, tab:tab.id, color:bookmarkColor(link,index), site:hostOf(link.url), text:readingText(link, location),
      date:Number.isFinite(timestamp) ? formatter.format(timestamp*1000) : "",
    });
  }
  return details;
}

export function withinPeriod(date, today, period) {
  if (!period) return true;
  if (!date) return false;
  const days = daysUntil(today, date);
  return period==="week" ? days>=0 && days<7 : days>=30;
}

// A bookmark can be removed, then saved again under the same ID. Only the
// original saved instance belongs to an interrupted selection or reading run.
export function unchangedSaves(ids, before, current) {
  return ids.filter(id=>Number.isFinite(before?.[id]) && current?.[id]===before[id]);
}

export function visitMatches(mode, saved, visited) {
  if (!mode) return true;
  if (!Number.isFinite(saved)) return false;
  const opened = Number.isFinite(visited) && visited >= saved;
  return mode==="opened" ? opened : !opened;
}

// Prefer the following link if the current one disappeared. At the end,
// fall back to the preceding link. The source order stays fixed across refreshes.
export function readingCursor(sequence, current, available) {
  const ids = sequence.filter(id=>available.has(id));
  const at = sequence.indexOf(current);
  const next = ids.indexOf(current);
  const index = next >= 0 ? next : Math.min(ids.length-1, sequence.slice(0,Math.max(0,at)).filter(id=>available.has(id)).length);
  return { ids, index };
}
