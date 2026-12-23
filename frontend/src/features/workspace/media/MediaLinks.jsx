import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { useCenter, write } from "../../dock/center/useHub";
import { localStamp, stamp } from "../../dock/panels/logic";
import { newKey } from "../../studio/core";
import { Pick } from "../../dock/panels/Shared";
import { mergeTracks } from "../../music/music";
import { useRequest } from "../../bookmarks/sites/Linked";
import { useSpaces } from "../personal/Lifestyle";
import { useDocument } from "../../dock/insights/Personal";
const mins = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
export function ArchiveClips({ records, server }) {
  const [id, pick] = useState(""),
    [term, type] = useState(""),
    [data, set] = useState(null);
  const selected = records.find((v) => v.id === id) || records[0],
    { busy, error, request } = useRequest(server),
    player = useRef();
  if (!selected) return <small>표시할 영상이 없습니다.</small>;
  return (
    <div className="fg">
      <Pick
        label="보관한 영상"
        items={records.map((v) => ({ ...v, name: (v.watched ? "시청함 · " : "") + v.title }))}
        value={selected.id}
        set={(s) => {
          pick(s);
          set(null);
        }}
      />
      <small>
        {mins(selected.position)} / {mins(selected.total)} · 자막 {selected.subtitles}{tr("개")}
      </small>
      <video
        key={selected.id}
        ref={player}
        style={{ maxWidth: "100%", maxHeight: "36vh" }}
        controls
        preload="metadata"
        onLoadedMetadata={(e) => {
          if (!selected.watched && selected.position < e.target.duration)
            e.target.currentTime = selected.position;
        }}
        src={appUrl("api/hub/desk/library/tubearchivist/" + server + "/" + selected.id)}
      />
      <input
        maxLength={150}
        placeholder="영상 안의 자막 검색"
        value={term}
        onChange={(e) => type(e.target.value)}
      />
      <button
        disabled={busy || !term.trim() || !selected.subtitles}
        onClick={async () => {
          const r = await request("captions", selected.id, term.trim());
          if (r) set({ ...r, id: selected.id });
        }}
      >
        자막 구간 찾기
      </button>
      <small role="alert">{error}</small>
      {data?.id === selected.id &&
        (data.matches.length ? (
          data.matches.map((v, i) => (
            <button
              key={i}
              onClick={() => {
                player.current.currentTime = v.at;
                player.current.play().catch(() => {});
              }}
            >
              {mins(v.at)} · {v.lang} · {v.text}
            </button>
          ))
        ) : (
          <small>일치하는 자막이 없습니다.</small>
        ))}
    </div>
  );
}
export function Albums({ records, server }) {
  const h = useCenter(),
    { busy, error, request } = useRequest(server);
  const [id, pick] = useState(""),
    [songs, set] = useState(null),
    [notice, say] = useState("");
  const v = records.find((r) => r.id === id) || records.find((r) => r.today) || records[0];
  function queue(items) {
    const list = items.map((r) => ({
      id: "koel:" + server + ":" + r.id,
      title: r.title,
      artist: r.artist,
      genre: "Koel",
    }));
    const event = new CustomEvent("dock:koel", { detail: { owner: h.owner, list }, cancelable: true });
    if (window.dispatchEvent(event)) {
      try {
        const key = "dock:music:queue:" + h.owner,
          old = JSON.parse(localStorage.getItem(key) || "[]");
        const next = mergeTracks([...old, ...list]);
        if (next.length > 200) return say("대기열 한도 200곡을 넘습니다.");
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        return say("저장 공간과 음악 대기열을 확인하세요.");
      }
    }
    say("음악 대기열에 담았습니다.");
  }
  if (!v) return <small>앨범이 없습니다.</small>;
  return (
    <div className="fg">
      <Pick
        label="최근 추가 앨범"
        items={records.map((r) => ({ ...r, name: (r.today ? "오늘 · " : "") + r.title }))}
        value={v.id}
        set={(k) => {
          pick(k);
          say("");
          set(null);
        }}
      />
      <b>
        {v.artist} · {v.year || v.date}
      </b>
      <button
        disabled={busy}
        onClick={async () => {
          const row = await request("songs", v.id);
          if (row) set({ ...row, id: v.id });
        }}
      >
        수록곡과 크레딧
      </button>
      <small role="status">{notice || error}</small>
      {songs?.id === v.id && (
        <>
          <button disabled={!songs.tracks.length} onClick={() => queue(songs.tracks)}>
            앨범을 대기열에 추가
          </button>
          {songs.tracks.map((r, i) => (
            <div className="hz-box" key={r.id}>
              <b>
                {r.track || i + 1}. {r.title}
              </b>
              <small>
                {r.artist} · {mins(r.length || 0)}
              </small>
              <button onClick={() => queue([r])}>한 곡 담기</button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
export function Cinema({ server }) {
  const { pick, rooms, room } = useSpaces(),
    [term, type] = useState(""),
    [movies, set] = useState([]),
    { busy, error, request } = useRequest(server);
  return (
    <div className="fg">
      <strong>공동 상영 일정</strong>
      {rooms.length > 0 && <Pick label="모임 공간" items={rooms} value={room?.id || ""} set={pick} />}
      {server && (
        <>
          <input
            maxLength="100"
            value={term}
            onChange={(e) => type(e.target.value)}
            placeholder="영화 제목"
          />
          <button
            disabled={busy}
            onClick={async () => {
              const data = await request("screen", "", term);
              if (data) set(data.movies);
            }}
          >
            Jellyfin 영화 찾기
          </button>
          <small>{error}</small>
        </>
      )}
      {room ? (
        <Poll key={room.id} room={room} movies={movies} />
      ) : (
        <small>공유 공간을 먼저 등록하세요.</small>
      )}
    </div>
  );
}
function Poll({ room, movies }) {
  const h = useCenter(),
    qc = useQueryClient(),
    [msg, say] = useState(""),
    [time, set] = useState(""),
    [busy, lock] = useState(false);
  const path = "life/screening/" + room.id,
    queryKey = ["screen-poll", h.owner, room.id];
  const q = useQuery({ queryKey, queryFn: () => api("hub/" + path), refetchOnWindowFocus: false });
  const data = q.data;
  async function send(p) {
    lock(true);
    say("");
    try {
      qc.setQueryData(queryKey, await write(path, { ...p, revision: data.revision }, "PUT"));
      say("모임에 저장했습니다.");
    } catch (e) {
      say(e.message);
      q.refetch();
    } finally {
      lock(false);
    }
  }
  if (!data) return <small>{q.error?.message || "모임을 불러오는 중…"}</small>;
  return (
    <div className="fg">
      {movies.length > 0 && room.role !== "view" && (
        <>
          <label>
            상영 가능 시각
            <DateField
              type="datetime-local"
              min={localStamp()}
              value={time}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <small>제목과 시간만 공유합니다. 새 후보를 추가하면 기존 응답을 초기화합니다.</small>
          {movies.map((r, i) => (
            <div key={i} className="hz-box">
              <b>
                {r.title} · {r.year}
              </b>
              <small>{r.watched == null ? "시청 여부 미확인" : r.watched ? "이미 시청함" : "미시청"}</small>
              <button
                disabled={busy || !(Date.parse(time) > Date.now())}
                onClick={async () => {
                  if (!data.replies || await askUser("기존 응답을 초기화하고 후보를 추가할까요?"))
                    send({ title: r.title, minutes: r.minutes || 120, times: [Date.parse(time) / 1000] });
                }}
              >
                상영 후보로 공유
              </button>
            </div>
          ))}
        </>
      )}
      <small role="status">{msg}</small>
      <button onClick={() => q.refetch()}>{tr("투표 새로고침")}</button>
      {data.movies.length > 0 && <Ballot key={data.revision} data={data} send={send} busy={busy} />}
    </div>
  );
}
function Ballot({ data, send, busy }) {
  const [seen, mark] = useState(data.mine.seen || []),
    [vote, pick] = useState(data.mine.vote || ""),
    [times, set] = useState(data.mine.times || []),
    calendar = useDocument("calendar");
  const toggle = (list, v) => (list.includes(v) ? list.filter((k) => k !== v) : [...list, v]);
  const eligible = data.movies.filter((r) => !r.seen && r.votes);
  const top = eligible.filter((r) => r.votes === eligible[0]?.votes);
  return (
    <div className="fg">
      <b>
        응답 {data.replies}/{data.members}{tr("명")}
      </b>
      <small>소유자와 편집자가 모두 응답하면 공통 시간과 모두 미시청인 최다 득표작이 열립니다.</small>
      {data.movies.map((v) => (
        <div key={v.id} className="hz-box">
          <b>
            {v.title} · {v.votes}표 · {v.seen}명 시청
          </b>
          {data.role !== "view" && (
            <div className="hz-line">
              <label>
                <input
                  type="checkbox"
                  checked={seen.includes(v.id)}
                  onChange={() => {
                    mark(toggle(seen, v.id));
                    if (v.id === vote) pick("");
                  }}
                />
                이미 봤어요
              </label>
              <label>
                <input
                  type="radio"
                  disabled={seen.includes(v.id)}
                  checked={vote === v.id}
                  onChange={() => pick(v.id)}
                />
                한 표
              </label>
            </div>
          )}
        </div>
      ))}
      {data.role !== "view" && (
        <>
          {data.times.map((t) => (
            <label key={t}>
              <input type="checkbox" checked={times.includes(t)} onChange={() => set(toggle(times, t))} />
              {stamp(t)} 참석 가능
            </label>
          ))}
          <button disabled={busy} onClick={() => send({ times, vote: vote || null, seen })}>
            시청 여부와 시간·투표 저장
          </button>
        </>
      )}
      {data.replies === data.members && (!top.length || !data.common.length) && (
        <small>공통 시간 또는 모두 미시청인 득표작이 없습니다.</small>
      )}
      {data.common.flatMap((t) =>
        top.map((v) => {
          const [day, time] = localStamp(t * 1000).split("T"),
            title = "공동 상영 · " + v.title;
          return (
            <button
              key={v.id + t}
              disabled={
                calendar.busy ||
                calendar.rows.some((r) => r.title === title && r.time === time && r.day === day)
              }
              onClick={() =>
                calendar.save(
                  [
                    ...calendar.rows,
                    {
                      id: newKey(),
                      title,
                      day,
                      time,
                      minutes: v.minutes,
                      repeat: "한 번",
                      place: "Jellyfin",
                    },
                  ],
                  "내 캘린더에 등록했습니다.",
                )
              }
            >
              {v.title} · {stamp(t)} 내 캘린더에 추가
            </button>
          );
        }),
      )}
      <small role="status">{calendar.message}</small>
      {data.role === "owner" && (
        <button
          disabled={busy}
          onClick={async () => await askUser("후보와 응답을 삭제할까요?") && send({ reset: true })}
        >
          모임 초기화
        </button>
      )}
    </div>
  );
}
