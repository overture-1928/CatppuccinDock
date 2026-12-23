import {language, region as displayLocale, tr} from "../../shared/lib/locale.js";
import { useLayoutEffect, useRef, useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LocateFixed, ChevronDown, Pause, Play, RefreshCw, X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import type { useDashboard } from "./useDashboard";
import { revealWidget } from "./widgetNavigation";
import { readingState } from "./readingPolicy";
import "./refresh.css";

type Props = { board: ReturnType<typeof useDashboard>; owner: string };

export function RefreshTools(props: Props) {
  const { board } = props;
  const [open, show] = useState(false);
  const eligible = board.dashboard.data?.widgets.some(
    (w) => w.enabled && !w.widget_type.startsWith("personal."),
  );
  return (
    <div className="refresh-tools">
      <button
        className="search-launch"
        disabled={board.fetching > 0}
        onClick={() => void board.refresh()}
        aria-label={tr("전체 위젯 새로고침")}
        title={tr("전체 위젯 새로고침")}
      >
        <RefreshCw className={board.fetching ? "widget-spinning" : ""} size={17} />
      </button>
      {(eligible || !!board.pauseUntil) && (
        <button
          className="search-launch"
          aria-label={tr("위젯 갱신 관리")}
          title={board.pauseUntil ? tr("자동 갱신 정지 중") : "위젯 갱신 관리"}
          aria-haspopup="dialog"
          data-paused={!!board.pauseUntil}
          onClick={() => show(true)}
        >
          {board.pauseUntil ? <Pause size={14} /> : <ChevronDown size={15} />}
        </button>
      )}
      {open && <RefreshDialog {...props} close={() => show(false)} />}
    </div>
  );
}

function RefreshDialog({ board, owner, close }: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const [now, tick] = useState(Date.now);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const sources = client
    .getQueryCache()
    .findAll({
      queryKey: ["reading", owner],
      type: "active",
      predicate: (q) => q.meta?.dockReading === true,
    })
    .map((q) => ({ id: q.queryHash, name: String(q.meta?.title || q.queryKey[2]), ...readingState(q, now) }));
  const linked = new Map<string, { id:string; title:string }[]>();
  for (const [id, card] of board.readingCards) {
    const cards = linked.get(card.hash) ?? [];
    cards.push({ id, title: card.title });
    linked.set(card.hash, cards);
  }
  const failures = sources.filter((s) => s.failed).map((source) => {
    const cards = linked.get(source.id) ?? [];
    return { ...source, cards, name: cards[0]?.title || source.name };
  });
  const ready = failures.filter((s) => s.ready);
  const waiting = failures.filter((s) => s.waiting);
  const time = board.pauseUntil
    ? new Date(board.pauseUntil).toLocaleTimeString(displayLocale(), { hour: "2-digit", minute: "2-digit" })
    : "";
  return (
    <Dialog
      ref={ref}
      blocked={false}
      aria-label={tr("위젯 갱신 관리")}
      className="editor-dialog refresh-dialog"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="card-heading">
        <h2>{tr("위젯 갱신 관리")}</h2>
        <button type="button" className="icon-button" aria-label={tr("갱신 관리 닫기")} onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="refresh-summary">
        <div>
          <strong>{sources.length}</strong>{tr("조회 항목")}
        </div>
        <div>
          <strong>{failures.length}</strong>{tr("확인 필요")}
        </div>
        <div>
          <strong>{waiting.length}</strong>{tr("재시도 대기")}
        </div>
      </div>
      <small>{tr("현재 화면에서 같은 데이터를 쓰는 위젯은 한 번만 셉니다.")}</small>
      {!!failures.length && (
        <ul>
          {failures.map((row) => (
            <li key={row.id}>
              <div className="refresh-affected">
                {row.cards.length ? row.cards.map(({id, title}) => (
                  <button key={id} aria-label={title + " " + tr("위치 보기")} onClick={() => {
                    close();
                    revealWidget(id);
                  }}>
                    <LocateFixed size={14}/><span>{title}</span>
                  </button>
                )) : <span>{row.name}</span>}
                <small>
                  {row.busy
                    ? tr("조회 중")
                    : row.waiting
                      ? Math.ceil((row.until - now) / 1000) + (language() === "en" ? "s until retry" : "초 후 재시도")
                      : tr("다시 확인 가능")}
                </small>
              </div>
              <button className="icon-button" disabled={!row.ready} title={tr("이 항목만 재시도")}
                aria-label={row.name + " " + tr("재시도")} onClick={() => void board.retryFailed(row.id)}>
                <RefreshCw size={15} className={row.busy ? "widget-spinning" : ""}/>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="secondary-button"
        disabled={!ready.length}
        onClick={() => void board.retryFailed()}
      >
        <RefreshCw size={14} />
        {tr("실패한 항목만 다시 확인")} · {ready.length}{tr("개")}
      </button>
      <div className="refresh-timing">
        <strong>{tr("자동 갱신")}</strong>
        <span role="status">{time ? (language() === "en" ? "Resumes at " + time : time + "에 재개") : tr("사용 중")}</span>
      </div>
      <div className="refresh-choices">
        {time ? (
          <button className="primary-button" type="button" onClick={() => board.pause(0)}>
            <Play size={14} />
            {tr("지금 재개")}
          </button>
        ) : (
          [5, 15, 60].map((m) => (
            <button className="secondary-button" key={m} type="button" onClick={() => board.pause(m)}>
              <Pause size={13} />
              {language() === "en" ? "Pause " + m + " min" : (m === 60 ? "1시간" : m + "분") + " 정지"}
            </button>
          ))
        )}
      </div>
      <small>
        {tr("이 브라우저 탭의 북마크·위젯 카드에 적용됩니다. 첫 조회와 수동 새로고침, 앱·서버의 별도 작업은 계속됩니다. 페이지를 새로 열면 자동 갱신이 켜집니다.")}
      </small>
    </Dialog>
  );
}
