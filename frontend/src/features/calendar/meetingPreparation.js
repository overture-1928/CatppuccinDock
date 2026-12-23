import { safeAddress } from "../bookmarks/collections.js";

export const attachmentLimit = 40;
export const sections = ["links", "tasks", "documents"];

export function meetingDraft(value) {
  return {
    notes: value?.notes ?? "",
    ...Object.fromEntries(sections.map(key => [key, [...new Set(value?.[key] || [])]])),
  };
}

export function hasPreparation(data) {
  return !!(data?.notes?.trim() || sections.some(key => data?.[key]?.length));
}

export function parsePlace(place = "") {
  const text = [], links = new Map();
  for (const token of (place || "").trim().split(/\s+/)) {
    if (!/^https?:\/\//i.test(token)) {
      text.push(token);
      continue;
    }
    try {
      const url = safeAddress(token);
      links.set(url, {url, host:new URL(url).host});
    } catch {
      // Invalid URLs and embedded credentials do not belong in previews or exports.
    }
  }
  return { text:text.join(" "), links:[...links.values()] };
}

export function placeLabel(place) {
  const {text,links} = parsePlace(place);
  return [text,...links.map(item=>item.host)].filter(Boolean).join(" · ");
}

export function resolveMeeting(data, sources) {
  const result = {};
  for (const key of sections) {
    const index = new Map(sources[key].map(item=>[item.id,item]));
    result[key] = data[key].map(id=>index.get(id)).filter(Boolean);
  }
  return result;
}

// Only saved, visible titles and the meeting note can match a preparation search.
// Wiki bodies, bookmark URLs and unlinked records are never indexed.
export function meetingSearch(meetings, sources) {
  const names = Object.fromEntries(sections.map(key => [key,
    new Map(sources[key].map(item=>[item.id,item.name || item.title]))]));
  const index = new Map();
  for (const [id,data] of Object.entries(meetings)) {
    if (!hasPreparation(data)) continue;
    const parts = [data.notes];
    for (const key of sections) for (const item of data[key] || []) parts.push(names[key].get(item));
    const text = parts.filter(Boolean).join(" ");
    if (text.trim()) index.set(id,text);
  }
  return index;
}

export function meetingSummary(event, day, notes, selected) {
  const lines = [event.title, [day,event.time,parsePlace(event.place).text].filter(Boolean).join(" · ")];
  if (notes.trim()) lines.push("",notes.trim());
  const tasks = selected.tasks.map(row => "- ["+(row.done?"x":" ")+"] "+row.name+(row.due?" ("+row.due+")":""));
  const materials = [...selected.links.map(row=>row.name), ...selected.documents.map(row=>row.title)];
  if (tasks.length) lines.push("",...tasks);
  if (materials.length) lines.push("",...materials.map(name=>"- "+name));
  return lines.join("\n");
}
