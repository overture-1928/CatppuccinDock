import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useRef, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { scoreTracks } from "./listening";
import { Pick } from "../../dock/panels/Shared";
import { jelly } from "../../dock/panels/logic";
import { validId } from "../music";

import {Mixer,audioGraph} from "../../workspace/media/Audio"
export function Spectrum({ audio }) {
  const h=useCenter()
  function enable(){
    try{
      if(!graph.current)graph.current=audioGraph(audio.current)
      if(h.local.value.eq)graph.current.apply(h.local.value.eq)
      return graph.current.context
    }catch{warn("오디오 조정 기능을 사용할 수 없습니다.")}
  }
  const [mode, set] = useState(""),
    [issue, warn] = useState("");
  const canvas = useRef(null),
    graph = useRef(null);
  async function change() {
    try {
      const context=enable()
      if(!context)return
      await context.resume();
      set(mode === "" ? "주파수" : mode === "주파수" ? "파형" : "");
    } catch {
      warn("이 환경에서는 시각화를 사용할 수 없습니다.");
    }
  }
  useEffect(
    () => () => {
      graph.current?.context.close().catch(() => {});
    },
    [],
  );
  useEffect(() => {
    if (!mode || !graph.current) return;
    const { node } = graph.current,
      c = canvas.current,
      ctx = c.getContext("2d");
    const v = new Uint8Array(node.frequencyBinCount);
    let frame = 0;
    function paint() {
      frame = requestAnimationFrame(paint);
      if (!c.clientWidth) return;
      ctx.clearRect(0, 0, 560, 100);
      ctx.fillStyle = ctx.strokeStyle = getComputedStyle(c).color;
      if (mode === "파형") {
        node.getByteTimeDomainData(v);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        for (let i = 0; i < v.length; i++) ctx.lineTo((i * 560) / v.length, (v[i] / 255) * 100);
        ctx.stroke();
      } else {
        node.getByteFrequencyData(v);
        for (let i = 0; i < 70; i++) {
          const k = Math.round(i * i * 0.09),
            amp = Math.max(...v.subarray(k, k + 6)) / 255;
          ctx.fillRect(i * 8, 100 - amp * 96, 5, amp * 96);
        }
      }
    }
    paint();
    return () => cancelAnimationFrame(frame);
  }, [mode]);
  return (
    <><Mixer graph={graph} enable={enable}/>
    <button
      type="button"
      className="or-wave"
      onClick={change}
      aria-label="오디오 시각화"
      title="주파수 → 파형 → 끄기"
    >
      {mode && <canvas width="560" height="100" ref={canvas} />}
      <small>{issue || mode || "오디오 시각화"}</small>
    </button></>
  );
}
export function Smart({ catalog, liked, taste, start, close }) {
  const h = useCenter(),
    [mode, set] = useState("시간대 추천"),
    [genre, select] = useState("");
  const options = [...new Set(catalog.map((t) => t.genre).filter(Boolean))];
  const list = scoreTracks(
    catalog.filter((t) => !genre || t.genre === genre),
    liked,
    taste.items,
    Number(h.clockTime.slice(0, 2)),
    mode,
  );
  const tracks = list.map((v) => ({
    id: v.id,
    artist: v.artist,
    title: v.title,
    genre: v.genre,
    file: v.file,
  }));
  return (
    <>
      <div className="dk-row">
        {["시간대 추천", "자주 듣는 곡", "발견"].map((n) => (
          <button key={n} aria-pressed={mode === n} onClick={() => set(n)}>
            {n}
          </button>
        ))}
      </div>
      <Pick
        label="장르 선택"
        empty="전체"
        value={genre}
        items={options.map((id) => ({ id, name: id }))}
        set={select}
      />
      <div className="dk-row">
        <button
          disabled={!tracks.length}
          onClick={() => {
            start(tracks[0], tracks);
            close();
          }}
        >
          {tr("추천")} {tracks.length}곡 재생
        </button>
        <button onClick={async () => await askUser("이 기기의 음악 추천 기록을 지울까요?") && taste.clear()}>
          추천 기록 초기화
        </button>
      </div>
      {list.map((v, i) => (
        <button
          key={v.id}
          onClick={() => {
            start(tracks[i], tracks);
            close();
          }}
        >
          {v.title}
          <small>{v.reason}</small>
        </button>
      ))}
    </>
  );
}
import {Outputs} from "../../workspace/teams/Rooms"
export function Rooms({ track, controls,handoff }) {
  const h = useCenter(),
    device = h.remoteId,
    [name, set] = useState(h.receiver || "내 방"),
    [targets, choose] = useState([]),
    [volume, level] = useState(60),
    [message, say] = useState("");
  const q = useQuery({
    queryKey: ["rooms", h.owner, device],
    queryFn: () => write("studio/devices", { device }),
    refetchInterval: 4000,
  });
  const devices = q.data?.devices || [];
  const active = targets.filter((k) => devices.some((r) => r.id === k));
  const canCue = track && !track.file && (validId(track.id) || jelly(track.id));
  async function send(action) {
    try {
      const offset = Math.floor(controls.current?.position() || 0);
      const result = await write("studio/rooms", {
        action,
        targets: active,
        device,
        volume,
        offset,
        track:
          action === "cue"
            ? { id: track.id, title: track.title.slice(0, 240), artist: (track.artist || "").slice(0, 160) }
            : null,
      });
      say(result.count + "대에 요청을 보냈습니다.");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <>
      <small>
        같은 계정에서 수신을 허용하고 음악 앱을 열어 두세요. 브라우저가 재생을 차단하면 해당 창에서 한 번
        재생하세요. 기기별로 재생 시작 시각이 다를 수 있습니다.
      </small>
      <div className="dk-row">
        <input
          aria-label="재생 기기 이름"
          maxLength={50}
          value={name}
          onChange={(e) => set(e.target.value)}
          disabled={!!h.receiver}
        />
        <button
          disabled={!name.trim()}
          onClick={() => {
            if (h.receiver) write("studio/devices", { device, leave: true }).catch(() => {});
            h.listen(h.receiver ? "" : name.trim());
          }}
        >
          {h.receiver ? "수신 중지" : "이 창에서 수신 허용"}
        </button>
      </div>
      {devices.length === 0 && <small>다른 수신 기기를 기다리는 중입니다.</small>}
      {devices.map((v) => (
        <label className="checkbox-label" key={v.id}>
          <input
            type="checkbox"
            checked={active.includes(v.id)}
            onChange={(e) => choose(e.target.checked ? [...active, v.id] : active.filter((k) => k !== v.id))}
          />
          {v.name} {v.output&&" · "+v.output} {v.song && " · " + v.song + (v.playing ? " ▶" : " Ⅱ")}
        </label>
      ))}
      <Outputs controls={controls} handoff={handoff}/>
      <button disabled={active.length!==1||!canCue||!!handoff.pending} onClick={()=>handoff.transfer(active[0])}>재생 확인 후 한 방으로 인계</button>
      {handoff.notice&&<small>{handoff.notice}</small>}
      <button disabled={!active.length || !canCue} onClick={() => send("cue")}>
        현재 곡과 재생 위치 보내기 · {active.length}대
      </button>
      <div className="dk-row">
        {Object.entries({ previous: "이전", play: "재생", pause: "일시 중지", next: "다음" }).map(
          ([id, title]) => (
            <button key={id} disabled={!active.length} onClick={() => send(id)}>
              {title}
            </button>
          ),
        )}
      </div>
      <div className="dk-row">
        <input
          aria-label="출력 음량"
          type="range"
          min="0"
          max="100"
          value={volume}
          onChange={(e) => level(+e.target.value)}
        />
        <button disabled={!active.length} onClick={() => send("volume")}>
          음량 {volume}% 적용
        </button>
      </div>
      <small>{q.error?.message || message}</small>
    </>
  );
}
