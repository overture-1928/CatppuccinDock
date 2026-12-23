import {ask as askUser} from "../../../shared/core/confirm";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter, write } from "../../dock/center/useHub";
import { newKey } from "../../studio/core";
import { Pick } from "../../dock/panels/Shared";
import { stamp } from "../../dock/panels/logic";
import { pickInterval } from "../../operations/monitoring/operations";

export function useMarks(server, settings = false) {
  const h = useCenter(),
    d = h.desk,
    bindings = d.prefs?.utility?.chart_rooms || {},
    key = bindings[server];
  const q = useQuery({
    queryKey: ["rooms", h.owner],
    queryFn: () => api("hub/rooms"),
    enabled: !!(settings || key),
    refetchInterval: key ? 5000 : false,
  });
  const room = !q.error && q.data?.find((v) => v.key === key);
  const marks = Object.entries(d.prefs?.marks || {})
    .filter(([, v]) => v.server === server)
    .map(([id, v]) => ({ ...v, id }));
  if (room)
    room.entries.forEach((e, index) => {
      if (e.annotation)
        marks.push({
          at: e.annotation.at,
          end: e.annotation.end,
          kind: e.annotation.category,
          label: e.title,
          index,
          shared: true,
        });
    });
  return { marks, room, bindings, q };
}
export function Notes({ server, at, range, notes }) {
  const h = useCenter(),
    d = h.desk,
    { marks, room, bindings, q } = notes;
  const [text, change] = useState(""),
    [kind, pick] = useState("기타");
  const canEdit = room && room.role !== "view";
  async function push(entries) {
    await write(
      "rooms/" + room.owner + "/" + room.key,
      { entries, title: room.title, revision: room.revision },
      "PUT",
    );
    await q.refetch();
  }
  function add(shared) {
    const start = Math.round(range?.[0] || at),
      end = range ? Math.round(range[1]) : null,
      label = text.trim();
    h.perform(async () => {
      if (shared)
        await push([
          ...room.entries,
          { kind: "차트 주석", title: label, annotation: { at: start, end, category: kind } },
        ]);
      else if (!(await d.put("marks", newKey(), { server, at: start, end, label, kind }))) return;
      change("");
    });
  }
  return (
    <details className="hz-box">
      <summary>지점과 구간에 주석 달기 · {marks.length}</summary>
      <Pick
        label="이 서버의 공유 주석"
        items={(q.data || []).map((v) => ({
          id: v.key,
          name: v.title + (v.role === "view" ? " · 읽기" : ""),
        }))}
        value={room?.key || ""}
        set={(key) => {
          const next = { ...bindings };
          if (key) next[server] = key;
          else delete next[server];
          d.configure({ chart_rooms: next });
        }}
        empty="개인 주석만 보기"
      />
      <small>
        {q.error?.message ||
          "공유 공간에 저장하면 멤버에게 선택한 기간과 종류, 문구가 공개됩니다. 같은 공간을 각자의 서버에 연결하세요."}
      </small>
      <small>{range ? range.map(stamp).join(" ~ ") : at ? stamp(at) : "차트에서 시점을 선택하세요."}</small>
      <div className="hz-line">
        <select aria-label="주석 종류" value={kind} onChange={(e) => pick(e.target.value)}>
          {["배포", "설정", "재시작", "장애", "기타"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <input
          placeholder="작업 내용 또는 관측 결과"
          maxLength={80}
          value={text}
          onChange={(e) => change(e.target.value)}
        />
      </div>
      <div className="hz-line">
        <button disabled={(!at && !range) || !text.trim() || d.saving} onClick={() => add(false)}>
          내 주석 저장
        </button>
        {canEdit && (
          <button
            disabled={(!at && !range) || !text.trim() || room.entries.length >= 80}
            onClick={() => add(true)}
          >
            공유 공간에 저장
          </button>
        )}
      </div>
      {marks.map((m) => (
        <div className="hz-line" key={m.id || "room" + m.index}>
          <span>
            {m.shared ? "공유" : "개인"} · {stamp(m.at)}
            {m.end ? " ~ " + stamp(m.end) : ""} · {m.kind} · {m.label}
          </span>
          {(!m.shared || canEdit) && (
            <button
              onClick={async () => {
                if (m.shared) {
                  if (await askUser("이 공간에서 공유 주석을 삭제할까요?"))
                    h.perform(() => push(room.entries.filter((_, i) => i !== m.index)));
                } else d.put("marks", m.id, null);
              }}
            >
              주석 삭제
            </button>
          )}
        </div>
      ))}
    </details>
  );
}

export function Plot({ children, first, last, select, range, label }) {
  const start = useRef(null),
    [drag, preview] = useState(null);
  if (!select)
    return (
      <svg viewBox="0 0 400 90" role="img" aria-label={label}>
        {children}
      </svg>
    );
  function offset(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (((e.clientX - rect.left) * 400) / rect.width - 6) / 388));
  }
  const a = drag || range?.map((t) => (t - first) / (last - first || 1));
  return (
    <svg
      className="hz-plot"
      role="img"
      aria-label={label}
      viewBox="0 0 400 90"
      preserveAspectRatio="none"
      style={{ touchAction: "pan-y", cursor: "crosshair" }}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = offset(e);
      }}
      onPointerMove={(e) => {
        if (start.current != null) preview([start.current, offset(e)]);
      }}
      onLostPointerCapture={() => {
        start.current = null;
        preview(null);
      }}
      onPointerUp={(e) => {
        if (start.current == null) return;
        select(pickInterval(first, last, start.current, offset(e)));
        start.current = null;
        preview(null);
      }}
    >
      {children}
      {a && (
        <rect
          x={6 + Math.min(...a) * 388}
          y={2}
          width={Math.max(1, Math.abs(a[1] - a[0]) * 388)}
          height={86}
          fill="var(--blue)"
          opacity={0.24}
        />
      )}
    </svg>
  );
}
