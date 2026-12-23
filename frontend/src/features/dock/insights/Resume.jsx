import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import {useFade} from "../../music/audio/media"
import {Annotations,ClipShelf} from "../../workspace/media/Clips"
import { useState,useRef } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter, write } from "../center/useHub";
import { useGo } from "../center/Bridge";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { Pick } from "../panels/Shared";
import { mark, useMediaEvents, usePositions } from "../../music/audio/listening";
import { useDocument } from "./Personal";

const kinds = { video: "영상", audio: "음악", book: "전자책", youtube: "YouTube", podcast: "팟캐스트" };
const duration = (n) => Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
const progress = (v) =>
  v.kind === "book"
    ? v.position + " / " + v.length + "장"
    : duration(v.position) + (v.length ? " / " + duration(v.length) : "");
function ResumeSettings({ kind, items, refresh }) {
  const h = useCenter();
  const stopped = h.plus.prefs.paused_media || [];
  const days = h.plus.prefs.retention?.media;
  const records = items.filter((v) => !kind || v.kind === kind);
  const target = kind ? kinds[kind] : "전체";
  return (
    <details>
      <summary>이어보기 기록 관리 · {stopped.length ? "중지 " + stopped.length + "종" : "기록 중"}</summary>
      <div className="dk-body">
        <small>
          체크한 종류의 재생 위치를 모든 기기에서 저장합니다. 해제해도 이미 저장한 위치는 유지됩니다.
        </small>
        <div className="or-pair">
          {Object.entries(kinds).map(([key, name]) => (
            <label key={key} className="checkbox-label">
              <input
                type="checkbox"
                aria-label={name + " 위치 저장"}
                checked={!stopped.includes(key)}
                onChange={(e) =>
                  h.plus.save({
                    paused_media: e.target.checked ? stopped.filter((k) => k !== key) : [...stopped, key],
                  })
                }
              />
              {name}
            </label>
          ))}
        </div>
        <small>
          독의 이어보기 목록에 적용됩니다. YouTube는 재생 동기화도 켜야 합니다. 음악 앱의 기기 전송, 추천
          기록, 도서 앱의 진도와 Jellyfin 서버 기록은 별도입니다.
        </small>
        <div className="dk-row">
          <button onClick={() => h.forge.setJump({ panel: "자료", section: "개인 기록 보관 정책" })}>
            보관 기간 · {days > 0 ? days + "일" : "최근 100건"}
          </button>
          <button
            disabled={!records.length}
            onClick={async () => {
              if (
                await askUser(
                  target +
                    " 이어보기 기록 " +
                    records.length +
                    "건을 삭제할까요? 삭제한 위치는 복구할 수 없습니다.",
                )
              ) {
                h.perform(async () => {
                  await api("hub/orbit/continue" + (kind ? "?kind=" + encodeURIComponent(kind) : ""), {
                    method: "DELETE",
                  });
                  await refresh();
                }, "선택한 이어보기 기록을 삭제했습니다.");
              }
            }}
          >
            {target} {tr("기록")} {records.length}건 삭제
          </button>
        </div>
      </div>
    </details>
  );
}
function Watch({ item, close }) {
  const player=useRef(null)
  const center = useCenter();
  const events = useMediaEvents(
    item,
    !center.plus.ready || center.plus.prefs.paused_media?.includes(item.kind),
  );
  const [error, warn] = useState(false);
  return (
    <div className="dk-body">
      <b>{item.title}</b>
      <video ref={player}
        controls
        autoPlay
        playsInline
        style={{ width: "100%", maxHeight: "47vh", borderRadius: 12 }}
        src={appUrl("api/hub/desk/video/" + item.id.split(":").slice(1).join("/"))}
        {...events}
        onError={() => warn(true)}
      />
      {error && (
        <small role="alert">
          직접 재생할 수 없습니다. 서버 권한과 브라우저가 지원하는 영상 형식을 확인하세요.
        </small>
      )}
      <Annotations key={item.id} item={item} player={player}/>
      <button onClick={close}>영상 닫기</button>
    </div>
  );
}
export function Radio({ track }) {
  const h = useCenter(),
    recent = usePositions(h, !!track.podcast);
  const item = track.podcast
    ? {
        id: track.url,
        title: track.name,
        position: track.position || recent.data?.find((v) => v.id === track.url)?.position,
        kind: "podcast",
      }
    : null;
  const events = useMediaEvents(item, !h.plus.ready || h.plus.prefs.paused_media?.includes("podcast"));
  const player=h.forge.media.audio
  useFade(h.desk.sleep,player)
  if (item && recent.isPending) return <small>위치 확인 중</small>;
  return (
    <audio
      style={{ height: 29, width: 175 }}
      ref={player}
      aria-label="라디오 재생"
      src={track.url}
      autoPlay
      hidden
      {...events}
      onPlay={()=>h.forge.media.sound(true)}
      onPause={e=>{h.forge.media.sound(false);events.onPause(e)}}
      onEnded={()=>{h.forge.media.sound(false);events.onEnded()}}
      onError={()=>h.forge.media.sound(false)}
    />
  );
}
export function Notifications({ station }) {
  const h = useCenter(),
    q = useQuery({ queryKey: ["podcast-notice", h.owner], queryFn: () => api("hub/orbit/podcasts") });
  const enabled = q.data?.includes(station.url);
  return (
    <button
      disabled={!q.data}
      aria-pressed={!!enabled}
      title="서버가 매시간 공개 RSS를 확인합니다"
      onClick={() =>
        h.perform(
          async () => {
            await write("orbit/podcasts", { url: station.url, enabled: !enabled });
            await q.refetch();
          },
          enabled ? "새 에피소드 알림을 껐습니다." : "매시간 새 에피소드를 확인합니다.",
        )
      }
    >
      {enabled ? "새 회차 알림 끄기" : "새 회차 알림"}
    </button>
  );
}
export function ResumeTile() {
  const h = useCenter(),
    q = usePositions(h);
  return (
    <>
      <strong>이어서 보기</strong>
      {q.data?.length ? (
        q.data.slice(0, 3).map((v) => (
          <small key={v.id}>
            {v.title} · {progress(v)}
          </small>
        ))
      ) : (
        <small>최근 재생 기록이 없습니다.</small>
      )}
    </>
  );
}
export function Resume() {
  const h = useCenter(),
    nav = useNavigate(),
    cache = useQueryClient(),
    q = usePositions(h),
    go = useGo(),
    books = useDocument("library");
  const servers = h.services.filter((s) => s.provider === "jellyfin");
  const [id, select] = useState(""),
    [search, term] = useState(""),
    [list, show] = useState([]),
    [video, watch] = useState(null),
    [kind, choose] = useState(""),
    [error, warn] = useState("");
  const server = id || servers[0]?.id;
  if (h.forge.masked) return <small>미디어 기록 가림</small>;
  const saved = q.data || [];
  const reading = books.rows
    .filter((b) => b.page > 0 && b.page < b.total)
    .map((b) => ({ ...b, kind: "book", position: b.page, length: b.total, app: "library" }));
  const rows = [...saved, ...reading].filter((v) => !kind || v.kind === kind);
  async function play(v) {
    if (v.app) return go(v);
    if (v.kind === "video") {
      watch(v);
      return;
    }
    if (v.kind === "podcast") {
      h.forge.media.play({ name: v.title, url: v.id, podcast: true, position: v.position });
      h.setPanel("");
      return;
    }
    if (v.kind === "book") {
      h.desk.setBook(v);
      h.forge.setJump({ panel: "자료", section: "파일 · 사진 앨범 · 전자책 · OCR" });
      return;
    }
    h.desk.setCue({
      action: "cue",
      track: { id: v.id, title: v.title, artist: kinds[v.kind] },
      offset: v.position,
      received: Date.now(),
    });
    h.setPanel("");
    nav("?app=music");
  }
  async function refresh() {
    try {
      warn("");
      show(await write("desk/video/" + server, { query: search.trim() }));
    } catch (e) {
      warn(e.message);
    }
  }
  function render(v) {
    return (
      <div key={v.kind + "-" + v.id} className="or-item">
        <button onClick={() => play(v)}>
          {kinds[v.kind]} · {v.title} ↗
        </button>
        <div className="dk-row">
          <small>{progress(v)}</small>
          {v.length > 0 && <progress aria-label={v.title + " 진행률"} value={v.position} max={v.length} />}
          {saved.includes(v) && (
            <button
              onClick={() =>
                h.perform(async () => {
                  await mark(v, 0, 0, true);
                  await q.refetch();
                }, "목록에서 지웠습니다.")
              }
            >
              {tr("기록 삭제")}
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="dk-body">
      {video && (
        <Watch
          key={video.id}
          item={video}
          close={() => {
            watch(null);
            cache.invalidateQueries({ queryKey: ["playback", h.owner] });
          }}
        />
      )}
      <Pick
        label="미디어 종류"
        items={Object.entries(kinds).map(([id, name]) => ({ id, name }))}
        value={kind}
        set={choose}
        empty="전체"
      />
      <small>
        독에서 보던 영상과 음악, 팟캐스트, 독서 기록을 표시합니다. 기기 파일은 원본이 저장된 브라우저에서 열어
        주세요.
      </small>
      <ClipShelf/>
      <ResumeSettings kind={kind} items={saved} refresh={q.refetch} />
      {rows.length ? rows.map(render) : <small>이어서 볼 기록이 없습니다.</small>}
      {servers.length > 0 && (
        <>
          <Pick
            label="Jellyfin 영상"
            value={server}
            set={(v) => {
              select(v);
              show([]);
            }}
            items={servers}
          />
          <div className="dk-row">
            <input
              value={search}
              maxLength={100}
              placeholder="제목 검색 또는 비워서 서버 기록 조회"
              onChange={(e) => term(e.target.value)}
            />
            <button onClick={refresh}>{search ? "영상 검색" : "Jellyfin 이어보기"}</button>
          </div>
          {error && <small role="alert">{error}</small>}
          {list.map((v) =>
            render({ ...v, position: saved.find((p) => p.id === v.id)?.position || v.position }),
          )}
        </>
      )}
    </div>
  );
}
