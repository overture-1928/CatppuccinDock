import { tr } from "../../../shared/lib/locale";
import { useTheme } from "../../../shared/core/theme";
import { paletteFor, styleColors } from "../../../shared/core/palette";
import {recoverySettings,recovering} from "../navigation/runtime"
import {useDeck} from "../../integrations/builder/deck"
import {useBook} from "../../apps/collections/book"
import {useSpeech} from "../../workspace/research/speech"
import {useDevicePrefs} from "../../operations/inventory/device"
import {useDesk} from "../panels/useDesk"
import {usePlus} from "../tools/state"
import {useForge} from "../../studio/core"
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api.js";
import { appUrl } from "../../../shared/lib/navigation.js";

/** @type {import("react").Context<any>} */
export const HubContext = createContext(null);
export const useCenter = () => useContext(HubContext);
export const write = (path, body, method = "POST") =>
  api("hub/" + path, { method, body: JSON.stringify(body) });
const defaults = {
  fixed: false,
  focus: false,
  aliases: {},
  schedules: [],
  companions: [],
  routes: {},
  sessions: [],
  dependencies: [],
  maintenance: [],
  smart: {},
  folders: [],
  stacks: [],
  presets: [],
  templates: [],
  plugins: [],
  colors: {},
  edge: true,
  devices: false,
  footer: true,
};
const viewport = () => (innerWidth >= 1024 ? "desktop" : innerWidth >= 700 ? "tablet" : "mobile");

export function useHub(owner, enabled = true, zone = "") {
  const [audioTarget,selectAudio]=useState("")
  const local=useDevicePrefs(owner),speech=useSpeech(owner)
  const client = useQueryClient();
  const [shield, setShield] = useState(false),
    [server, chooseServer] = useState(""),
    [hoverServer, previewServer] = useState([]);
  const screenKey = "dock:screen:" + owner;
  const [screen, changeScreen] = useState(() => {
    const profile = new URLSearchParams(location.search).get("display");
    try {
      return profile ?? sessionStorage.getItem(screenKey) ?? "";
    } catch {
      return profile ?? "";
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(screenKey, screen);
    } catch {
      /* Storage may be disabled. */
    }
  }, [screen, screenKey]);
  function setScreen(name) {
    changeScreen(name);
    const url = new URL(location.href);
    if (url.searchParams.has("display")) {
      url.searchParams.delete("display");
      history.replaceState(history.state, "", url);
    }
  }

  const key = ["hub", owner],
    feedKey = ["hub-feed", owner];
  const config = useQuery({ queryKey: key, queryFn: () => api("hub"), enabled, refetchInterval: local.paused?false:120000 });
  const available = enabled && !!config.data;
  const feed = useQuery({
    queryKey: feedKey,
    queryFn: () => api("hub/feed"),
    enabled: available,
    refetchInterval: local.paused?300000:60000,
  });
  const settings = recoverySettings(config.data?.settings ?? defaults);
  const footerItems = settings.footer ? (settings.footer_items ?? ["music", "status", "automation"]) : [];
  const studioKey=["studio",owner]
  const studio=useQuery({queryKey:studioKey,queryFn:()=>api("hub/studio"),enabled:available,refetchInterval:local.paused?false:60000})
  const [temporary,setTemporary]=useState(null),[chartTime,setChartTime]=useState(null)
  const [ai,setAI]=useState({}),[aiTask,setTask]=useState(null)
  const [tabImport,importTabs]=useState(null),[versionKey,viewVersion]=useState("")
  const [receiver,listen]=useState(""),[device]=useState(()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2))
  const [display, setDisplay] = useState(null);
  const [panel, open] = useState("");
  const [readingPage, setReadingPage] = useState("");
  const [activeService, highlightService] = useState("");
  const [detail, setDetail] = useState("");
  const [split, setSplit] = useState("");
  const [stylePreview, setStylePreview] = useState(null);
  const [folder, setFolder] = useState(null);
  const [colors, preview] = useState(null);
  const theme = useTheme();
  const palette = colors?.[theme] ?? paletteFor(settings, theme);
  const [size, resize] = useState(viewport);
  const [live, online] = useState(false);
  const [pending, busy] = useState(false);
  const [notice, notify] = useState(null);
  const [hover, show] = useState(null);
  const timer = useRef();
  const [bundleCompare,setBundleCompare]=useState(null),[activeBundle,setActiveBundle]=useState("")
  const [music, setMusic] = useState(null);
  const lock = useRef(false);
  useEffect(() => {
    const change = () => resize(viewport());
    addEventListener("resize", change);
    return () => {
      removeEventListener("resize", change);
      clearTimeout(timer.current);
    };
  }, []);
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    const previous = Object.entries(styleColors(palette)).map(([key, color]) => {
      const name = "--" + key;
      const old = root.getPropertyValue(name);
      root.setProperty(name, color);
      return () => (old ? root.setProperty(name, old) : root.removeProperty(name));
    });
    return () => previous.forEach((fn) => fn());
  }, [palette]);
  useEffect(() => {
    if (!available || !window.EventSource) return;
    let stream, prior;
    const refresh = (name) => client.invalidateQueries({ queryKey: [name, owner] });
    function connect() {
      stream?.close();
      if (document.hidden) {
        online(false);
        return;
      }
      stream = new EventSource(appUrl("api/hub/stream"));
      stream.onerror = () => online(false);
      stream.addEventListener("metrics",e=>{
        const delta=new Map(JSON.parse(e.data).map(row=>[row.id,row]))
        client.setQueryData(["hub-feed",owner],old=>old&&({...old,services:old.services.map(s=>{
          const v=delta.get(s.id)
          return v&&(!s.at||s.at<=v.at)?{...s,...v}:s
        })}))
      });
      stream.onmessage = (e) => {
        online(true);
        const next = JSON.parse(e.data);
        if (prior) {
          if (next[3] !== prior[3]) refresh("hub");
          if (next[0] !== prior[0]) {refresh("today"); refresh("desk");}
          if (next[5] !== prior[5]) ["dashboard", "bookmark-grid", "catalog"].forEach(refresh);
          if (next[2] !== prior[2] || next[4] !== prior[4]) refresh("reading");
        } else if ((client.getQueryData(["hub", owner])?.revision || "") !== (next[3] || "")) refresh("hub");
        if (!prior || prior.some((v, i) => v !== next[i])) refresh("hub-feed");
        prior = next;
      };
    }
    connect();
    document.addEventListener("visibilitychange", connect);
    return () => {
      stream?.close();
      document.removeEventListener("visibilitychange", connect);
    };
  }, [client, owner, available]);
  function setPanel(name, serviceId = "") {
    highlightService(name === "상태" ? serviceId : "");
    if (name !== "보관함") setReadingPage("");
    notify(null);
    preview(null);
    setStylePreview(null);
    open(name);
    show(null);
  }
  async function perform(fn, message = tr("저장했습니다.")) {
    if (lock.current) return false;
    lock.current = true;
    busy(true);
    notify(null);
    try {
      await fn();
      if (message) notify({ message });
      client.invalidateQueries({ queryKey: feedKey });
      return true;
    } catch (error) {
      notify({ error: true, message: error.message });
      if (error.status === 409) client.invalidateQueries({ queryKey: key });
      return false;
    } finally {
      lock.current = false;
      busy(false);
    }
  }
  function save(patch) {
    if(recovering())return perform(()=>{throw Error("독 설정 저장은 일반 모드에서 가능합니다.")})
    return perform(async () => {
      const result = await api("hub", {
        method: "PUT",
        body: JSON.stringify({ revision: config.data.revision, settings: { ...settings, ...patch } }),
      });
      client.setQueryData(key, result);
    });
  }
  const pages = useQuery({
    queryKey: ["dock-pages", owner],
    queryFn: () => api("hub/pages"),
    enabled: available && settings.extra?.captures !== false,
    staleTime: 60000,
  });
  const watched = settings.extra?.watchPages?.join(",") || "";
  useEffect(() => {
    if (!watched || !available) return;
    const keys = watched.split(",");
    let stopped = false;
    async function poll() {
      for (const id of keys) {
        if (stopped || document.hidden) return;
        try {
          const result = await write("pages/" + id + "/watch", {});
          if (result.changed) client.invalidateQueries({ queryKey: ["hub-feed", owner] });
        } catch {
          /* Compare on demand to see the detailed error. */
        }
      }
    }
    const first = setTimeout(poll, 8000);
    const timer = setInterval(poll, 900000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [watched, available, owner, client]);
  function smart(id) {
    const widget = settings.smart[id];
    const page =
      !widget && settings.extra?.captures !== false && pages.data?.some((r) => r.id === id) ? id : null;
    const bindings = settings.extra?.bindings?.[id] || [];
    const linked = bindings.find((k) =>
      Object.values(settings.extra?.dynamic || {}).some((r) => r.servers.includes(k)),
    );
    if (!available || !config.data) return {};
    const enter = (e) => {
      clearTimeout(timer.current);
      const rect = e.currentTarget.getBoundingClientRect();
      timer.current = setTimeout(() => {
        if (linked) previewServer(bindings);
        show({ rect, widget, page, link:id });
      }, 310);
    };
    const leave = () => {
      previewServer([]);
      clearTimeout(timer.current);
      show(null);
    };
    return { onMouseEnter: enter, onFocus: enter, onBlur: leave,onDragStartCapture:leave, onMouseLeave: leave };
  }
  const modes=useBook(owner,available&&!recovering(),perform,"work-modes")
  const linkup=useBook(owner,available&&!recovering(),perform,"linkup")
  const wave=useBook(owner,available&&!recovering(),perform,"dock")
  const [skinTrial,trySkin]=useState(undefined)
  const desk=useDesk(owner,enabled,zone)
  const plus=usePlus(owner,available,perform)
  const forge=useForge(owner,available,setPanel,perform)
  const [yearSource] = useState(()=>new URLSearchParams(location.hash.slice(1)))
  const projectEntry=yearSource.get("book-project")
  useEffect(()=>{
    if(!available)return
    const photo=yearSource.get("book-photo")
    if(!photo&&!projectEntry)return
    if(photo)desk.setBook({id:photo})
    const panel=photo?"자료":"세션"
    forge.setJump({panel,section:photo?"파일 · 사진 앨범 · 전자책 · OCR":"프로젝트 공간"})
    setPanel(panel)
    history.replaceState(history.state,"",location.pathname+location.search)
  },[available])
  const deck=useDeck(owner,linkup.data)
  return {deck,linkup,wave,modes,skinTrial,trySkin,projectEntry,bundleCompare,setBundleCompare,activeBundle,setActiveBundle,speech,audioTarget,selectAudio,
    local,desk,plus,forge, studio,temporary,setTemporary,chartTime,setChartTime,ai,aiTask,setTask,receiver,listen,remoteId:device,tabImport,importTabs,versionKey,viewVersion,
    saveStudio: patch=>perform(async()=>{
      if(!studio.data)throw Error("설정을 불러오세요.")
      try {client.setQueryData(studioKey,await write("studio",{...studio.data,...patch},"PUT"))}
      catch(e){studio.refetch();throw e}
    }),
    askAI:(seed={})=>{setAI(seed);setTask(t=>t?.busy?t:null);setPanel("AI")},
    enabled,
    shield,
    setShield,
    screen,
    setScreen,
    server,
    chooseServer,
    hoverServer,
    refreshSettings: config.refetch,refreshFeed:feed.refetch,
    ready: !!config.data,
    settings,
    footerItems,
    stylePreview,
    setStylePreview,
    detail,
    split,
    setSplit,
    readingPage,
    openPage(id) {
      setReadingPage(id);
      setPanel("보관함");
    },
    inspect(id) {
      setDetail(id);
      setPanel("상세");
    },
    extra: settings.extra ?? {},
    saveExtra: (patch) => save({ extra: { ...settings.extra, ...patch } }),
    device: settings.devices ? size : "",
    size,
    live,
    save,
    perform,
    discord: config.data?.discord,
    panel,
    activeService,
    setPanel,
    folder,
    setFolder(value) {
      notify(null);
      setFolder(value);
    },
    preview,
    colors,
    display,
    setDisplay,
    pending,
    notice,
    hover,
    smart,
    music,
    setMusic,
    ...(feed.data ?? { events: [], monitors: [], services: [], probes: [] }),
  };
}
