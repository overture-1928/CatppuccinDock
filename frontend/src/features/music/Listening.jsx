import {DateField} from "../../shared/ui/DateField";
import {tr} from "../../shared/lib/locale.js";
import {Annotations} from "../workspace/media/Clips"
import {Lists,Failures,Sources} from "../workspace/media/Mix"
import {WatchRoom} from "../workspace/teams/Rooms"
import {Smart,Rooms} from "./audio/Sound"
import { useState, useEffect, useMemo, useRef } from "react";
import { ListMusic } from "lucide-react";
import { useCenter } from "../dock/center/useHub";
import { api } from "../../shared/lib/api";
import { newKey } from "../studio/core";
import { mergeTracks, validId } from "./music";
import { Sheet, Pick } from "../dock/panels/Shared";
import { lyrics, suitable, jelly, localStamp } from "../dock/panels/logic";
const clock = (t) => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
function Karaoke({ track, controls, zone, setZone }) {
  const h = useCenter(),
    key = "dock:lrc:" + h.owner + ":" + track.id;
  const [raw, edit] = useState(() => {
      try {
        return localStorage.getItem(key) || "";
      } catch {
        return "";
      }
    }),
    [message, say] = useState(""),
    [now, tick] = useState(() => controls.current?.position() || 0);
  const lines = useMemo(() => lyrics(raw), [raw]),
    current = lines.findLastIndex((line) => line.time <= now),
    list = useRef();
  useEffect(() => {
    const t = setInterval(() => tick(controls.current?.position() || 0), 250);
    return () => clearInterval(t);
  }, [controls]);
  useEffect(() => {
    const line = list.current?.children[current];
    if (line) list.current.scrollTop = line.offsetTop - list.current.clientHeight / 2 + line.clientHeight / 2;
  }, [current]);
  return (
    <>
      <strong>
        {track.title} · {clock(now)}
      </strong>
      <div className="dk-row">
        <button onClick={() => setZone({ id: track.id, a: controls.current?.position() ?? now })}>
          A 시작 {zone ? clock(zone.a) : ""}
        </button>
        <button
          disabled={!zone || now <= zone.a + 0.5}
          onClick={() => {
            setZone({ ...zone, b: now });
            controls.current?.seek(zone.a);
          }}
        >
          B 반복 {zone?.b ? clock(zone.b) : ""}
        </button>
        {zone && <button onClick={() => setZone(null)}>구간 해제</button>}
      </div>
      {lines.length > 0 && (
        <div className="dk-list dk-lyrics" ref={list}>
          {lines.map((line, i) => (
            <button key={i} aria-pressed={current === i} onClick={() => controls.current?.seek(line.time)}>
              {line.text}
            </button>
          ))}
        </div>
      )}
      <details open={!lines.length}>
        <summary>동기화 가사 · LRC</summary>
        <input
          aria-label="LRC 파일"
          type="file"
          accept=".lrc,.txt"
          onChange={async (e) => {
            const file = e.target.files[0];
            if (file && file.size <= 150000) edit(await file.text());
            else say("150 KB 이하 파일을 선택하세요.");
          }}
        />
        <textarea
          aria-label="시간 태그가 있는 가사"
          placeholder="[00:03.50] 첫 줄"
          maxLength={150000}
          rows={4}
          value={raw}
          onChange={(e) => edit(e.target.value)}
        />
        <button
          disabled={!!raw && !lines.length}
          onClick={() => {
            try {
              if (raw) localStorage.setItem(key, raw);
              else localStorage.removeItem(key);
              say(raw ? "이 기기에 저장했습니다." : "가사를 삭제했습니다.");
            } catch {
              say("기기 저장 공간을 확인하세요.");
            }
          }}
        >
          가사 {raw ? "저장" : "삭제"}
        </button>
      </details>
      <small>{message}</small>
    </>
  );
}
function Jellyfin(props) {
  const { services } = useCenter();
  const servers = services.filter((s) => s.provider === "jellyfin");
  const [selected, pick] = useState("");
  // The service feed can arrive after the panel mounts or lose the selected server.
  const id = servers.find((s) => s.id === selected)?.id ?? servers[0]?.id;
  if (!id)
    return <small>설정의 서비스 연동에서 Jellyfin을 연결하면 음악을 검색할 수 있습니다.</small>;
  return <JellyfinSearch key={id} {...props} id={id} servers={servers} pick={pick} />;
}
function JellyfinSearch({ queue, start, enque, close, id, servers, pick }) {
  const [rows, set] = useState([]),
    [message, say] = useState(""),
    [busy, wait] = useState(false);
  async function search(e) {
    e.preventDefault();
    wait(true);
    say("");
    set([]);
    try {
      const hits = await api("hub/desk/audio/" + id, {
        method: "POST",
        body: JSON.stringify({ query: e.currentTarget.elements.term.value }),
      });
      set(hits);
      if (!hits.length) say("검색 결과가 없습니다.");
    } catch (err) {
      say(err.message);
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset className="dk-body" disabled={busy}>
      <Pick
        label="Jellyfin 보관함"
        value={id}
        set={pick}
        items={servers}
      />
      <form onSubmit={search} className="dk-row">
        <input required maxLength={100} name="term" placeholder="곡이나 가수 검색" />
        <button>음악 검색</button>
      </form>
      {rows.map((row) => (
        <div className="dk-row" key={row.id}>
          <span>
            {row.title} · {row.artist}
          </span>
          <button
            onClick={() => {
              start(row, mergeTracks([...queue, row]));
              close();
            }}
          >
            {tr("재생")}
          </button>
          <button disabled={queue.some((t) => t.id === row.id)} onClick={() => enque([...queue, row])}>
            목록 추가
          </button>
        </div>
      ))}
      <small role="status">{busy ? "검색 중…" : message}</small>
    </fieldset>
  );
}
function Mixes({ queue, start, close }) {
  const h = useCenter(),
    d = h.desk,
    [tab, pick] = useState("");
  const tracks = queue
    .filter((t) => !t.file && (validId(t.id) || jelly(t.id)))
    .map((t) => ({ id: t.id, title: t.title.slice(0, 240), artist: (t.artist || "").slice(0, 160) }));
  const list = Object.entries(d.prefs.mixes)
    .map(([id, m]) => ({ id, ...m, match: suitable(m, h.activeTab, h.clockTime || localStamp().slice(-5)) }))
    .sort((a, b) => Number(b.match) - Number(a.match));
  async function store(e) {
    e.preventDefault();
    const form = e.currentTarget,
      values = Object.fromEntries(new FormData(form));
    if (await d.put("mixes", newKey(), { ...values, tracks, tab })) form.reset();
  }
  return (
    <>
      <small>시간대와 현재 탭에 맞는 목록부터 표시합니다. 재생하면 현재 대기열이 바뀝니다.</small>
      {list.map((m) => (
        <div key={m.id} className="dk-row">
          <button
            aria-pressed={m.match}
            onClick={() => {
              start(m.tracks[0], m.tracks);
              close();
            }}
          >
            {m.match ? "추천 · " : ""}
            {m.name} {tr("재생")}
          </button>
          <small>
            {m.start}~{m.end} · {m.tracks.length}{tr("곡")} {h.page.tabs.find((t) => t.id === m.tab)?.name}
          </small>
          <button onClick={() => d.put("mixes", m.id, null)}>{tr("삭제")}</button>
        </div>
      ))}
      <form className="dk-body" onSubmit={store}>
        <label>
          재생목록 이름
          <input required name="name" maxLength={80} placeholder="작업 또는 휴식" />
        </label>
        <Pick label="탭 조건" empty="모든 탭" value={tab} set={pick} items={h.page.tabs} />
        <div className="dk-row">
          <label>
            {tr("시작")}
            <DateField type="time" name="start" defaultValue="09:00" required />
          </label>
          <label>
            {tr("종료")}
            <DateField name="end" type="time" defaultValue="18:00" required />
          </label>
        </div>
        <small>현재 재생목록에서 YouTube와 Jellyfin을 최대 100곡까지 저장합니다.</small>
        <button disabled={!tracks.length || tracks.length > 100 || d.saving}>
          현재 목록 저장 · {tracks.length}{tr("곡")}
        </button>
      </form>
    </>
  );
}
import {Jam,Sleep,Plays} from "./audio/Music"
export function Listening({ track, controls, compact, ...props }) {
  const h = useCenter(),
    [open, show] = useState(""),
    [zone, setZone] = useState(null);
  const close = () => show("");
  useEffect(() => {
    if (zone?.id !== track?.id) {
      setZone(null);
      return;
    }
    if (!zone?.b) return;
    const timer = setInterval(() => {
      const c = controls.current;
      if (c && c.position() >= zone.b - 0.12) c.seek(zone.a);
    }, 80);
    return () => clearInterval(timer);
  }, [zone, track?.id, controls]);
  if (!h?.desk?.prefs || compact) return null;
  return (
    <>
      <button
        type="button"
        title="가사 · 구간 반복 · Jellyfin · 상황별 목록"
        aria-label="음악 보관함과 가사"
        onClick={() => show(track ? "가사와 구간" : "Jellyfin")}
      >
        <ListMusic size={16} />
      </button>
      {open && (
        <Sheet title="음악 보관함" close={close}>
          <div className="dk-row">
            {["가사와 구간", "Jellyfin", "상황별 목록","스마트 목록","멀티룸","공동 재생목록","시간 맞춤","재생 오류","같은 곡","함께 보기","월별 청취 통계","수면 타이머"].map((k) => (
              <button key={k} aria-pressed={k === open} onClick={() => show(k)}>
                {k}
              </button>
            ))}
          </div>
          {open==="시간 맞춤"?<Lists track={track} {...props} close={close}/>:open==="재생 오류"?<Failures {...props}/>:open==="같은 곡"?<Sources {...props} track={track} close={close}/>:open==="함께 보기"?<WatchRoom track={track} watch={props.watch}/>:open==="공동 재생목록"?<Jam {...props} close={close}/>:open==="월별 청취 통계"?<Plays/>:open==="수면 타이머"?<Sleep/>:open==="스마트 목록"?<Smart {...props} close={close}/>:open==="멀티룸"?<Rooms track={track} controls={controls} handoff={props.handoff}/>:open === "가사와 구간" ? (
            track ? (
              <>
              {!track.file&&<Annotations key={"notes-"+track.id} item={{...track,kind:jelly(track.id)?"audio":"youtube"}} player={controls}/>}
              <Karaoke key={"karaoke-"+track.id} track={track} controls={controls} zone={zone} setZone={setZone} /></>
            ) : (
              <small>곡을 재생한 뒤 가사와 구간을 설정하세요.</small>
            )
          ) : open === "Jellyfin" ? (
            <Jellyfin {...props} close={close} />
          ) : (
            <Mixes {...props} close={close} />
          )}
        </Sheet>
      )}
    </>
  );
}
