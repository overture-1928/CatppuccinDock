import {useTray} from "../navigation/useTray"
import {useArchive} from "../insights/history"
import { useState, useRef,useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import "./desk.css";

export function useDesk(owner, available, zone) {
  const tray=useTray(owner)
  const cache = useQueryClient(),
    key = ["desk", owner],
    busy = useRef(false);
  const [contexts,send]=useState({}), [sleep,setSleep]=useState(null)
  useEffect(()=>{
    if(!sleep)return
    const timer=setTimeout(()=>setSleep(null),Math.max(0,sleep.until-Date.now())+1500)
    return ()=>clearTimeout(timer)
  },[sleep])
  const [incident,setIncident]=useState(null)
  const [book,setBook]=useState(null)
  const [cue,setCue]=useState(null)
  const [screen, show] = useState(null),
    [sources, choose] = useState({}),
    [rewind, seek] = useState(0),
    [issue, warn] = useState(""),
    [saving, setSaving] = useState(false);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api("hub/desk", { signal }),
    enabled: available,
    refetchInterval: 60000,
  });
  const prefs = query.data?.prefs;
  const archive=useArchive(owner,prefs?.history_sync,JSON.stringify(prefs?.history_local||[]))
  async function save(patch) {
    if (!prefs || busy.current) return false;
    busy.current = true;
    setSaving(true);
    warn("");
    try {
      const next = await api("hub/desk", {
        method: "PUT",
        body: JSON.stringify({
          ...prefs,
          zone: zone || prefs.zone,
          ...patch,
        }),
      });
      await cache.cancelQueries({ queryKey: key });
      cache.setQueryData(key, (old) => ({ ...old, prefs: next }));
      return true;
    } catch (e) {
      warn(e.message);
      query.refetch();
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  function put(group, id, value) {
    const next = { ...prefs[group] };
    if (value == null) delete next[id];
    else next[id] = value;
    return save({ [group]: next });
  }
  return {
    ...query.data,
    incident,setIncident,tray,contexts,send,sleep,setSleep, configure:patch=>save({utility:{...prefs?.utility,...patch}}),
    archive,cue,setCue,book,setBook,
    screen,
    show,
    sources,
    choose,
    rewind,
    seek,
    save,
    put,
    saving,
    issue: issue || query.error?.message,
    refresh: query.refetch,
  };
}
