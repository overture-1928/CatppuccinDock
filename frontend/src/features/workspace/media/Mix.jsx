import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect, useRef, useMemo } from "react";
import { useCenter } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { alternateSet, fitQueue, mergeSources, sourceKey, replaceSong } from "./playlist";

export function useLibraryTools(active, error, playing, version, controls) {
  const h = useCenter(),
    prefs = h.local.value;
  const [durations, update] = useState(() => prefs.durations || {});
  const [issues, change] = useState(() => prefs.songIssues || {});
  const last = useRef(null);
  const key = sourceKey(active);
  function length(key, seconds) {
    const next = { ...durations, [key]: Math.ceil(seconds) };
    update(next);
    h.local.change({ durations: Object.fromEntries(Object.entries(next).slice(-500)) });
  }
  function mark(next) {
    change(next);
    h.local.change({ songIssues: next });
  }
  function clear(t) {
    const next = { ...issues };
    delete next[sourceKey(t)];
    mark(next);
  }
  useEffect(() => {
    if (!key || !error || last.current === version || error.includes("버튼")) return;
    last.current = version;
    mark(
      Object.fromEntries(
        Object.entries({
          ...issues,
          [key]: { error, count: (issues[key]?.count || 0) + 1, title: active.title },
        }).slice(-100),
      ),
    );
  }, [error, key, version]);
  useEffect(() => {
    if (!playing || !active) return;
    const check = () => {
      const seconds = controls.current?.length();
      if (!Number.isFinite(seconds) || seconds <= 0) return;
      if (durations[key] !== Math.ceil(seconds)) length(key, seconds);
      clearInterval(timer);
    };
    const timer = setInterval(check, 1500);
    check();
    return () => clearInterval(timer);
  }, [key, playing, version]);
  const groups = prefs.alternates || [];
  const group = (t) => alternateSet(groups, sourceKey(t));
  const same = (a, b) => group(a).keys.includes(sourceKey(b));
  const resolve = (t, library) => library.find((r) => sourceKey(r) === group(t).preferred) || t;
  return { length, durations, issues, groups, group, same, clear, resolve };
}
const time = (s) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
export function Lists({ catalog, library, taste, track, liked, start, enque, close }) {
  const [minutes, set] = useState(35),
    [pick, choose] = useState(""),
    [seconds, type] = useState("");
  const rows = useMemo(
    () =>
      catalog.map((t) => {
        const score = library
          .group(t)
          .keys.reduce((n, k) => n + (taste.items[k]?.plays || 0) - (taste.items[k]?.skips || 0), 0);
        return {
          ...t,
          seconds: library.durations[sourceKey(t)] || 0,
          score: (liked.some((r) => library.same(t, r)) ? 15 : 0) + Math.min(10, Math.max(0, score)),
        };
      }),
    [catalog, library, taste.items, liked],
  );
  const options = rows
    .filter((t) => t.seconds > 0 && (library.issues[sourceKey(t)]?.count || 0) < 2)
    .filter((v, i, list) => !list.slice(0, i).some((x) => library.same(v, x)));
  const sig = JSON.stringify(options.map((t) => [t.id, t.seconds, t.score]));
  const result = useMemo(() => fitQueue(options, minutes * 60), [sig, minutes]);
  const source = rows.find((v) => v.id === pick) || rows.find((v) => v.id === track?.id) || rows[0];
  return (
    <div className="hz-box">
      <small>
        길이를 확인한 곡 중 최대 160개에서 재생 시간과 좋아요·청취 이력을 함께 고려합니다. 반복 오류는
        제외합니다.
      </small>
      <label>
        목표 길이(분)
        <input
          type="number"
          min={1}
          max={360}
          value={minutes}
          onChange={(e) => set(Math.max(1, Math.min(360, +e.target.value)))}
        />
      </label>
      <b>
        {result.rows.length}곡 · {time(result.seconds)} {tr("· 남음")}{" "}
        {time(Math.floor(minutes * 60 - result.seconds))}
      </b>
      {result.rows.map((v) => (
        <small key={v.id}>
          {v.title} · {time(v.seconds)}
        </small>
      ))}
      <div className="hz-line">
        <button
          disabled={!result.rows.length}
          onClick={() => {
            enque(result.rows);
            close();
          }}
        >
          이 조합으로 대기열 교체
        </button>
        <button
          disabled={!result.rows.length}
          onClick={() => {
            start(result.rows[0], result.rows, 0, true);
            close();
          }}
        >
          이 조합 재생
        </button>
      </div>
      <small>실제 재생 시 길이를 자동으로 기록합니다. 직접 입력할 수도 있습니다.</small>
      <Pick
        label="길이를 편집할 곡"
        items={rows}
        value={source?.id || ""}
        set={(id) => {
          choose(id);
          type("");
        }}
      />
      {source && (
        <div className="hz-line">
          <input
            type="number"
            aria-label="곡 길이(초)"
            min={1}
            max={86400}
            value={seconds}
            placeholder={source.seconds ? time(source.seconds) : "길이(초)"}
            onChange={(e) => type(e.target.value)}
          />
          <button
            disabled={!(+seconds > 0 && +seconds <= 86400)}
            onClick={() => {
              library.length(sourceKey(source), +seconds);
              type("");
            }}
          >
            곡 길이 저장
          </button>
        </div>
      )}
    </div>
  );
}
export function Sources({ track, catalog, liked, library, taste, start, close, toggle }) {
  const h = useCenter();
  const [a, select] = useState(""),
    [b, choose] = useState("");
  const first = catalog.find((v) => v.id === a) || track || catalog[0];
  const others = catalog.filter((v) => v.id !== first.id);
  const second = others.find((v) => v.id === b) || others[0];
  const groups = library.groups;
  const update = (alternates) => h.local.change({ alternates });
  return (
    <div className="hz-box">
      <small>
        이 기기에서 같은 곡을 묶고 우선 소스를 정합니다. 직접 추가한 파일은 원본을 다시 선택해야 사용할 수
        있습니다.
      </small>
      <Pick label="기준 곡" items={catalog} value={first.id} set={select} />
      <Pick label="다른 소스" items={others} value={second?.id || ""} set={choose} />
      <button
        disabled={!second || library.same(first, second)}
        onClick={() => update(mergeSources(groups, sourceKey(first), sourceKey(second), sourceKey(first)))}
      >
        같은 곡으로 묶기
      </button>
      {groups.map((g) => {
        const rows = catalog.filter((v) => g.keys.includes(sourceKey(v)));
        const plays = g.keys.reduce((n, k) => n + (taste.items[k]?.plays || 0), 0);
        const chosen = rows.find((r) => sourceKey(r) === g.preferred) || rows[0];
        return (
          <div className="hz-box" key={g.keys.join("/")}>
            <b>
              {chosen?.title || "이 기기에서 열 수 없음"} · 통합 {plays}{tr("회")}
            </b>
            <small>
              {g.keys.length}개 중 {rows.length}개 사용 가능
            </small>
            {rows.map((v) => (
              <div key={v.id} className="hz-line">
                <button
                  aria-pressed={sourceKey(v) === g.preferred}
                  onClick={() => update(groups.map((o) => (o !== g ? o : { ...g, preferred: sourceKey(v) })))}
                >
                  {v.title} · {v.file ? "파일" : v.id.startsWith("koel:") ? "Koel" : v.id.startsWith("jf:") ? "Jellyfin" : "YouTube"}
                </button>
                <button
                  onClick={() => {
                    start(v, undefined, 0, true);
                    close();
                  }}
                >
                  이 소스로 재생
                </button>
              </div>
            ))}
            {chosen && (
              <button
                aria-pressed={liked.some((r) => library.same(chosen, r))}
                onClick={() => toggle(chosen)}
              >
                통합 좋아요
              </button>
            )}
            <button onClick={() => update(groups.filter((o) => o !== g))}>묶음 해제</button>
          </div>
        );
      })}
    </div>
  );
}
export function Failures({ library, catalog, start, queue, enque }) {
  const [to, choose] = useState(""),
    [preview, audition] = useState("");
  const list = Object.entries(library.issues);
  return (
    <div className="hz-box">
      <small>
        재생기에서 확인된 오류만 집계합니다. 지원되는 다른 곡을 미리 듣고, 현재 대기열의 자리에서 교체하세요.
      </small>
      {!list.length && <small>재생 오류가 없습니다.</small>}
      {list
        .sort((a, b) => b[1].count - a[1].count)
        .map(([id, r]) => {
          const old = queue.find((t) => sourceKey(t) === id);
          const options = catalog.filter(
            (t) => sourceKey(t) !== id && !queue.some((item) => item.id === t.id),
          );
          const next =
            options.find((v) => v.id === to) || options.find((t) => t.title === r.title) || options[0];
          return (
            <div key={id} className="hz-box">
              <b>
                {r.title} · {r.count > 1 ? "반복 " : ""}{tr("오류")} {r.count}{tr("회")}
              </b>
              <small>{r.error}</small>
              {old ? (
                <>
                  <Pick
                    label="대체 곡"
                    items={options}
                    value={next?.id || ""}
                    set={choose}
                    empty={next ? null : "목록 밖 후보 없음"}
                  />
                  <div className="hz-line">
                    <button
                      disabled={!next}
                      onClick={() => {
                        start(next, undefined, 0, true);
                        audition(next.id);
                      }}
                    >
                      다른 버전 미리 듣기
                    </button>
                    <button
                      disabled={!next || preview !== next.id}
                      onClick={() => {
                        enque(replaceSong(queue, old, next));
                        library.clear(old);
                      }}
                    >
                      같은 자리에 교체
                    </button>
                  </div>
                </>
              ) : (
                <small>현재 대기열에 없습니다.</small>
              )}
              <button onClick={() => library.clear({ id })}>오류 기록 지우기</button>
            </div>
          );
        })}
    </div>
  );
}
