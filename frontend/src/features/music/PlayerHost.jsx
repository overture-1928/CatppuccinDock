import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {useRail, RailCards} from "../dock/companion/Rail";
import {stored,remember} from "../../shared/core/storage";
import {useCompanion} from "../dock/companion/context";
import { Square, ListMusic } from "lucide-react";
import "../dock/layout/parking.css";
import { useCenter } from "../dock/center/useHub";
import { createPortal } from "react-dom";

import {ClipLink} from "../workspace/media/Clips"
import {AudioFocus} from "../workspace/media/Audio"
const Player = createContext(null);
const Music = lazy(() => import("./Music"));

// The same player owns the queue, local files and iframe in the app and bookmark widget.
// Keep it connected during a React route change so moving it doesn't reload the video.
function move(host, dest) {
  if (host.parentElement === dest) return;
  if (dest.moveBefore && host.isConnected && dest.isConnected) dest.moveBefore(host, null);
  else dest.append(host);
}
export function PlayerProvider({ owner, children }) {
  const [host] = useState(() => document.createElement("div"));
  const parking = useRef(null);
  const [mode, setMode] = useState(null);
  const timeout = useRef();
  const { music } = useCenter();
  const attach = useCallback(
    (node) => {
      clearTimeout(timeout.current);
      move(host, node);
      return () => {
        if (parking.current) move(host, parking.current);
        if (host.querySelector('.music[data-active="true"]')) setMode("parked");
        else timeout.current = window.setTimeout(() => setMode(null), 100);
      };
    },
    [host],
  );
  useLayoutEffect(() => () => clearTimeout(timeout.current), []);
  useLayoutEffect(() => {
    if (mode === "parked" && !music?.active && !host.querySelector('.music[data-active="true"]'))
      setMode(null);
  }, [mode, music?.active, host]);
  const [sizeAction, setSizeAction] = useState(null);
  const context = useMemo(() => ({ attach, setMode, setSizeAction, parking, parked: mode === "parked" }), [attach, mode]);
  return (
    <Player.Provider value={context}>
      <AudioFocus/><ClipLink/>{children}
      {mode &&
        createPortal(
          <Suspense fallback={null}>
            <Music owner={owner} compact={mode !== "full"} suspended={mode === "folded"}
              widget={mode === "mini" || mode === "limited"}
              limited={mode === "limited"} sizeAction={sizeAction} />
          </Suspense>,
          host,
        )}
    </Player.Provider>
  );
}
// Keep a stable host next to the active view, inside the dock.
export function PlayerParking() {
  const { parking, parked, setMode } = useContext(Player);
  const { music, openTool, board,owner } = useCenter();
  const c=useCompanion();
  const key="dock:rail-width:"+owner+":"+(board.view==="tools"?board.target:board.view);
  const [widths,set]=useState({});
  const width=widths[key]??(Number(stored(key))||0);
  const drag=useRef(null);
  const ref=useRef(null);
  const change=w=>{
    const next=w?Math.max(228,Math.min(440,Math.round(w))):0;
    set({...widths,[key]:next});remember(key,String(next));
  };
  useLayoutEffect(()=>{
    const host=ref.current.parentElement;
    if(width)host.style.setProperty("--rail-width",width+"px");
    else host.style.removeProperty("--rail-width");
    return ()=>host.style.removeProperty("--rail-width");
  },[width]);
  const rows=useRail(parked);
  return (
    <aside ref={ref} hidden={!parked&&!rows.length} className="player-rail" data-playing={parked} aria-label="독 오른쪽 위젯">
      <div role="separator" aria-orientation="vertical" aria-label="오른쪽 위젯 너비" aria-valuemin={228} aria-valuemax={440}
        aria-valuenow={width||Math.round(ref.current?.clientWidth||244)} className="cx-grip" tabIndex={0}
        title="드래그로 너비 조절 · 두 번 누르면 자동"
        onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);drag.current=[e.clientX,ref.current.offsetWidth];}}
        onPointerMove={e=>{if(drag.current)change(drag.current[1]+drag.current[0]-e.clientX);}}
        onLostPointerCapture={()=>{drag.current=null;}} onDoubleClick={()=>change(0)}
        onKeyDown={e=>{if(!["ArrowLeft","ArrowRight","Home"].includes(e.key))return;e.preventDefault();e.stopPropagation();
          change(e.key==="Home"?0:ref.current.offsetWidth+(e.key==="ArrowLeft"?16:-16));}}/>
      <header hidden={!parked}>
        <button type="button" title="음악 앱에서 열기" onClick={() => openTool("music")}>음악 플레이어 ↗</button>
        <button type="button" title="대기열 편집" aria-label="대기열 편집" onClick={()=>c.openFace("대기열")}><ListMusic size={15}/></button>
        <button type="button" title="재생 종료" aria-label="재생 종료"
          onClick={() => { music?.command("pause"); setMode(null); }}><Square size={14} /></button>
      </header>
      <div className="cp-rail-player" hidden={!parked} ref={parking}/>
      <RailCards rows={rows} key={key} parked={parked}/>
    </aside>
  );
}
export function MusicSlot({ compact, suspended, fitVideo, expand }) {
  const { attach, setMode, setSizeAction } = useContext(Player);
  const ref = useRef(null);
  useLayoutEffect(() => attach(ref.current), [attach]);
  useLayoutEffect(() => {
    if (!compact || suspended) {
      setMode(suspended ? "folded" : "full");
      return;
    }
    // Measure the slot, never the iframe or controls. Playback cannot resize the grid.
    const slot = ref.current;
    const measure = () => {
      setMode(slot.clientWidth >= 200 && slot.clientHeight >= 200 ? "mini" : "limited");
    };
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    measure();
    return () => observer.disconnect();
  }, [compact, suspended, setMode]);
  useLayoutEffect(() => {
    if (!compact) return;
    setSizeAction(fitVideo ? { label: "영상용 높이로 변경", run: fitVideo } : { label: "위젯 확대", run: expand });
    return () => setSizeAction(null);
  }, [compact, fitVideo, expand, setSizeAction]);
  return <div className="music-slot" data-widget={!!compact} ref={ref} />;
}
