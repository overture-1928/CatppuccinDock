import { useState, useEffect } from "react";
import { stored, remember } from "../../../shared/core/storage";

import { matches, filtered } from "./rules";
export function useDeck(owner, data) {
  const key = "dock:desktop:" + owner;
  const [pref, set] = useState(() => {
    try {
      return JSON.parse(stored(key)) || {};
    } catch {
      return {};
    }
  });
  const [time, tick] = useState(new Date());
  const [place, locate] = useState("");
  const desktops = data?.desktops || [],
    profiles = data?.profiles || [];
  const app = new URLSearchParams(location.search).get("app");
  const [last, launch] = useState(app);
  useEffect(() => {
    if (app && app !== "all") launch(app);
  }, [app]);
  const auto = desktops.some((d) => d.automatic);
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => tick(new Date()), 15000);
    return () => clearInterval(t);
  }, [auto]);
  useEffect(() => {
    if (pref.gps && navigator.geolocation) {
      const k = navigator.geolocation.watchPosition(
        (p) => locate(area(p.coords)),
        () => locate(""),
        { maximumAge: 60000 },
      );
      return () => navigator.geolocation.clearWatch(k);
    }
    locate("");
  }, [pref.gps]);
  const current =
    desktops.find((v) => v.id === pref.id) ||
    (!pref.id && desktops.find((v) => matches(v, time.toTimeString().slice(0, 5), place, last)));
  function change(p) {
    const next = { ...pref, ...p };
    set(next);
    remember(key, JSON.stringify(next));
  }
  return {
    pref,
    change,
    place,
    current,
    desktops,
    profiles,
    visible: (w) => filtered(w, pref, profiles),
    tile: (id, w) => (!current || current.tiles.includes(id)) && filtered(w, pref, profiles),
  };
}
export const area = (c) => [c.latitude.toFixed(2), c.longitude.toFixed(2)].join(", ");
export function period(h, item) {
  const pref=h?.deck?.pref||{},range=pref.period;
  const variables=h?.linkup?.data?.variables?.filter(v=>!v.widgets.length||v.widgets.includes(item.id))
  if(variables?.length&&(item.widget_type.startsWith("prometheus.")||item.widget_type==="custom.canvas")){
   const replace=q=>q?.replace(/\$\{([a-zA-Z]\w*)\}/g,(raw,k)=>{
    const v=variables.find(row=>row.token===k)
    if(!v)return raw
    const options=v.values.split(",")
    return options.includes(pref.vars?.[v.id])?pref.vars[v.id]:options[0]
   })
   const config={...item.config,_bound:true}
   if(config.query)config.query=replace(config.query)
   if(config.metrics)config.metrics=config.metrics.map(m=>({...m,query:replace(m.query)}))
   if(config.blocks)config.blocks=config.blocks.map(b=>b.kind==="prometheus"?{...b,content:replace(b.content)}:b)
   item={...item,config}
  }
  return range && (item.widget_type.startsWith("prometheus.") || item.widget_type === "custom.canvas")
    ? { ...item, config: { ...item.config, window: range, _range: range } }
    : item;
}
export function go(h, panel, section) {
  h.forge.setJump({ panel, section });
  h.setPanel(panel);
}
