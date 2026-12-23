import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect, useMemo, useRef } from "react";
import { useCenter } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { Sheet } from "../../dock/panels/Shared";
import { useStudy, returnTo } from "../research/Study";
import { newKey } from "../../studio/core";
import { subtitles } from "./playlist";
import { appUrl } from "../../../shared/lib/navigation";
import { usePositions, mark } from "../../music/audio/listening";
import YouTube from "../../music/YouTube";
const format = (n) => Math.floor(n / 60) + ":" + String(Math.floor(n) % 60).padStart(2, "0");
const position = (node) => node?.position?.() ?? node?.currentTime ?? 0;
export function Annotations({ item, player }) {
  const h = useCenter(),
    { q, update, quotes } = useStudy();
  const [from, start] = useState(0),
    [to, end] = useState(30),
    [group, title] = useState("내 구간"),
    [note, type] = useState(""),
    [chapter, link] = useState("");
  const [term, search] = useState(""),
    [rows, load] = useState([]),
    [message, say] = useState("");
  const filtered = rows.filter((r) => r.text.toLowerCase().includes(term.toLowerCase())).slice(0, 100);
  const here = () => Math.floor(position(player.current) * 1000) / 1000;
  function seek(time) {
    const node = player.current;
    if (!node) return;
    if (node.seek) node.seek(time);
    else node.currentTime = time;
    node.play()?.catch(() => say("원본의 재생 버튼을 눌러주세요."));
  }
  async function read(file) {
    if (!file) return;
    try {
      if (file.size > 2000000) throw Error("2MB 이하 자막을 선택하세요.");
      const cues = subtitles(await file.text());
      load(cues);
      say(cues.length ? cues.length + "개 발언" : "인식할 수 있는 SRT 또는 WebVTT 구간이 없습니다.");
    } catch (e) {
      say(e.message);
    }
  }
  async function save() {
    const ok = await update("clips", newKey(), {
      id: item.id,
      kind: item.kind,
      title: item.title.slice(0, 240),
      start: +from,
      end: +to,
      group: group.trim(),
      note,
      chapter: chapter || null,
      at: Math.floor(Date.now() / 1000),
    });
    if (ok) {
      type("");
      say("자료의 미디어 이어보기에서 구간을 모아 볼 수 있습니다.");
    }
  }
  const saved = Object.values(q.data?.clips || {})
    .filter((c) => c.id === item.id)
    .sort((a, b) => a.start - b.start);
  if (h.forge.masked) return null;
  return (
    <details className="hz-box">
      <summary>구간 북마크와 자막 · {saved.length}{tr("개")}</summary>
      <small>
        SRT·WebVTT 파일은 여기서만 읽습니다. 저장하면 선택한 발언과 개인 메모, 원본 식별자
        {item.kind === "podcast" ? "(방송 주소 포함)" : ""}가 내 계정에 남습니다.
      </small>
      <label>
        내 자막
        <input type="file" accept=".srt,.vtt" onChange={(e) => read(e.target.files[0])} />
      </label>
      {!!rows.length && (
        <>
          <input placeholder="발언 검색" value={term} onChange={(e) => search(e.target.value)} />
          <div className="hz-scroll">
            {filtered.map((r, i) => (
              <button
                key={i}
                onClick={() => {
                  start(r.start);
                  end(r.end);
                  type(r.text);
                  seek(r.start);
                }}
              >
                {format(r.start)} · {r.text}
              </button>
            ))}
          </div>
          {!filtered.length && <small>일치하는 발언이 없습니다.</small>}
        </>
      )}
      <div className="hz-line">
        <button
          onClick={() => {
            const at = here();
            start(at);
            end(at + 30);
          }}
        >
          지금부터
        </button>
        <input
          type="number"
          step="any"
          min={0}
          aria-label="구간 시작(초)"
          value={from}
          onChange={(e) => start(e.target.value)}
        />
        <button onClick={() => end(here())}>지금까지</button>
        <input
          type="number"
          step="any"
          min={0}
          aria-label="구간 끝(초)"
          value={to}
          onChange={(e) => end(e.target.value)}
        />
      </div>
      <input aria-label="구간 주제" value={group} maxLength={80} onChange={(e) => title(e.target.value)} />
      <textarea
        aria-label="발언과 개인 메모"
        maxLength={2000}
        value={note}
        onChange={(e) => type(e.target.value)}
      />
      <Pick
        label="같이 읽을 전자책 문장"
        value={chapter}
        set={link}
        items={quotes
          .filter(([, r]) => r.source === "file")
          .map(([id, r]) => ({ id, name: r.title + " · " + r.page + "장 · " + r.quote.slice(0, 38) }))}
        empty="연결 안 함"
      />
      <small>전자책에서 문장을 선택해 표시한 다음 오디오 시점과 연결하세요.</small>
      <button
        disabled={!q.data || h.pending || !group.trim() || from === "" || +from < 0 || !(+to > +from)}
        onClick={save}
      >
        내 구간 저장
      </button>
      {message && <small role="status">{message}</small>}
      {saved.map((r, i) => (
        <button key={i} onClick={() => seek(r.start)}>
          {r.group} · {format(r.start)} · {r.note.slice(0, 35)}
        </button>
      ))}
    </details>
  );
}

function Player({ item, advance }) {
  const h = useCenter(),
    ref = useRef(null),
    [error, fail] = useState("");
  const [at, update] = useState(item.start);
  const saved = useRef(item.start);
  const stopped = useRef(false),
    external = h.plus.prefs?.paused_media?.includes(item.kind);
  const next = useRef(advance);
  next.current = advance;
  useEffect(() => {
    const timer = setInterval(() => {
      const current = position(ref.current);
      if (!Number.isFinite(current)) return;
      update(current);
      saved.current = current;
      if (current >= item.end && !stopped.current) {
        stopped.current = true;
        ref.current?.pause();
        next.current();
      }
    }, 125);
    return () => {
      clearInterval(timer);
      if (!external && saved.current > 0) mark(item, saved.current, 0).catch(() => {});
    };
  }, []);
  const src =
    item.kind === "podcast"
      ? item.id
      : appUrl("api/hub/desk/" + item.kind + "/" + item.id.split(":").slice(1).join("/"));
  const Tag = item.kind === "video" ? "video" : "audio";
  return (
    <div className="hz-box">
      <b>
        {item.title} · {format(at)} / {format(item.end)}
      </b>
      {item.kind === "youtube" ? (
        <YouTube
          controls={ref}
          track={item}
          offset={Math.floor(item.start)}
          onPlay={() => {}}
          onError={fail}
          onEnd={advance}
        />
      ) : (
        <Tag
          key={item.key}
          preload="metadata"
          controls
          autoPlay
          ref={ref}
          src={src}
          style={{ width: "100%", maxHeight: "40vh" }}
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = item.start;
          }}
          onEnded={advance}
          onError={() => fail("원본을 재생할 수 없습니다.")}
        />
      )}
      <small>{item.note}</small>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}

export function ClipShelf() {
  const h = useCenter(),
    { q, update } = useStudy(),
    positions = usePositions(h);
  const [group, pick] = useState(""),
    [queue, play] = useState([]),
    [copied, show] = useState("");
  const focus = new URLSearchParams(location.search).get("clip");
  const list = useMemo(
    () =>
      Object.entries(q.data?.clips || {})
        .map(([key, c]) => ({ ...c, key }))
        .sort((a, b) => a.at - b.at || a.start - b.start),
    [q.data],
  );
  const shown = list.filter((c) => !group || c.group === group);
  function begin(rows) {
    if (h.music?.playing) h.music.command("pause");
    h.forge.media.audio.current?.pause();
    h.speech.play(false);
    play(rows);
  }
  const chapter = (c) => q.data?.quotes?.[c.chapter];
  function jump(c) {
    const mark = chapter(c);
    if (!mark) return;
    play([]);
    returnTo(h, { ...mark, key: c.chapter });
  }
  function openLink(c) {
    const u = new URL(location.href);
    u.hash = "";
    u.search = new URLSearchParams({ clip: c.key }).toString();
    navigator.clipboard
      .writeText(u.href)
      .then(() => show(c.key))
      .catch(() => show("failed"));
  }
  function row(c) {
    const book = chapter(c);
    return (
      <div key={c.key} className="hz-box">
        <b>
          {c.title} · {format(c.start)}–{format(c.end)}
        </b>
        <small>
          {c.group} · {c.note}
        </small>
        <div className="hz-line">
          <button onClick={() => begin([c])}>이 구간 듣기</button>
          <button onClick={() => openLink(c)}>{copied === c.key ? "복사됨" : "내 구간 링크"}</button>
          <button
            onClick={async () => {
              if (await askUser("이 구간 표시를 지울까요?")) update("clips", c.key, null);
            }}
          >
            구간 삭제
          </button>
        </div>
        {book ? (
          <button onClick={() => jump(c)}>
            {book.title} · {book.page}장 · {book.quote.slice(0, 48)}부터 읽기
          </button>
        ) : (
          c.chapter && <small>연결했던 표시가 사라졌습니다.</small>
        )}
      </div>
    );
  }
  const selected = list.find((v) => v.key === focus);
  return (
    <details className="hz-box" open={!!focus || undefined}>
      <summary>주제별 구간과 책갈피 · {list.length}{tr("개")}</summary>
      <small>
        구간 링크는 이 계정에서 열립니다. 전자책 원본이 기기 안에만 있다면 해당 기기에서 문장으로 돌아가세요.
      </small>
      {copied === "failed" && <small>클립보드 권한을 확인하세요.</small>}
      {selected ? row(selected) : focus && q.data && <small>이 계정에서 구간을 찾지 못했습니다.</small>}
      {(positions.data || []).map((v) => {
        const c = list
          .filter((c) => v.id === c.id && c.start <= v.position && chapter(c))
          .sort((a, b) => b.start - a.start)[0];
        return (
          c && (
            <button key={v.id} onClick={() => jump(c)}>
              마지막 청취 {format(v.position)} · {chapter(c).title} {chapter(c).page}장부터 읽기
            </button>
          )
        );
      })}
      <Pick
        label="모아 들을 주제"
        value={group}
        set={pick}
        items={[...new Set(list.map((v) => v.group))].map((name) => ({ id: name, name }))}
        empty="전체"
      />
      <button disabled={!shown.length} onClick={() => begin(shown)}>
        주제 연속 재생 · {shown.length}{tr("개")}
      </button>
      {shown.filter((c) => c !== selected).map(row)}
      {!!queue.length && (
        <Sheet title="구간 재생" close={() => play([])}>
          <Player
            key={queue[0].key}
            item={queue[0]}
            advance={() => play((old) => (old[0] === queue[0] ? old.slice(1) : old))}
          />
          <button onClick={() => play(queue.slice(1))}>다음 구간 · 남은 {queue.length - 1}{tr("개")}</button>
        </Sheet>
      )}
    </details>
  );
}
export function ClipLink() {
  const h = useCenter(),
    opened = useRef(false);
  useEffect(() => {
    const key = new URLSearchParams(location.search).get("clip");
    if (opened.current || !key || !h.ready || h.forge.masked) return;
    opened.current = true;
    h.forge.setJump({ panel: "자료", section: "미디어 이어보기" });
    h.setPanel("자료");
  }, [h.ready]);
  return null;
}
