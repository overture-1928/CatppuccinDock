import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect, useRef } from "react";
import { Play, Pause, AudioLines, SkipBack, SkipForward, SlidersHorizontal } from "lucide-react";
import { useCenter } from "../../dock/center/useHub";
import { SpeechBar } from "../research/Study";
import { Sheet } from "../../dock/panels/Shared";

const kinds = { music: "음악", podcast: "팟캐스트", radio: "라디오", speech: "읽어주기" };
const radioKind = (m) => (m.track?.podcast ? "podcast" : "radio");
export function AudioFocus() {
  const h = useCenter(),
    m = h.forge.media,
    s = h.speech,
    radio = radioKind(m),
    before = useRef([]);
  const ids = [h.music?.playing && "music", m.track && m.sounding && radio, s.playing && "speech"].filter(
    Boolean,
  );
  useEffect(() => {
    const started = ids.find((k) => !before.current.includes(k));
    before.current = ids;
    if (!started) return;
    h.selectAudio(started);
    const exclusive = h.local.value.exclusive || Object.keys(kinds);
    if (!exclusive.includes(started)) return;
    for (const k of ids.filter((k) => k !== started && exclusive.includes(k))) {
      if (k === "music") h.music?.command("pause");
      else if (k === "speech") s.play(false);
      else m.audio.current?.pause();
    }
  }, [ids.join(",")]);
  return null;
}
export function Playback({ music, format }) {
  const h = useCenter(),
    s = h.speech,
    m = h.forge.media;
  const [opened, show] = useState(false);
  const list = [
    music && "music",
    m.track && radioKind(m),
    s?.list.length && !h.forge.masked && "speech",
  ].filter(Boolean);
  const target = list.includes(h.audioTarget) ? h.audioTarget : list[0];
  if (!target) return null;
  const selected = h.local.value.exclusive || Object.keys(kinds);
  const menu = Object.entries(kinds);
  const choose = (k) => {
    h.selectAudio(k);
    show(false);
  };
  const label = (k) => (k === "music" ? music?.title : k === "speech" ? s.list[0]?.title : m.track?.name);
  return (
    <>
      <button
        className="statusbar-widget"
        title={kinds[target] + " · 재생 대상과 중복 방지"}
        aria-label={tr("재생 대상과 중복 방지")}
        onClick={() => show(true)}
      >
        <AudioLines size={14} />
      </button>
      {target === "speech" ? (
        <SpeechBar />
      ) : target === "music" ? (
        <>
          {format!=="icon"&&<span title={music.title}>{music.title}{format==="full"&&music.artist?" · "+music.artist:""}</span>}
          {[
            ["이전 곡", SkipBack, "previous"],
            [music.playing ? "일시정지" : "재생", music.playing ? Pause : Play, "togglePlayback"],
            ["다음 곡", SkipForward, "next"],
          ].map(([name, Icon, cmd]) => (
            <button
              key={cmd}
              className="statusbar-widget"
              aria-label={"하단바 " + name}
              onClick={() => music.command(cmd)}
            >
              <Icon size={13} />
            </button>
          ))}
        </>
      ) : (
        <>
          <button className="statusbar-widget" onClick={() => h.setPanel("자료")}>
            {m.track.name.slice(0, 14)}
          </button>
          <button
            className="statusbar-widget"
            aria-label={m.sounding ? "방송 일시정지" : "방송 재생"}
            onClick={() =>
              m.sounding ? m.audio.current?.pause() : m.audio.current?.play().catch(() => show(true))
            }
          >
            {m.sounding ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <button className="statusbar-widget" onClick={() => m.play(null)}>
            {tr("종료")}
          </button>
        </>
      )}
      {opened && (
        <Sheet title={tr("재생 대상과 중복 방지")} close={() => show(false)}>
          {music?.mountLevel && <div className="hz-volume" role="group" aria-label={tr("음악 음량")}>
            <b>{tr("음악 음량")}</b>
            <div ref={music.mountLevel}/>
          </div>}
          <div className="hz-box">
            <b>하단바에서 조작할 대상</b>
            {list.map((k) => (
              <button key={k} aria-pressed={target === k} onClick={() => choose(k)}>
                {kinds[k]} · {label(k)}
              </button>
            ))}
            <small>아래에서 선택한 소스끼리는 새로 재생하면 다른 소스를 일시정지합니다.</small>
            {menu.map(([k, name]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={selected.includes(k)}
                  onChange={(e) =>
                    h.local.change({
                      exclusive: e.target.checked ? [...selected, k] : selected.filter((v) => v !== k),
                    })
                  }
                />
                {name}
              </label>
            ))}
            {m.track && (
              <label>
                방송 음량
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={m.audio.current?.volume ?? 1}
                  onChange={(e) => {
                    if (m.audio.current) m.audio.current.volume = +e.target.value;
                  }}
                />
              </label>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}

const hz = [60, 250, 1000, 4000, 12000];
const initial = { bands: hz.map(() => 0), compress: false, level: 0 };
export function audioGraph(audio) {
  const context = new AudioContext(),
    node = context.createAnalyser();
  node.fftSize = 1024;
  const bands = hz.map((frequency, i) => {
    const filter = context.createBiquadFilter();
    filter.type = i === 0 ? "lowshelf" : i === hz.length - 1 ? "highshelf" : "peaking";
    filter.frequency.value = frequency;
    filter.Q.value = 0.9;
    return filter;
  });
  const compressor = context.createDynamicsCompressor(),
    gain = context.createGain();
  compressor.threshold.value = -20;
  compressor.knee.value = 14;
  compressor.attack.value = 0.01;
  compressor.release.value = 0.3;
  const src = context.createMediaElementSource(audio);
  let last = src;
  for (const part of [...bands, compressor, gain, node, context.destination]) {
    last.connect(part);
    last = part;
  }
  return {
    context,
    node,
    apply(v) {
      const t = context.currentTime;
      bands.forEach((b, i) => b.gain.setTargetAtTime(v.bands[i], t, 0.02));
      compressor.ratio.setTargetAtTime(v.compress ? 5 : 1, t, 0.01);
      gain.gain.setTargetAtTime(10 ** ((v.level + (v.compress ? 3 : 0)) / 20), t, 0.02);
    },
  };
}
export function Mixer({ enable, graph }) {
  const h = useCenter(),
    [opened, show] = useState(false),
    [issue, say] = useState("");
  const value = h.local.value.eq || initial;
  function apply(next) {
    graph.current?.apply(next);
    h.local.change({ eq: next });
  }
  useEffect(() => {
    if (!h.local.value.eq || !window.AudioContext) return;
    const ctx = enable();
    ctx
      ?.resume()
      .then(() => {
        if (ctx.state !== "running") say("조정실을 열어 오디오를 활성화하세요.");
      })
      .catch(() => say("조정실을 다시 열어 주세요."));
  }, []);
  return (
    <>
      <button
        className="hz-eq"
        type="button"
        aria-label={tr("오디오 조정실")}
        title={tr("오디오 조정실")}
        onClick={async () => {
          try {
            const ctx = enable();
            if (!ctx) return;
            await ctx.resume();
            show(true);
            say("");
          } catch {
            say("오디오 출력을 확인하세요.");
          }
        }}
      >
        <SlidersHorizontal size={14} />
        {issue}
      </button>
      {opened && (
        <Sheet title={tr("오디오 조정실")} close={() => show(false)}>
          <div className="hz-box">
            <small>이 기기에서 직접 재생하는 파일과 연결 음원에 적용합니다.</small>
            {hz.map((f, i) => (
              <label className="hz-line" key={i}>
                {f} Hz
                <input
                  type="range"
                  min={-12}
                  max={12}
                  value={value.bands[i]}
                  onChange={(e) =>
                    apply({ ...value, bands: value.bands.map((n, j) => (j === i ? +e.target.value : n)) })
                  }
                />
                {value.bands[i]} dB
              </label>
            ))}
            <label>
              출력 보정 · {value.level} dB
              <input
                type="range"
                min={-18}
                max={6}
                value={value.level}
                onChange={(e) => apply({ ...value, level: +e.target.value })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={value.compress}
                onChange={(e) => apply({ ...value, compress: e.target.checked })}
              />
              큰 소리 압축으로 곡 간 음량 차이 줄이기
            </label>
            <button onClick={() => apply(initial)}>평탄하게</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
