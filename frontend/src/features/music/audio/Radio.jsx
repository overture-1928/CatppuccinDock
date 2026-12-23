import { useEffect, useRef, useState } from "react";
import { Radio as RadioIcon, X } from "lucide-react";
import { Dialog } from "../../../shared/core/forms";
import { Book, Records, choices, field, num, pick, opt } from "../../apps/collections/Records";
import { onAir, songs } from "../../apps/collections/lifeTools";
const hhmm = () => new Date().toTimeString().slice(0, 5);
export function Radio({ h, ...props }) {
  const [open, show] = useState(false),
    [run, tune] = useState(false);
  if (!h?.ready || h.forge?.masked) return null;
  return (
    <>
      <button
        type="button"
        aria-label="자동 목록과 라디오"
        aria-pressed={run}
        title="자동 목록과 라디오"
        onClick={() => show(true)}
      >
        <RadioIcon size={16} />
      </button>
      {(open || run) && (
        <Book name="radio" h={h}>
          {(book) => (
            <Controls book={book} {...props} open={open} close={() => show(false)} run={run} tune={tune} />
          )}
        </Book>
      )}
    </>
  );
}
function Controls({ book, catalog, liked, recent, start, run, tune, open, close }) {
  const dialog = useRef(),
    player = useRef(),
    last = useRef("");
  const { mixes, slots } = book.data;
  const [now, tick] = useState(hhmm),
    [message, say] = useState("");
  const play = (m) => songs(m, catalog, liked, recent);
  const segment = onAir(slots, now);
  function broadcast(s) {
    if (!s) return;
    const m = mixes.find((m) => m.id === s.mix);
    const list = m ? play(m) : play({ artist: s.term, limit: 100 });
    if (!list.length) {
      say("조건에 맞는 곡을 보관함에 추가하세요.");
      return;
    }
    say(s.name + " · " + list.length + "곡");
    last.current = s.id;
    start(list[0], list);
  }
  player.current = broadcast;
  useEffect(() => {
    const timer = setInterval(() => tick(hhmm()), 10000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (run && segment && last.current !== segment.id) player.current(segment);
  }, [segment?.id, run, now]);
  useEffect(() => {
    if (!open) return;
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, [open]);
  if (!open) return null;
  return (
    <Dialog
      ref={dialog}
      blocked={false}
      className="editor-dialog widget-editor wa-radio"
      aria-label="동적 재생목록과 개인 라디오"
      onCancel={close}
    >
      <div className="card-heading">
        <h2>자동 목록과 라디오</h2>
        <button aria-label="닫기" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="wa-stack wv-form">
        <small>
          보관함과 재생 기록을 기준으로 재생 직전에 구성합니다. 라디오는 플레이어가 열려 있는 동안 현지 시각에
          맞춰 전환합니다.
        </small>
        <div className="wa-pair">
          <strong>
            {now} · {segment?.name || "편성 없음"}
          </strong>
          <button
            disabled={!run && !segment}
            onClick={() => {
              if (!run) broadcast(segment);
              tune(!run);
            }}
          >
            {run ? "자동 전환 끄기" : "라디오 시작"}
          </button>
        </div>
        {message && <small role="status">{message}</small>}
        <Records
          book={book}
          group="mixes"
          title="자동 목록"
          fields={{
            source: pick("선곡 기준", "전체|좋아요|최근|숨은 곡"),
            genre: opt(
              "장르",
              [...new Set(catalog.map((t) => t.genre).filter(Boolean))].map((g) => [g, g]),
            ),
            artist: opt("제목 또는 아티스트"),
            limit: num("최대 곡 수", 30),
          }}
        >
          {(m) => {
            const list = play(m);
            return (
              <>
                <small>
                  {m.source} · {m.genre || "모든 장르"} ·{" "}
                  {list
                    .slice(0, 3)
                    .map((t) => t.title)
                    .join(", ")}
                </small>
                <button
                  disabled={!list.length}
                  onClick={() => {
                    tune(false);
                    start(list[0], list);
                    close();
                  }}
                >
                  {list.length}곡 재생
                </button>
              </>
            );
          }}
        </Records>
        <Records
          book={book}
          group="slots"
          title="방송"
          fields={{
            kind: pick("유형", "음악|팟캐스트|녹음"),
            start: field("시작 시각", "time", false, now),
            mix: opt("자동 목록", choices(mixes)),
            term: opt("또는 보관함 검색어"),
          }}
          rows={[...slots].sort((x, y) => x.start.localeCompare(y.start))}
          validate={(x) => (x.mix || x.term ? "" : "목록 또는 재생할 제목을 지정하세요.")}
        >
          {(s) => (
            <button onClick={() => broadcast(s)}>
              {s.start} · {s.kind} · 미리 듣기
            </button>
          )}
        </Records>
      </div>
    </Dialog>
  );
}
