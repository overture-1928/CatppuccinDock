import {ask as askUser, inform} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { Pick } from "../../dock/panels/Shared";
import {fairQueue} from "../../workspace/media/playlist"
import { tracks, videoId, validId } from "../music";

export function Jam({ catalog = tracks, start, close }) {
  const h = useCenter(),
    [fair,balance]=useState(false),
    [key, pick] = useState(""),
    [title, name] = useState(""),
    [member, invite] = useState(""),
    [song, set] = useState(""),
    [link, type] = useState(""),
    [caption, describe] = useState(""),
    [error, warn] = useState(""),
    [busy, lock] = useState(false);
  const rooms = useQuery({
    queryKey: ["pulse-rooms", h.owner],
    queryFn: () => api("hub/rooms"),
    refetchInterval: 30000,
  });
  const room = rooms.data?.find((r) => r.key === key) || rooms.data?.[0],
    path = room && "pulse/queue/" + room.owner + "/" + room.key;
  const q = useQuery({
    queryKey: ["jam", h.owner, path],
    queryFn: () => api("hub/" + path),
    enabled: !!room,
    refetchInterval: 10000,
    retry: false,
  });
  const choices = catalog
    .filter((v) => validId(v.id))
    .map((t) => ({ ...t, name: t.title + " · " + t.artist }));
  const id = videoId(link) || (validId(link) ? link : ""),
    selected = link
      ? id && caption.trim()
        ? { id, title: caption.trim(), artist: "" }
        : null
      : choices.find((v) => v.id === song);
  const rows = q.error ? [] : q.data || [];
  const list=fair?fairQueue(rows):rows
  async function save(fn) {
    if (busy) return;
    warn("");
    lock(true);
    try {
      await fn();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  const act = (action, id, song) =>
    save(async () => {
      await write(path, { action, id, song });
      await q.refetch();
      if (song) {
        set("");
        type("");
        describe("");
      }
    });
  async function play() {
    const songs = list.map((r) => ({ ...r.track, genre: "공동 목록" }));
    if (!await askUser("현재 재생 대기열을 투표 순서로 교체할까요?")) return;
    if (start) {
      start(songs[0], songs);
      close();
    } else {
      h.desk.setCue({ action: "jam", list: songs, received: Date.now() });
      h.setPanel("");
      h.openTool("music");
    }
  }
  return (
    <>
      <small>공유 공간별 YouTube 목록입니다. 편집자는 곡을 추가하거나 한 표씩 투표할 수 있습니다.</small>
      <details open={rooms.data?.length === 0}>
        <summary>새 공유 공간 만들기</summary>
        <div className="pu-card">
          <input placeholder={tr("목록 이름")} value={title} onChange={(e) => name(e.target.value)} />
          <input placeholder="초대할 사용자 이름" value={member} onChange={(e) => invite(e.target.value)} />
          <button
            disabled={!title.trim() || !member.trim() || busy}
            onClick={() =>
              save(async () => {
                const row = await write("rooms", {
                  title: title.trim(),
                  members: { [member.trim()]: "edit" },
                });
                await rooms.refetch();
                pick(row.key);
                name("");
                invite("");
              })
            }
          >
            공동 목록 만들기
          </button>
        </div>
      </details>
      {room && (
        <>
          <Pick
            label="공유 공간"
            value={room.key}
            items={rooms.data.map((r) => ({ id: r.key, name: r.title }))}
            set={pick}
          />
          {room.role !== "view" && (
            <>
              <Pick
                label="보관함에서 고르기"
                items={choices}
                value={song}
                set={(v) => {
                  set(v);
                  type("");
                }}
                empty="곡 선택"
              />
              <input
                placeholder="또는 YouTube 링크"
                value={link}
                onChange={(e) => type(e.target.value.trim())}
              />
              {link && (
                <input
                  placeholder={tr("제목")}
                  maxLength={240}
                  value={caption}
                  onChange={(e) => describe(e.target.value)}
                />
              )}
              <button
                disabled={busy || !selected}
                onClick={() =>
                  act("add", undefined, {
                    id: selected.id,
                    title: selected.title,
                    artist: selected.artist || "",
                  })
                }
              >
                공동 목록에 추가
              </button>
            </>
          )}
          <label><input type="checkbox" checked={fair} onChange={e=>balance(e.target.checked)}/>신청자 교대 · 앞서 선정된 곡당 2점 감점, 동점은 접수순</label>
          <div className="pu-row">
            <button disabled={!list.length} onClick={play}>
              {fair?"교대 순으로 재생":"투표 순으로 재생"} · {list.length}{tr("곡")}
            </button>
            <button onClick={() => q.refetch()}>{tr("새로고침")}</button>
          </div>
          {list.map(({ track: t, votes, mine, author,why,requester }) => (
            <div key={t.id} className="pu-row">
              <span>
                {t.title}
                <small>{t.artist}</small>{why&&<small>신청자 {requester} · {why}</small>}
              </span>
              <button
                aria-pressed={mine}
                disabled={busy || room.role === "view"}
                onClick={() => act(mine ? "unvote" : "vote", t.id)}
              >
                {votes}표 · {mine ? "취소" : "추천"}
              </button>
              {(room.role === "owner" || (author && room.role === "edit")) && (
                <button disabled={busy} onClick={() => act("remove", t.id)}>
                  {tr("삭제")}
                </button>
              )}
            </div>
          ))}
        </>
      )}
      <small role="status">{error || q.error?.message || rooms.error?.message}</small>
    </>
  );
}
const duration = (n) =>
  Math.floor(n / 3600) + "시간 " + Math.floor((n % 3600) / 60) + "분 " + (n % 60) + "초";
export function Plays() {
  const h = useCenter(),
    d = h.desk,
    [month, select] = useState(""),
    [artists, group] = useState(true);
  const q = useQuery({
    queryKey: ["pulse-listens", h.owner],
    queryFn: () => api("hub/pulse/listens"),
    refetchInterval: 30000,
  });
  const months = Object.keys(q.data || {})
      .sort()
      .reverse(),
    data = q.data?.[month || months[0]],
    rows = new Map();
  for (const v of data?.songs || []) {
    const name = artists ? v.artist || "아티스트 미상" : v.title + " · " + v.artist,
      old = rows.get(name) || { plays: 0, seconds: 0 };
    rows.set(name, { plays: old.plays + v.plays, seconds: old.seconds + v.seconds });
  }
  return (
    <>
      <label>
        <input
          type="checkbox"
          checked={!!d.prefs.utility.listen}
          disabled={d.saving}
          onChange={(e) => d.configure({ listen: e.target.checked })}
        />
        청취 통계 기록
      </label>
      <small>
        재생 중에만 약 30초마다 집계합니다. 일시 정지한 미디어 기록은 제외됩니다. 최대 12개월, 월별 상위
        500곡을 보관합니다.
      </small>
      {q.error && <small>{q.error.message}</small>}
      {data ? (
        <>
          <Pick
            label="집계 월"
            items={months.map((id) => ({ id, name: id }))}
            value={month || months[0]}
            set={select}
          />
          <strong>{duration(data.hours.reduce((s, n) => s + n, 0))}</strong>
          <div className="pu-bars">
            {data.hours.map((n, i) => (
              <i
                title={i + "시 · " + duration(n)}
                key={i}
                style={{ height: Math.max(3, (n * 100) / Math.max(...data.hours, 1)) + "%" }}
              />
            ))}
          </div>
          <small>0시부터 23시 · 가장 많이 들은 시간 {data.hours.indexOf(Math.max(...data.hours))}시</small>
          <div className="dk-row">
            <button aria-pressed={artists} onClick={() => group(true)}>
              아티스트
            </button>
            <button aria-pressed={!artists} onClick={() => group(false)}>
              {tr("곡")}
            </button>
          </div>
          {Array.from(rows)
            .sort((a, b) => b[1].seconds - a[1].seconds)
            .slice(0, 15)
            .map(([name, v]) => (
              <div key={name} className="pu-row">
                <span>{name}</span>
                <small>
                  {v.plays}회 · {duration(v.seconds)}
                </small>
              </div>
            ))}
          <button
            onClick={async () => {
              if (await askUser("모든 월별 통계를 지울까요?"))
                try {
                  await write("pulse/listens", undefined, "DELETE");
                  select("");
                  await q.refetch();
                } catch (e) {
                  await inform(e.message);
                }
            }}
          >
            통계 지우기
          </button>
        </>
      ) : (
        <small>아직 집계된 곡이 없습니다.</small>
      )}
    </>
  );
}
export function Sleep() {
  const { desk: d } = useCenter(),
    [min, set] = useState(30),
    [fade, pick] = useState(60),
    [now, tick] = useState(Date.now());
  useEffect(() => {
    if (!d.sleep) return;
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [d.sleep]);
  return (
    <>
      <small>이 창의 음악, 라디오, 팟캐스트에 적용됩니다. 새로고침하면 해제됩니다.</small>
      <div className="or-pair">
        <label>
          재생 시간 (분)
          <input type="number" min={1} max={720} value={min} onChange={(e) => set(+e.target.value)} />
        </label>
        <Pick
          label="서서히 줄이기"
          items={[0, 15, 30, 60, 180].map((id) => ({ id, name: id ? id + "초" : "즉시 정지" }))}
          value={fade}
          set={(v) => pick(+v)}
        />
      </div>
      <button
        disabled={min < 1 || min > 720}
        onClick={() => {
          tick(Date.now());
          d.setSleep({ until: Date.now() + min * 60000, fade: Math.min(min * 60, fade) * 1000 });
        }}
      >
        {d.sleep ? "타이머 다시 설정" : "수면 타이머 시작"}
      </button>
      {d.sleep && (
        <div className="pu-row">
          <strong>{duration(Math.max(0, Math.ceil((d.sleep.until - now) / 1000)))} 후 정지</strong>
          <button onClick={() => d.setSleep(null)}>타이머 취소</button>
        </div>
      )}
    </>
  );
}
