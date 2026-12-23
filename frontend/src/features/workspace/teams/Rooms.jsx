import {ask as askUser} from "../../../shared/core/confirm";
import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pick } from "../../dock/panels/Shared";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { newKey } from "../../studio/core";
import { validId } from "../../music/music";
import { transferReady } from "../media/playlist";

export function useHandoff(track, version, controls) {
  const h = useCenter(),
    [pending, wait] = useState(null),
    [notice, say] = useState(""),
    [output, set] = useState("");
  async function transfer(target) {
    if (!track || pending) return;
    const token = newKey();
    try {
      await write("studio/rooms", {
        device: h.remoteId,
        targets: [target],
        action: "cue",
        transfer: token,
        track: { id: track.id, title: track.title.slice(0, 240), artist: (track.artist || "").slice(0, 160) },
        offset: Math.floor(controls.current?.position() || 0),
      });
      wait({ token, target, source: track.id, expires: Date.now() + 22000, version });
      say("대상 기기가 재생할 때까지 여기서 계속 재생합니다.");
    } catch (e) {
      say(e.message);
    }
  }
  useEffect(() => set(""), [version]);
  useEffect(() => {
    if (!pending) return;
    if (version !== pending.version) {
      wait(null);
      say("곡이 바뀌어 인계를 취소했습니다.");
      return;
    }
    let live = true,
      timer;
    async function verify() {
      const result = await write("studio/devices", { device: h.remoteId }).catch(() => null);
      if (!live) return;
      if (transferReady(pending, result?.devices || [], track?.id, Date.now())) {
        controls.current?.pause();
        wait(null);
        say("같은 곡 재생을 확인해 이 기기에서 멈췄습니다.");
      } else if (Date.now() > pending.expires) {
        wait(null);
        say("대상 재생을 확인하지 못했습니다. 이 기기의 재생은 유지합니다.");
      } else timer = setTimeout(verify, 1500);
    }
    verify();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [pending, version, track?.id]);
  return { pending, notice, transfer, output, set };
}
export function Outputs({ controls, handoff }) {
  const [choices, show] = useState([]),
    [error, warn] = useState("");
  const sink = controls.current?.sink;
  if (!sink || !navigator.mediaDevices?.enumerateDevices) return null;
  return (
    <details>
      <summary>이 기기 음향 출력 · {handoff.output || "기본 장치"}</summary>
      <button
        onClick={async () => {
          try {
            show(
              (await navigator.mediaDevices.enumerateDevices()).filter(
                (v) => v.kind === "audiooutput" && v.deviceId,
              ),
            );
            warn("");
          } catch {
            warn("허용된 출력 장치를 찾지 못했습니다.");
          }
        }}
      >
        출력 장치 확인
      </button>
      {[{ deviceId: "", label: "기본 장치" }, ...choices].map((v, i) => (
        <button
          key={v.deviceId}
          onClick={async () => {
            try {
              await sink(v.deviceId);
              handoff.set((v.label || "출력 " + i).slice(0, 100));
              warn("");
            } catch {
              warn("이 장치로 변경할 수 없습니다. 브라우저 권한을 확인하세요.");
            }
          }}
        >
          {v.label || "출력 " + i}
        </button>
      ))}
      <small>{error}</small>
    </details>
  );
}

export function useWatch({ active, playing, start, controls }) {
  const [session, join] = useState(null),
    [message, note] = useState("");
  const ref = useRef(),
    rev = useRef("");
  ref.current = { active, playing, start, controls };
  const path = session && "hub/pulse/watch/" + session.owner + "/" + session.key;
  useEffect(() => {
    if (!path || session.away) return;
    let live = true,
      timer,
      last = null,
      opened = "",
      pending = 0;
    async function tick() {
      try {
        const { active, playing, start, controls } = ref.current,
          c = controls.current;
        const state = await api(path);
        if (!live) return;
        if (session.host) {
          if (last && state.revision !== last.revision)
            throw Error("다른 진행자가 바꾼 상태입니다. 방에 다시 연결하세요.");
          if (!validId(active?.id)) throw Error("공유할 수 있는 영상이 없습니다.");
          const pos = c?.position() || 0;
          const expected = last?.offset + (last?.playing ? (Date.now() - last.when) / 1000 : 0);
          if (
            !last ||
            last.playing !== playing ||
            last.track.id !== active.id ||
            Math.abs(pos - expected) > 1.5 ||
            Date.now() - last.when > 12000
          ) {
            const body = {
              track: {
                id: active.id,
                title: active.title.slice(0, 240),
                artist: (active.artist || "").slice(0, 160),
              },
              playing,
              offset: pos,
              revision: last?.revision ?? session.revision,
            };
            const result = await api(path, { method: "PUT", body: JSON.stringify(body) });
            if (!live) return;
            last = { ...result, when: Date.now() };
            rev.current = result.revision;
          }
          note("방에 재생 상태를 공유 중입니다.");
        } else if (!state.track) {
          if (opened) c?.pause();
          note("진행자가 영상을 열기를 기다립니다.");
          opened = "";
        } else if (state.track.id !== active?.id) {
          if (opened !== state.track.id || Date.now() - pending > 10000) {
            start(state.track, undefined, Math.floor(state.offset), true);
            opened = state.track.id;
            pending = Date.now();
          }
          note("내 플레이어에서 영상을 여는 중입니다.");
        } else if (c) {
          opened = state.track.id;
          const drift = c.position() - state.offset;
          if (Math.abs(drift) > 1.6) c.seek(state.offset);
          if (playing !== state.playing) state.playing ? c.play() : c.pause();
          note("위치 차이 " + Math.abs(drift).toFixed(1) + "초 · " + (state.playing ? "재생" : "정지"));
        }
        timer = setTimeout(tick, 1300);
      } catch (e) {
        if (live) {
          join(null);
          note(e.message);
        }
      }
    }
    tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [session, path]);
  async function begin(room, host) {
    try {
      const state = await api("hub/pulse/watch/" + room.owner + "/" + room.key);
      if (host && state.track && !await askUser("이 방에서 공유 중인 영상을 현재 영상으로 교체할까요?")) return;
      rev.current = state.revision;
      join({ key: room.key, title: room.title, owner: room.owner, host, revision: state.revision });
      note("연결 중");
    } catch (e) {
      note(e.message);
    }
  }
  async function leave() {
    join(null);
    if (session.host && rev.current)
      try {
        await api(path, { method: "PUT", body: JSON.stringify({ revision: rev.current }) });
      } catch (e) {
        note(e.message);
        return;
      }
    note("방에서 나왔습니다.");
  }
  return {
    session,
    message,
    begin,
    leave,
    toggle: () => join({ ...session, revision: rev.current, away: !session.away }),
  };
}

export function WatchRoom({ track, watch }) {
  const h = useCenter(),
    rooms = useQuery({ queryKey: ["pulse-rooms", h.owner], queryFn: () => api("hub/rooms") });
  const [id, pick] = useState(""),
    room = rooms.data?.find((r) => r.key === id) || rooms.data?.[0];
  const s = watch.session;
  return (
    <div className="hz-box">
      <small>
        공유 공간에서 YouTube 영상 번호·제목과 재생 위치를 맞춥니다. 각자 계정의 시청 권한과 자동 재생 허용이
        필요합니다. 공유 상태는 마지막 동기화로부터 12시간 뒤 만료됩니다.
      </small>
      {!s ? (
        <>
          <Pick
            label="함께 보는 방"
            items={(rooms.data || []).map((r) => ({ id: r.key, name: r.title }))}
            value={room?.key || ""}
            empty={!room ? "공동 재생목록에서 공유 공간 만들기" : null}
            set={(pickKey) => pick(pickKey)}
          />
          <button
            disabled={!room || room.role === "view" || !validId(track?.id)}
            onClick={() => watch.begin(room, true)}
          >
            현재 영상으로 진행
          </button>
          <button disabled={!room} onClick={() => watch.begin(room, false)}>
            내 권한으로 참여
          </button>
        </>
      ) : (
        <>
          <b>
            {s.title} · {s.host ? "진행" : "참여"}
          </b>
          {!s.host && <button onClick={watch.toggle}>{s.away ? "방 위치로 복귀" : "잠시 혼자 보기"}</button>}
          <button onClick={watch.leave}>{s.host ? "공유 종료" : "방 나가기"}</button>
        </>
      )}
      <small>{rooms.error?.message || watch.message}</small>
    </div>
  );
}
