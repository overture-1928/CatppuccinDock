import { searchSettings } from "./settingsSearch.js";
import { serviceGroup, serviceKeywords, serviceRank } from "../integrations/serviceDirectory.js";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { tr } from "../../shared/lib/locale.js";

const service = section => section.group === "integrations" || section.id === "proxmox";

// Only the sections returned by navigation are allowed to contribute destinations.
// Search locally. Never put the search text or a connection name in a URL.
export function quickSettings(sections, connections, query, servicesOnly = false) {
  const term = query.normalize("NFKC").trim().toLocaleLowerCase();
  const match = textMatcher(term);
  const available = new Map(sections.map(row => [row.id, row]));
  const rows = [];
  const add = (section, name, hint, anchor, kind, state, description) => {
    const exact = term && [name,kind === "service" ? section.id : ""].some(value => value.toLocaleLowerCase() === term);
    const directTitle = term && kind==="settings" && match(name);
    rows.push({section:section.id, name, hint, anchor, kind, state, description,
      key:JSON.stringify([section.id, anchor, name]), icon:section.icon,
      score:exact ? 0 : kind === "connection" || directTitle ? 1 : kind === "service" && term ? 2 : kind === "service" ? 4 : 3});
  };
  for (const row of connections) {
    const section = available.get(row.provider);
    if (!section || !service(section) || !/^[a-z0-9-]+$/.test(row.id)) continue;
    if (match([row.name, section.name, serviceKeywords(section.id)].join(" "))) {
      add(section, row.name, tr(section.name), "connection-" + row.id, "connection", row.state);
    }
  }
  for (const section of sections.filter(service)) {
    if (match([section.name, tr(section.name), serviceKeywords(section.id)].join(" "))) {
      add(section, tr(section.name), tr(serviceGroup(section.id).name), section.id === "proxmox" ? "proxmox" : undefined, "service");
    }
  }
  if (!servicesOnly) {
    if (!term) {
      for (const section of sections.filter(s => !service(s)))
        add(section, tr(section.name), tr("설정"), undefined, "settings");
    } else {
      const direct = new Set(rows.filter(row => row.kind === "service").map(row => row.section));
      for (const hit of searchSettings(sections, term)) {
        if (direct.has(hit.section)) continue;
        const section = available.get(hit.section);
        add(section, hit.title, hit.sectionName, hit.anchor, service(section) ? "service" : "settings", undefined, hit.description);
      }
    }
  }
  return rows.sort((a,b) => a.score - b.score || (a.kind === "service" && b.kind === "service"
    ? serviceRank(a.section) - serviceRank(b.section) || a.name.localeCompare(b.name) : 0));
}

export function settingsPath(row) {
  const params = new URLSearchParams({section:row.section});
  if (row.anchor) params.set("anchor",row.anchor);
  return "admin/?" + params;
}
