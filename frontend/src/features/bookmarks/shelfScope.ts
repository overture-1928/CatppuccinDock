export type ShelfScope = Partial<Record<"tab" | "category" | "site" | "tag" | "from" | "until", string>>;

export type ShelfLink = {
  id:string;
  tabId:string;
  category_id:string;
  tabName:string;
  categoryName:string;
  site:string;
  tags?:unknown;
  visitedDay?:string;
};

export function siteName(url:string) {
  try {
    // Never include credentials, private paths or query parameters in the list.
    return new URL(url).host;
  } catch { return ""; }
}

export function withinScope(row:ShelfLink, filter:ShelfScope) {
  return (!filter.tab || filter.tab===row.tabId) &&
    (!filter.category || filter.category===row.category_id) &&
    (!filter.site || filter.site===row.site) &&
    (!filter.tag || (Array.isArray(row.tags) && row.tags.includes(filter.tag))) &&
    (!filter.from || !!row.visitedDay && row.visitedDay>=filter.from) &&
    (!filter.until || !!row.visitedDay && row.visitedDay<=filter.until);
}

export function scopeOptions(rows:ShelfLink[], tab?:string) {
  const tabs=new Map<string,string>(), categories=new Map<string,string>();
  const sites=new Set<string>(), tags=new Set<string>();
  for (const row of rows) {
    tabs.set(row.tabId,row.tabName);
    if(!tab || row.tabId===tab)
      categories.set(row.category_id,tab ? row.categoryName : row.tabName+" / "+row.categoryName);
    if(row.site)sites.add(row.site);
    if(Array.isArray(row.tags))for(const tag of row.tags){
      if(typeof tag==="string" && tag)tags.add(tag);
    }
  }
  return {tabs,categories,sites:[...sites].sort(),tags:[...tags].sort()};
}

export function visitDates(visits:{id:string;at:number}[], zone:string) {
  const fmt=new Intl.DateTimeFormat("sv-SE",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
  return new Map(visits.map(v=>[v.id,fmt.format(v.at*1000)]));
}
