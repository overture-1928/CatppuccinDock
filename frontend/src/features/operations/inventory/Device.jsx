import {tr} from "../../../shared/lib/locale.js";
import {ResumeButton} from "../release/Checkpoint"
import {Recent} from "../release/Branch"
import { useEffect, useState } from "react";
import { useCenter } from "../../dock/center/useHub";
import { apps } from "../../apps/catalog";
import { countPair, compactMenus } from "./device";
import { Pick } from "../../dock/panels/Shared";
import { Leaf, Layers } from "lucide-react";

export function DeviceSettings() {
  const { local } = useCenter(),
    { value: v, change } = local;
  return (
    <div className="dk-body">
      <small>
        이 브라우저와 계정에만 적용합니다. 절전 중에는 위젯·북마크의 자동 갱신을 줄이고 배경 효과를 멈춥니다.
        서버의 상태 감시는 계속됩니다.
      </small>
      <Pick
        value={v.power || "off"}
        set={(power) => change({ power })}
        label="절전 모드"
        items={[
          { id: "off", name: "사용 안 함" },
          { id: "auto", name: "자동" },
          { id: "always", name: "항상 절전" },
        ]}
      />
      {v.power === "auto" && (
        <>
          <Pick
            label="입력이 없을 때"
            items={[1, 5, 10, 20, 30, 60].map((n) => ({ id: n, name: n + "분 후" }))}
            value={v.minutes || 10}
            set={(n) => change({ minutes: +n })}
          />
          <label>
            충전 중이 아닐 때 배터리 {v.low || 20}% 이하
            <input
              type="range"
              min={5}
              max={50}
              step={5}
              value={v.low || 20}
              onChange={(e) => change({ low: +e.target.value })}
            />
          </label>
          <small>
            {local.charge != null
              ? "현재 " + local.charge + "%"
              : "이 기기에서 배터리 정보를 제공하지 않으면 창과 입력 상태만 확인합니다."}
          </small>
        </>
      )}
      <label className="hz-line">
        <input type="checkbox" checked={!!v.simple} onChange={(e) => change({ simple: e.target.checked })} />
        자주 쓰는 독 센터 메뉴만 먼저 보기
      </label>
      <label className="hz-line">
        <input type="checkbox" checked={!!v.learn} onChange={(e) => change({ learn: e.target.checked })} />
        자주 함께 여는 앱 조합 제안
      </label>
      <button onClick={() => change({ usage: {}, keep: [], pairs: {}, last: null, at: null })}>
        이 기기의 사용 횟수 초기화
      </button>
    </div>
  );
}
export function useCompactMenu(h, options) {
  const { value: v, change } = h.local,
    [all, expand] = useState(false);
  const compact = compactMenus(options, v);
  const [again, offer] = useState("");
  useEffect(() => {
    if (!v.simple || !options.includes(h.panel)) return;
    if (!compact.includes(h.panel)) offer(h.panel);
    change({ usage: { ...v.usage, [h.panel]: (v.usage?.[h.panel] || 0) + 1 } });
  }, [h.panel, v.simple]);
  return {
    menus: all ? options : compactMenus(options, v, h.panel),
    extra: v.simple && (
      <button aria-pressed={all} onClick={() => expand(!all)}>
        {all ? "자주 쓰는 메뉴" : "전체 메뉴"}
      </button>
    ),
    hint: v.simple && again === h.panel && (
      <div className="hz-line hz-refine">
        <span>{again} 메뉴를 계속 표시할까요?</span>
        <button
          onClick={() => {
            change({ keep: [...new Set([...(v.keep || []), again])] });
            offer("");
          }}
        >
          계속 표시
        </button>
        <button onClick={() => offer("")}>이번만</button>
      </div>
    ),
  };
}
const title = (id) => apps.find((a) => a.id === id)?.name || id;
function suggestions(v) {
  return Object.entries(v.pairs || {})
    .filter(
      ([key, n]) =>
        n >= 3 &&
        !v.modes?.some((m) => m.key === key) &&
        !v.ignore?.includes(key) &&
        key.split("/").every((id) => apps.some((a) => a.id === id)),
    )
    .slice(0, 4);
}
export function SmartButton() {
  const h = useCenter(),
    { value: v, change } = h.local;
  const app = h.board.view === "today" ? "calendar" : h.board.target;
  useEffect(() => {
    if (v.learn && !h.forge.masked && apps.some((a) => a.id === app)) change(countPair(v, app, Date.now()));
  }, [app, v.learn]);
  const mode = v.modes?.find((m) => m.key === v.active),
    other = mode?.key.split("/").find((id) => id !== app);
  function jump(section, panel = "세션") {
    h.forge.setJump({ section, panel });
    h.setPanel(panel);
  }
  return (
    <>
      <Recent/><ResumeButton/>
      {h.local.paused && (
        <button
          title={"절전 중 · " + (h.local.reason || "항상 절전")}
          className="statusbar-widget"
          aria-label="절전 설정"
          onClick={() => jump("이 기기의 절전과 간단 모드", "배치")}
        >
          <Leaf size={14} />
        </button>
      )}
      {!h.forge.masked && (mode || v.modes?.length > 0 || (v.learn && suggestions(v).length > 0)) && (
        <button className="statusbar-widget" title={tr("스마트 독 모드")} onClick={() => jump("스마트 독 모드")}>
          <Layers size={14} />
          {mode?.name || "모드"}
        </button>
      )}
      {other && !h.forge.masked && (
        <button className="statusbar-widget" onClick={() => h.openTool(other)}>
          {title(other)}
        </button>
      )}
    </>
  );
}
export function Modes() {
  const h = useCenter(),
    { value: v, change } = h.local,
    [name, edit] = useState(""),
    [session, select] = useState("");
  const modes = v.modes || [],
    sessions = h.settings.sessions || [];
  const [err, warn] = useState("");
  async function activate(m) {
    const s = sessions.find((r) => r.name === m.session);
    if (m.session && !s) {
      warn("연결된 세션을 찾을 수 없습니다.");
      return;
    }
    if (s) {
      const { query, update } = h.board.bookmarks;
      if (
        !query.data ||
        !(await h.perform(() => update.mutateAsync({ tiles: s.tiles, revision: query.data.revision })))
      )
        return;
      h.restoreSession(s);
    }
    change({ active: m.key });
    h.setPanel("");
    h.openTool(m.key.split("/")[0]);
  }
  return (
    <div className="dk-body">
      <label className="hz-line">
        <input type="checkbox" checked={!!v.learn} onChange={(e) => change({ learn: e.target.checked })} />
        함께 여는 앱 제안 받기
      </label>
      <small>
        20분 안에 이어 연 앱 쌍이 3회 이상 반복되면 제안합니다. 수락한 모드에서만 상단바에 두 앱 전환 버튼이
        생깁니다.
      </small>
      {v.learn && suggestions(v).length > 0 && (
        <>
          <label>
            모드 이름
            <input
              value={name}
              maxLength={20}
              onChange={(e) => edit(e.target.value)}
              placeholder="예) 개발"
            />
          </label>
          <Pick
            label="시작할 때 복원할 배치"
            items={sessions.map((s) => ({ name: s.name, id: s.name }))}
            value={session}
            set={select}
            empty="현재 배치 유지"
          />
          {suggestions(v).map(([key, n]) => (
            <div key={key} className="hz-line">
              <span>
                {key.split("/").map(title).join(" + ")} · {n}{tr("회")}
              </span>
              <button
                disabled={!name.trim() || modes.length >= 12}
                onClick={() => {
                  change({ modes: [...modes, { key, name: name.trim(), session }] });
                  edit("");
                }}
              >
                모드 저장
              </button>
              <button onClick={() => change({ ignore: [...(v.ignore || []), key] })}>제안 숨기기</button>
            </div>
          ))}
        </>
      )}
      {modes.map((m) => (
        <div key={m.key} className="hz-line">
          <span>
            {m.name} · {m.key.split("/").map(title).join(" + ")} {m.session}
          </span>
          <button onClick={() => (v.active === m.key ? change({ active: "" }) : activate(m))}>
            {v.active === m.key ? "종료" : "시작"}
          </button>
          <button onClick={() => change({ modes: modes.filter((x) => x.key !== m.key) })}>{tr("삭제")}</button>
        </div>
      ))}
      {err && <small>{err}</small>}
    </div>
  );
}
