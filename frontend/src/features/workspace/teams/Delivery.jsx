import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { Pick } from "../../dock/panels/Shared";
import { stamp } from "../../dock/panels/logic";

const names = { ntfy: "ntfy", telegram: "Telegram", discord: "Discord", browser: "브라우저 푸시" };
export function Delivery() {
  const h = useCenter(),
    d = h.desk,
    u = d.prefs.utility;
  const channels = useQuery({ queryKey: ["delivery-targets", h.owner], queryFn: () => api("hub/channels") });
  const q = useQuery({
    queryKey: ["delivery", h.owner],
    queryFn: () => api("hub/delivery"),
    refetchInterval: 20000,
  });
  const [search, filter] = useState(""),
    [pending, only] = useState(false),
    [count, more] = useState(12);
  const connected = Object.keys(names).filter((k) =>
    k === "discord" ? h.discord : channels.data?.connected.includes(k),
  );
  const values = (numbers, current) =>
    [...new Set([...numbers, current])].filter(Boolean).map((id) => ({ id, name: id + "초" }));
  const rows = (q.data || []).filter(
    (r) =>
      (!pending || r.pending?.length) &&
      [r.title, ...r.steps.map((s) => s[1]), r.seen ? "읽음" : ""]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <div className="hz-box">
      <strong>{tr("열린 창 알림")}</strong>
      <Pick
        label="다른 기기에서도 알릴 때까지"
        empty="모든 기기에서 바로 알림"
        value={u.primary_delay || ""}
        set={(v) => d.configure({ primary_delay: +v })}
        items={values([15, 30, 60, 120, 300, 600, 900], u.primary_delay)}
      />
      <small>
        방금 조작한 기기에 먼저 알립니다. 읽지 않으면 지정한 시간 뒤 다른 창에도 표시합니다. 앱이 열려 있을
        때만 동작합니다.
      </small>
      <button
        disabled={h.busy}
        onClick={async () => {
          if (
            !h.extra.localNotify &&
            (!("Notification" in window) || (await Notification.requestPermission()) !== "granted")
          )
            return h.perform(() => {
              throw Error("브라우저 알림 권한을 확인하세요.");
            });
          await h.saveExtra({ localNotify: !h.extra.localNotify });
        }}
      >
        {tr("열린 창 알림")} {h.extra.localNotify ? "끄기" : "켜기"}
      </button>
      <strong>전송 실패 시 대체할 채널</strong>
      <small>
        자동화에서 채널을 두 개 이상 연결하세요. 전송 실패가 확인된 경우에만 한 번 더 보냅니다. 브라우저
        푸시에는 본문이 없으며 다른 채널에는 알림 내용이 전달됩니다.
      </small>
      {Object.keys(names)
        .filter((k) => connected.includes(k) || u.failover[k])
        .map((k) => (
          <Pick
            key={k}
            label={names[k] + " 실패 시"}
            value={u.failover[k] || ""}
            empty="재시도 안 함"
            items={[...new Set([...connected, u.failover[k]])]
              .filter((id) => id && id !== k)
              .map((id) => ({ id, name: names[id] + (connected.includes(id) ? "" : " · 연결 끊김") }))}
            set={(v) => {
              const failover = { ...u.failover };
              if (v) failover[k] = v;
              else delete failover[k];
              d.configure({ failover });
            }}
          />
        ))}
      <Pick
        label="재시도 대기 시간"
        value={u.retry_delay}
        set={(v) => d.configure({ retry_delay: +v })}
        items={values([10, 30, 60, 180, 300, 900, 1800, 3600], u.retry_delay)}
      />
      {channels.isError && <small role="alert">연결 목록을 불러오지 못했습니다.</small>}
      <strong>최근 알림 경로</strong>
      <input
        type="search"
        aria-label="알림 경로 검색"
        placeholder="메시지, 채널 또는 진행 단계 검색"
        value={search}
        onChange={(e) => filter(e.target.value)}
      />
      <label>
        <input type="checkbox" checked={pending} onChange={(e) => only(e.target.checked)} />
        재시도 대기만 보기
      </label>
      <button disabled={q.isFetching} onClick={() => q.refetch()}>
        경로 새로고침
      </button>
      {q.isError ? (
        <small role="alert">알림 경로를 불러오지 못했습니다.</small>
      ) : (
        !rows.length && <small>{q.isPending ? "불러오는 중" : "표시할 알림이 없습니다."}</small>
      )}
      {rows.slice(0, count).map((r) => (
        <div className="hz-box" key={r.id}>
          <b>{r.title}</b>
          <small>
            {[...r.steps]
              .sort((a, b) => a[0] - b[0])
              .map(([at, name]) => stamp(at) + " " + name)
              .join(" → ")}
            {r.seen ? " → 읽음" : r.seen === false ? " · 미확인" : ""}
          </small>
          {r.pending?.map((j) => (
            <button
              key={j.id}
              disabled={h.busy}
              onClick={() =>
                h.perform(async () => {
                  await write("delivery/cancel/" + j.id, {});
                  await q.refetch();
                })
              }
            >
              {stamp(j.due)} 재시도 취소
            </button>
          ))}
        </div>
      ))}
      {rows.length > count && <button onClick={() => more(count + 20)}>경로 더 보기</button>}
    </div>
  );
}
