import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { appUrl } from "../../../shared/lib/navigation";
import { api } from "../../../shared/lib/api";
import { clearDrafts } from "../../../shared/lib/draftStorage";
import { useOps } from "../../dock/center/Desk";
import { Pick } from "../../dock/panels/Shared";
import { stamp } from "../../dock/panels/logic";
import { QR } from "../../dock/tools/Life";
import "./publish.css";

export function PublicStatus() {
  const h = useCenter(),
    q = useQuery({ queryKey: ["public-status", h.owner], queryFn: () => api("hub/status-page") });
  const ops = useOps(),
    [url, show] = useState(""),
    [draft, edit] = useState(null),
    [selected, pick] = useState("");
  const data = draft || q.data || {},
    aliases = data.aliases || {},
    notice = data.notice || "";
  const choices = h.links.filter((v) => ops.data?.states?.[v.id] && !Object.hasOwn(aliases, v.id));
  const patch = (v) => edit({ ...data, ...v });
  function assign(id, value) {
    const next = { ...aliases };
    if (value === null) delete next[id];
    else next[id] = value;
    patch({ aliases: next });
  }
  async function publish(rotate) {
    if (rotate && q.data?.expires && !await askUser("기존 상태 주소를 무효화할까요?")) return;
    h.perform(async () => {
      const response = await write("status-page", { aliases, notice, days: data.days || 7, rotate }, "PUT");
      if (response.token) show(appUrl("#share=" + response.token));
      await q.refetch();
      edit(null);
    }, "상태 페이지를 갱신했습니다.");
  }
  const allowed = Object.keys(aliases).length > 0 && Object.values(aliases).every((v) => v.trim());
  return (
    <div className="dk-body">
      <small>
        승인한 별칭과 공지, 최근 7일 점검 성공률만 1분마다 공개합니다. 별칭과 공지에 내부 주소나 개인 정보가
        없는지 확인하세요.
      </small>
      {q.data?.expires && <small>{tr("만료 ·")} {stamp(q.data.expires)}</small>}
      <div className="hz-line">
        <Pick label="모니터링 중인 북마크" value={selected} set={pick} items={choices} empty="항목 선택" />
        <button
          disabled={!selected}
          onClick={() => {
            assign(selected, "");
            pick("");
          }}
        >
          공개 목록에 추가
        </button>
      </div>
      {!choices.length && !Object.keys(aliases).length && (
        <small>상태 확인을 활성화한 북마크가 있어야 합니다.</small>
      )}
      {Object.entries(aliases).map(([id, name]) => (
        <div className="hz-line" key={id}>
          <label>
            {h.links.find((l) => l.id === id)?.name || "사용 불가"} · 공개 별칭
            <input value={name} maxLength={80} onChange={(e) => assign(id, e.target.value)} />
          </label>
          <button onClick={() => assign(id, null)}>{tr("제외")}</button>
        </div>
      ))}
      <label>
        공개 공지
        <textarea maxLength={800} value={notice} onChange={(e) => patch({ notice: e.target.value })} />
      </label>
      <label>
        공개 기간 · 갱신일부터
        <input
          type="number"
          min={1}
          max={90}
          value={data.days ?? 7}
          onChange={(e) => patch({ days: +e.target.value })}
        />
        {tr("일")}
      </label>
      <div className="hz-line">
        <button disabled={!allowed || h.busy || !q.data || data.days === 0} onClick={() => publish(false)}>
          {q.data?.expires ? "현재 주소 갱신" : "상태 페이지 공개"}
        </button>
        {q.data?.expires && (
          <>
            <button disabled={!allowed || h.busy} onClick={() => publish(true)}>
              {tr("주소 교체")}
            </button>
            <button
              disabled={h.busy}
              onClick={() =>
                h.perform(async () => {
                  await write("status-page", undefined, "DELETE");
                  show("");
                  await q.refetch();
                  edit(null);
                }, "공개를 중지했습니다.")
              }
            >
              상태 공개 중지
            </button>
          </>
        )}
      </div>
      {url && (
        <>
          <label>
            공개 주소 · 지금 복사해 두세요
            <input readOnly value={url} onFocus={(e) => e.target.select()} />
          </label>
          <QR url={url} />
        </>
      )}
    </div>
  );
}
export function PublicBoard({ data }) {
  return (
    <main className="shared-page hz-public">
      <small>CatppuccinDock · 서비스 현황</small>
      <h1>최근 7일 가동률</h1>
      {data.notice && <p>{data.notice}</p>}
      <section>
        {data.items.map((v) => (
          <article key={v.name}>
            <strong>{v.name}</strong>
            <b>{v.uptime == null ? "자료 없음" : v.uptime + "%"}</b>
            {v.uptime != null && <progress max={100} value={v.uptime} />}
          </article>
        ))}
      </section>
      <small>응답이 확인된 표본 기준 · 1분마다 갱신</small>
    </main>
  );
}
import { wallKey, wallShare, leaveWall } from "../../dock/navigation/wall";
export function Wall({ data }) {
  const [index, choose] = useState(0),
    [active, set] = useState(!wallShare()),
    [error, warn] = useState("");
  useEffect(() => {
    let idle;
    const tick = setInterval(() => choose((i) => (i + 1) % data.widgets.length), 20000);
    function wake() {
      set(true);
      clearTimeout(idle);
      idle = setTimeout(() => set(false), 30000);
    }
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    idle = setTimeout(() => set(false), 30000);
    return () => {
      clearInterval(tick);
      clearTimeout(idle);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [data.widgets.length]);
  const card = data.widgets[index % data.widgets.length];
  const token = new URLSearchParams(location.hash.slice(1)).get("share");
  async function start() {
    if (
      !token ||
      !await askUser("이 브라우저에서 로그아웃하고 이 주소를 열 때마다 방문자 화면으로 시작합니다. 계속할까요?")
    )
      return;
    try {
      await api("auth/logout", { method: "POST" });
      clearDrafts();
      localStorage.setItem(wallKey(), token);
      location.replace(appUrl());
    } catch {
      warn("로그아웃과 기기 저장 공간을 확인하세요.");
    }
  }
  return (
    <main className="shared-page hz-wall">
      <small>
        {data.title} · {index + 1} / {data.widgets.length} · {stamp(data.at)}
      </small>
      <article key={index}>
        <strong>{card.name}</strong>
        <p>{card.text}</p>
      </article>
      {active && (
        <footer>
          <button onClick={() => choose((index + 1) % data.widgets.length)}>다음 카드</button>
          {token ? (
            <button onClick={start}>방문자 전용 기기로 설정</button>
          ) : (
            <button onClick={leaveWall}>방문자 화면 종료</button>
          )}
        </footer>
      )}
      {error && <small role="alert">{error}</small>}
    </main>
  );
}
