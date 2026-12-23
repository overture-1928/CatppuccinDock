import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../../../shared/lib/api";
export const change = (path, data, method = "POST") =>
  api("hub/plus" + path, { method, body: data === undefined ? undefined : JSON.stringify(data) });
export function usePlus(owner, enabled, perform) {
  const cache = useQueryClient(),
    key = ["plus", owner];
  const q = useQuery({ queryKey: key, queryFn: () => api("hub/plus"), enabled, staleTime: 30000 });
  const [jobDate,setJobDate]=useState("")
  const [selectedVM,selectVM]=useState({}),[range,setRange]=useState(""),[configure,setConfigure]=useState(""),[startPane,setStartPane]=useState(null)
  const [wires, wire] = useState(false);
  const [pane, show] = useState(null),
    [pin, setPin] = useState(null);
  const pinKey = "dock:pin:" + owner;
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(pinKey));
      if (saved?.until > Date.now()) setPin(saved);
    } catch {
      /*storage disabled*/
    }
  }, [pinKey]);
  function pinFor(id, minutes) {
    const v = id ? { id, until: Date.now() + minutes * 60000 } : null;
    try {
      sessionStorage.setItem(pinKey, JSON.stringify(v));
    } catch {
      /*this window only*/
    }
    setPin(v);
  }
  useEffect(() => {
    if (!pin) return;
    const timer = setTimeout(() => setPin(null), Math.max(0, pin.until - Date.now()));
    return () => clearTimeout(timer);
  }, [pin]);
  const save = (patch) =>
    perform(async () => {
      if (!q.data) throw Error("설정이 로드되지 않았습니다.");
      try {
        const prefs = await change("", { ...q.data.prefs, ...patch }, "PUT");
        cache.setQueryData(key, { ...q.data, prefs });
      } catch (e) {
        if (e.status === 409) q.refetch();
        throw e;
      }
    });
  return {
    jobDate,setJobDate,selectedVM,selectVM,range:range||q.data?.prefs.horizon||"24h",setRange,configure,setConfigure,startPane,setStartPane,
    wires,
    wire,
    pane,
    show,
    pin,
    pinFor,
    save,
    prefs: q.data?.prefs || {},
    admin: q.data?.admin,
    ready: !!q.data,
  };
}

export function affected(root, edges) {
  const ids = new Set([root]);
  for (let n = 0; n <= edges.length; n++) {
    const count = ids.size;
    for (const e of edges) if (ids.has(e.source)) ids.add(e.target);
    if (count === ids.size) break;
  }
  return ids;
}
export function transform(rows, { field, where, group, factor = 1, order = "desc" }) {
  const sums = new Map(),
    values = [];
  for (const row of rows) {
    if (where && !JSON.stringify(row).toLowerCase().includes(where.toLowerCase())) continue;
    const value = row[field];
    if (value == null || value === "" || !Number.isFinite(Number(value))) continue;
    if (!group) {
      values.push([String(row.name ?? values.length + 1), Number(value) * Number(factor)]);
      continue;
    }
    const key = String(row[group] ?? "—");
    sums.set(key, (sums.get(key) || 0) + Number(value) * Number(factor));
  }
  return (group ? [...sums] : values).sort((a, b) => (order === "asc" ? 1 : -1) * (a[1] - b[1]));
}
