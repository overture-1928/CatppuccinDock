import {stored,remember} from "../../shared/core/storage";
import {EditList} from "./library/TrackEditor";
import {ask} from "../../shared/core/confirm";
import {FolderTools,Artwork} from "./library/Listening";
import { applyDelta, playlistDelta } from "./library/playback";
import { TrackMenu } from "./MusicLibrary";
import { api } from "../../shared/lib/api";
import { useState, useEffect, useRef } from "react";
import { ListMusic, Pin, Trash2, Plus, ChevronDown, ChevronUp, Shuffle, Play, Check } from "lucide-react";
import { uid } from "../apps/kit";
import { validId, videoId, mergeTracks } from "./music";
import { jelly } from "../dock/panels/logic";
import { Dialog } from "../../shared/core/forms";
import { download } from "../apps/collections/Records";

const clean = (rows) =>
  mergeTracks(
    rows
      .filter((t) => !t.file && (validId(t.id) || jelly(t.id)))
      .map((t) => ({ id: t.id, title: t.title.slice(0, 240), artist: (t.artist || "").slice(0, 160) })),
  );
export function AddSong({ shelf, song, close }) {
  const ref = useRef(null);
  const [name, type] = useState("");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <Dialog
      ref={ref}
      className="editor-dialog music-save-list"
      onCancel={close}
      blocked={false}
      aria-label="목록에 곡 저장"
    >
      <header className="card-heading">
        <ListMusic size={18} />
        <strong>{song.title}</strong>
        <button type="button" onClick={close}>
          닫기
        </button>
      </header>
      <div className="playlist-stack">
        {shelf.data?.lists.map((v) => {
          const has = v.tracks.some((t) => t.id === song.id);
          return (
            <button
              key={v.id}
              disabled={has || v.tracks.length >= 200}
              onClick={async () => {
                if (
                  await shelf.save(
                    {
                      lists: shelf.data.lists.map((p) =>
                        p === v ? { ...p, tracks: clean([...p.tracks, song]) } : p,
                      ),
                    },
                    "목록에 추가했습니다.",
                  )
                )
                  close();
              }}
            >
              {has ? <Check size={15} /> : <Plus size={15} />}
              {v.name} · {v.tracks.length}곡
            </button>
          );
        })}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              name.trim() &&
              (await shelf.save(
                { lists: [...shelf.data.lists, { id: uid(), name: name.trim(), tracks: clean([song]) }] },
                "목록을 만들었습니다.",
              ))
            )
              close();
          }}
        >
          <input
            aria-label="새 목록 이름"
            placeholder="새 목록 이름"
            maxLength={80}
            required
            value={name}
            onChange={(e) => type(e.target.value)}
          />
          <button disabled={!shelf.data || !name.trim()}>만들고 저장</button>
        </form>
      </div>
    </Dialog>
  );
}

function ImportList({ cur, save, lists }) {
  const [url, set] = useState(cur.youtube_list || ""),
    [picked, pick] = useState(new Set()),
    [data, preview] = useState(null),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  async function read() {
    wait(true);
    warn("");
    preview(null);
    try {
      let id = url.trim();
      if (id.startsWith("https://")) {
        const link = new URL(id);
        if (
          !["www.youtube.com", "youtube.com", "music.youtube.com", "m.youtube.com", "youtu.be"].includes(
            link.hostname,
          )
        )
          throw Error("YouTube 목록 주소를 확인하세요.");
        id = link.searchParams.get("list");
      }
      if (!id || !/^[a-zA-Z0-9_-]{10,100}$/.test(id)) throw Error("재생목록 주소의 list 값을 확인하세요.");
      const result = await api("music/playlist", { method: "POST", body: JSON.stringify({ id }) });
      if (!result.tracks.length && cur.youtube_list !== id) throw Error("가져올 수 있는 공개 곡이 없습니다.");
      const remote = { ...result, id, tracks: clean(result.tracks) };
      const { added } = playlistDelta(cur, remote);
      pick(new Set(added.slice(0, 200 - cur.tracks.length).map(t => t.id)));
      preview(remote);
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  const updated = data && applyDelta(cur, data, picked);
  const delta = data && playlistDelta(cur, data);
  return (
    <details>
      <summary>YouTube 재생목록 가져오기</summary>
      {cur.youtube_list&&<label><input type="checkbox" checked={!!cur.watch} onChange={e=>save({lists:lists.map(v=>v===cur?{...cur,watch:e.target.checked}:v)})}/>음악 앱이 열려 있을 때 30분마다 새 곡 자동 추가 · 삭제는 직접 확인</label>}
      <small>
        연결한 YouTube Data API 키로 첫 200개 항목을 확인합니다. 기존 곡과 중복되지 않는 곡만 추가합니다.
      </small>
      <div className="music-queue-tools">
        <input
          aria-label="YouTube 재생목록 주소"
          disabled={busy}
          placeholder="재생목록 URL 또는 ID"
          value={url}
          onChange={(e) => {
            set(e.target.value);
            preview(null);
            warn("");
          }}
        />
        <button disabled={!url || busy} onClick={read}>
          {busy ? "가져오는 중…" : cur.youtube_list === url ? "변경 확인" : "곡 미리보기"}
        </button>
      </div>
      {error && <small role="alert">{error}</small>}
      {data && (
        <>
          <small>
            {data.tracks
              .slice(0, 4)
              .map((t) => t.title)
              .join(" · ")}
            {data.tracks.length > 4 ? " 외 " + (data.tracks.length - 4) + "곡" : ""}{" "}
            {data.more ? " · 첫 200개만 조회" : ""}
          </small>
          <div className="cp-diff">
            <small>추가 후보 {delta.added.length}곡 · 삭제 후보 {delta.removed.length}곡 · 직접 넣은 곡은 유지됩니다.</small>
            {["added","removed"].map(group => delta[group].map(t => (
              <label key={t.id}><input type="checkbox" checked={picked.has(t.id)}
                onChange={() => { const next = new Set(picked); if (!next.delete(t.id)) next.add(t.id); pick(next); }} />
                {group === "added" ? "추가" : "삭제"} · {t.title}</label>
            )))}
          </div>
          {updated.tracks.length > 200 && <small role="alert">200곡까지 선택하세요.</small>}
          <button
            disabled={updated.tracks.length > 200 || (!picked.size && data.id === cur.youtube_list)}
            onClick={async () => {
              if (await save({ lists: lists.map((v) => (v === cur ? updated : v)) })) {
                preview(null);
                set(data.id);
              }
            }}
          >
            {delta.removed.length || !picked.size ? "선택한 변경 적용" : cur.name + "에 " + picked.size + "곡 추가"}
          </button>
        </>
      )}
    </details>
  );
}
export function Library({ shelf, queue, liked, enque, start, view, active,temporary,owner,planning }) {
  const key="dock:playlist-view:"+owner;
  const [cards,showCards]=useState(()=>stored(key)!=="list");
  const [only,filter]=useState("*");
  const [id, pick] = useState(""),
    [name, type] = useState(""),
    [q, find] = useState(""),
    [links, change] = useState(""),
    [rename, edit] = useState(null);
  if (!shelf.data)
    return shelf.error ? (
      <button onClick={shelf.retry}>목록 다시 읽기</button>
    ) : (
      <small>보관함을 여는 중…</small>
    );
  const { lists, selected, discover } = shelf.data,
    all = lists.filter(r=>only==="*"||(r.folder||"")===only).sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const cur = all.find((v) => v.id === (id || selected)) || all[0];
  const save = (patch) => shelf.save(patch, "내 음악을 저장했습니다.");
  const update = (patch) => save({ lists: lists.map((v) => (v === cur ? { ...cur, ...patch } : v)) });
  function select(k) {
    pick(k);
    edit(null);
    find("");
    change("");
  }
  async function create() {
    const key = uid();
    if (await save({ lists: [...lists, { id: key, name: name.trim(), folder:only==="*"?"":only, tracks: [] }] })) {
      type("");
      select(key);
    }
  }
  const rows = cur?.tracks || [];
  const imports = links
    .split(/\s+/)
    .map(videoId)
    .filter(Boolean)
    .map((k) => ({ id: k, title: "YouTube · " + k, artist: "링크로 추가" }));
  const append = async (items) => {
    const tracks = clean([...rows, ...items]);
    if (tracks.length > 200 || tracks.length === rows.length) return;
    if (await update({ tracks })) change("");
  };
  function reorder(i, to) {
    const tracks = rows.slice();
    tracks.splice(to, 0, ...tracks.splice(i, 1));
    update({ tracks });
  }
  return (
    <div className="playlist-stack">
      {cur&&<>
          <div className="cc-lists"><div className="ds-line"><strong>플레이리스트 · {all.length}</strong><button onClick={()=>{showCards(!cards);remember(key,cards?"list":"cards")}}>{cards?"목록으로 보기":"카드로 보기"}</button></div><div className="album-rail" data-view={cards?"cards":"list"}>
            {all.map((p) => (
              <button draggable onDragStart={e=>e.dataTransfer.setData("application/x-dock-playlist",p.id)} key={p.id} aria-pressed={p === cur} onClick={() => select(p.id)}>
                <Artwork tracks={p.tracks} selected={p.cover}/>
                <span>
                  {p.name}
                  <small>
                    {p.id === selected ? "시작 목록 · " : ""}
                    {p.tracks.length}곡 {p.pinned ? "· 고정" : ""}
                  </small>
                </span>
              </button>
            ))}
          </div></div>
          <div className="music-queue-tools">
            {planning}
            <button disabled={!rows.length} onClick={()=>temporary(rows)}>임시로 듣기</button>
            <EditList key={cur.id} item={cur} {...{shelf,start}}/>
            <button disabled={!rows.length} onClick={() => start(rows[0], rows,0,false,"pick",cur)}>
              <Play size={14} />
              목록 재생
            </button>
            <button
              disabled={rows.length < 2}
              onClick={() => {
                const a = rows.slice();
                for (let i = a.length - 1; i > 0; i--) {
                  const j = Math.floor(Math.random() * (i + 1));
                  [a[i], a[j]] = [a[j], a[i]];
                }
                start(a[0], a,0,false,"pick",cur);
              }}
            >
              <Shuffle size={14} />
              섞어 듣기
            </button>
            <button
              disabled={!rows.length}
              onClick={() => {
                enque(mergeTracks([...queue, ...rows]));
                view("재생목록");
              }}
            >
              대기열에 추가
            </button>
            <button aria-pressed={cur.pinned} onClick={() => update({ pinned: !cur.pinned })}>
              <Pin size={14} />
              {cur.pinned ? "고정 해제" : "고정"}
            </button>
            <button
              aria-pressed={selected === cur.id}
              onClick={() => save({ selected: selected === cur.id ? "" : cur.id, start: "내 목록" })}
            >
              {selected === cur.id ? "시작 목록 해제" : "시작 목록으로 지정"}
            </button>
          </div>
      </>}
      <FolderTools {...{shelf,cur,only,filter}}/>
      <div className="music-queue-tools">
        <label>
          시작 화면{" "}
          <select
            aria-label="음악 시작 화면"
            value={shelf.data.start}
            onChange={(e) => save({ start: e.target.value })}
          >
            {["홈", "내 목록", "재생목록", "좋아요", "최근 재생"].map((v) => (
              <option key={v} value={v}>{({"내 목록":"보관함","재생목록":"대기열","좋아요":"좋아요한 곡"})[v]||v}</option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={discover} onChange={() => save({ discover: !discover })} />
          추천곡 표시
        </label>
      </div>
      <form
        className="music-queue-tools"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <input
          maxLength={80}
          value={name}
          onChange={(e) => type(e.target.value)}
          placeholder="새 플레이리스트 이름"
          aria-label="새 플레이리스트 이름"
        />
        <button disabled={!name.trim() || lists.length >= 50}>
          <Plus size={14} />
          목록 만들기
        </button>
      </form>
      {!cur ? (
        <small>좋아하는 곡 옆의 더보기에서 한 곡씩 저장하거나 대기열을 한꺼번에 담을 수 있어요.</small>
      ) : (
        <>
          <ImportList cur={cur} save={save} lists={lists} key={cur.id} />
          <details>
            <summary>곡 추가 · 목록 관리</summary>
            <div className="music-queue-tools">
              <button
                disabled={!clean(queue).length || clean([...rows, ...queue]).length > 200}
                onClick={() => append(queue)}
              >
                대기열 담기
              </button>
              <button
                disabled={!liked.length || clean([...rows, ...liked]).length > 200}
                onClick={() => append(liked)}
              >
                좋아요 담기
              </button>
              <input
                maxLength={80}
                value={rename ?? cur.name}
                onChange={(e) => edit(e.target.value)}
                aria-label="목록 이름 수정"
              />
              <button
                disabled={!rename?.trim()}
                onClick={async () => {
                  if (await update({ name: rename.trim() })) edit(null);
                }}
              >
                이름 변경
              </button>
              <button
                onClick={() =>
                  download(
                    "playlist.txt",
                    rows
                      .filter((v) => validId(v.id))
                      .map((v) => "https://youtu.be/" + v.id)
                      .join("\n"),
                  )
                }
              >
                YouTube 링크 내보내기
              </button>
              <button
                onClick={async() => {
                  if (await ask(cur.name + " 목록을 삭제할까요?"))
                    save({
                      lists: lists.filter((p) => p !== cur),
                      selected: selected === cur.id ? "" : selected,
                    });
                }}
              >
                <Trash2 size={14} />
                목록 삭제
              </button>
            </div>
            <div className="music-queue-tools">
              <input
                placeholder="YouTube 링크 여러 개 붙여넣기"
                maxLength={20000}
                value={links}
                onChange={(e) => change(e.target.value)}
              />
              <button
                disabled={!imports.length || clean([...rows, ...imports]).length > 200}
                onClick={() => append(imports)}
              >
                링크 {imports.length}개 담기
              </button>
            </div>
            <small>목록당 최대 200곡입니다. 중복 곡과 기기의 로컬 파일은 제외됩니다.</small>
          </details>
          <div className="music-queue-tools">
            <input placeholder="보관함에서 찾기" value={q} onChange={(e) => find(e.target.value)} />
          </div>
          {rows.map(
            (t, i) =>
              (t.title + " " + t.artist).toLowerCase().includes(q.toLowerCase()) && (
                <div className="music-row" data-current={active?.id === t.id} key={t.id}>
                  <button className="track-open" onClick={() => start(t, rows,0,false,"pick",cur)}>
                    {i + 1}
                    <span className="track-copy">
                      <strong>{t.title}</strong>
                      <small>{t.artist}</small>
                    </span>
                  </button>
                  <TrackMenu
                    track={t}
                    actions={[
                      ["순서 올리기", ChevronUp, () => reorder(i, i - 1), !i],
                      ["순서 내리기", ChevronDown, () => reorder(i, i + 1), i === rows.length - 1],
                      ["목록에서 제외", Trash2, () => update({ tracks: rows.filter(v => v !== t) })],
                    ]}
                  />
                </div>
              ),
          )}
        </>
      )}
    </div>
  );
}
