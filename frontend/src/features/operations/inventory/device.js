import {recovering,safeFlags} from "../../dock/navigation/runtime"
import { useState, useEffect, useRef } from "react";
import {applyReading, defaults} from "../../workspace/research/readability"
import { makeBudget } from "../../workspace/personal/budget";
import { stored, remember } from "../../../shared/core/storage";

export function useDevicePrefs(owner) {
  const key = "dock:device-prefs:" + owner;
  const read = () => {
    try {
      return JSON.parse(stored(key) || "{}") || {};
    } catch {
      return {};
    }
  };
  const [value, set] = useState(read),
    [reason, setReason] = useState(""),
    [charge, report] = useState(null);
  const [budget] = useState(makeBudget);
  const [preview,show]=useState(null)
  const signature=JSON.stringify(Object.fromEntries(Object.keys(defaults).map(k=>[k,preview?.[k]??value[k]])))
  useEffect(()=>applyReading(recovering()&&!safeFlags().has("theme")?defaults:JSON.parse(signature)),[signature]);
  useEffect(() => {
    budget.configure(value);
  }, [value, budget]);
  const paused = value.power === "always" || (value.power === "auto" && !!reason);
  const ref = useRef(value);
  function change(patch) {
    const next = { ...ref.current, ...patch };
    remember(key, JSON.stringify(next));
    ref.current = next;
    set(next);
  }
  useEffect(() => {
    ref.current = read();
    set(ref.current);
    const sync = (e) => {
      if (e.key === key) {
        ref.current = read();
        set(ref.current);
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  useEffect(() => {
    if (value.power !== "auto") {
      setReason("");
      return;
    }
    let battery,
      dead = false,
      timer,
      last = Date.now();
    function check() {
      clearTimeout(timer);
      const remain = (value.minutes || 10) * 60000 - Date.now() + last;
      const low = battery && !battery.charging && battery.level <= (value.low || 20) / 100;
      setReason(document.hidden ? "창 숨김" : low ? "배터리 부족" : remain <= 0 ? "입력 대기" : "");
      if (remain > 0) timer = setTimeout(check, remain + 5);
      if (battery) report(Math.round(battery.level * 100));
    }
    function active() {
      if (Date.now() - last < 800 && !document.hidden) return;
      last = Date.now();
      check();
    }
    const events = ["pointermove", "pointerdown", "keydown", "focus", "wheel"];
    for (const event of events) window.addEventListener(event, active, { passive: true });
    document.addEventListener("visibilitychange", check);
    check();
    navigator
      .getBattery?.()
      .then((b) => {
        if (dead) return;
        battery = b;
        check();
        b.addEventListener("levelchange", check);
        b.addEventListener("chargingchange", check);
      })
      .catch(() => {});
    return () => {
      dead = true;
      clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, active);
      document.removeEventListener("visibilitychange", check);
      battery?.removeEventListener("levelchange", check);
      battery?.removeEventListener("chargingchange", check);
    };
  }, [value.power, value.low, value.minutes]);
  useEffect(() => {
    if (!paused) return;
    document.documentElement.dataset.dockEco = "true";
    return () => delete document.documentElement.dataset.dockEco;
  }, [paused]);
  return { show, budget, value, paused, change, reason, charge };
}
export function countPair(data, app, now) {
  if (!app || (data.last === app && now - data.at < 1200000)) return {};
  const pairs = { ...data.pairs };
  if (data.last && app !== data.last && now - data.at <= 1200000) {
    const key = [data.last, app].sort().join("/");
    pairs[key] = (pairs[key] || 0) + 1;
  }
  return {
    last: app,
    at: now,
    pairs: Object.fromEntries(
      Object.entries(pairs)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 50),
    ),
  };
}
export function compactMenus(menus, device, current) {
  if (!device.simple) return menus;
  const sorted = [...menus].sort((a, b) => (device.usage?.[b] || 0) - (device.usage?.[a] || 0));
  const show = new Set(["배치", ...sorted.slice(0, 5), ...(device.keep || []), current]);
  return menus.filter((n) => show.has(n));
}
