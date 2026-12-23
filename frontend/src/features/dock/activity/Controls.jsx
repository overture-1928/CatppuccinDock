import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import {Visibility} from "../../workspace/teams/Permissions"
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../center/useHub";
import { appName } from "../center/Bridge";
import { menus } from "../../studio/Desk";
import { apps } from "../../apps/catalog";
import { api } from "../../../shared/lib/api";
import { Pick } from "../panels/Shared";
export function Quiet() {
  const { desk: d } = useCenter(),
    [rule, set] = useState(d.prefs.utility.quiet);
  const check = (key, title) => (
    <label>
      <input
        type="checkbox"
        checked={rule[key]}
        onChange={(e) => set({ ...rule, [key]: e.target.checked })}
      />
      {title}
    </label>
  );
  return (
    <>
      {check("enabled", "알림 시간 정책 사용")}
      <div className="or-pair">
        {["start", "end"].map((key, i) => (
          <label key={key}>
            {i ? "전송 재개" : "보류 시작"}
            <DateField type="time" value={rule[key]} onChange={(e) => set({ ...rule, [key]: e.target.value })} />
          </label>
        ))}
      </div>
      <Pick
        label="그 외 시간"
        value={rule.batch}
        set={(v) => set({ ...rule, batch: +v })}
        items={[0, 15, 30, 60, 180].map((id) => ({ id, name: id ? id + "분마다 모아 보내기" : "즉시 전송" }))}
      />
      {check("important", "장애와 경고는 즉시 받기")}
      {check("channels", "연결한 외부 알림 채널에도 적용")}
      <small>
        {d.prefs.zone} 기준 · 시작과 끝이 같으면 시간 보류 없이 묶음만 적용합니다. 기존 대기 알림은 예약한
        시각에 전송됩니다.
      </small>
      <button
        disabled={
          d.saving ||
          !rule.start ||
          !rule.end ||
          JSON.stringify(rule) === JSON.stringify(d.prefs.utility.quiet)
        }
        onClick={() => d.configure({ quiet: rule })}
      >
        알림 정책 저장
      </button>
    </>
  );
}
const labels = { app: "기본 앱", custom: "내 앱", widget: "위젯 상세", page: "독 센터", flow: "자동화 실행" };
export function Keys() {
  const h = useCenter(),
    d = h.desk,
    [action, choose] = useState("app"),
    [target, pick] = useState(""),
    [chord, key] = useState("Alt+Digit1");
  const sets = {
      app: apps,
      custom: h.forge.desk?.apps || [],
      widget: h.widgets,
      page: menus.map((id) => ({ id, name: id })),
      flow: h.forge.graphs.data?.graphs || [],
    },
    list = d.prefs.utility.hotkeys;
  const taken = (s) => h.extra.inputs?.some((v) => v.trigger === s);
  const conflict = taken(chord) || list.some((v) => v.chord === chord);
  const pretty = (s) => s.replace("Digit", "").replace("Key", "");
  const save = (hotkeys) => d.configure({ hotkeys });
  return (
    <>
      <div className="or-pair">
        <Pick
          label={tr("동작")}
          items={Object.entries(labels).map(([id, name]) => ({ id, name }))}
          value={action}
          set={(v) => {
            choose(v);
            pick("");
          }}
        />
        <Pick label="대상" value={target} items={sets[action]} empty="선택" set={pick} />
      </div>
      <Pick
        label="단축키"
        value={chord}
        set={key}
        items={["Alt+", "Alt+Shift+"].flatMap((prefix) =>
          Array.from("1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ", (c) => {
            const id = prefix + (/\d/.test(c) ? "Digit" : "Key") + c;
            return { id, name: pretty(id) };
          }),
        )}
      />
      <small>
        {conflict
          ? "이미 지정된 조합입니다."
          : "입력, 편집, 화면 보호 중에는 실행되지 않습니다. 브라우저가 사용하는 조합은 피하세요."}
      </small>
      <button
        disabled={!target || conflict || d.saving || list.length >= 20}
        onClick={() => save([...list, { action, target, chord }])}
      >
        단축키 추가
      </button>
      {list.map((b) => {
        const item = sets[b.action].find((x) => x.id === b.target);
        return (
          <div className="pu-row" key={b.chord}>
            <kbd>{pretty(b.chord)}</kbd>
            <span>
              {labels[b.action]} · {item?.name || item?.title || "삭제됨"}{" "}
              {taken(b.chord) && "기존 입력 설정과 충돌"}
            </span>
            <button disabled={d.saving} onClick={() => save(list.filter((v) => v !== b))}>
              {tr("삭제")}
            </button>
          </div>
        );
      })}
    </>
  );
}
const date = (value) => new Date(value * 1000).toLocaleString("ko");
function useReport(h, path = "insights") {
  return useQuery({
    queryKey: ["pulse", h.owner, path],
    queryFn: () => api("hub/pulse/" + path),
    refetchOnMount: "always",
  });
}
function State({ q }) {
  return (
    <div className="pu-row">
      <small>
        {q.isFetching ? "불러오는 중…" : q.error?.message || "최근 확인 · " + date(q.dataUpdatedAt / 1000)}
      </small>
      <button onClick={() => q.refetch()} disabled={q.isFetching}>
        {tr("새로고침")}
      </button>
    </div>
  );
}
export function Access() {
  const h = useCenter(),
    q = useReport(h, "access"),
    [text, filter] = useState("");
  const kind = { app: "내 앱", room: "공유 공간과 문서", dashboard: "공개 대시보드" };
  return (
    <>
      <State q={q} />
      <Visibility/>
      <input placeholder="이름 또는 사용자 검색" value={text} onChange={(e) => filter(e.target.value)} />
      {q.data?.length === 0 && <small>직접 공유 중인 항목이 없습니다.</small>}
      {q.data
        ?.filter((v) => (v.name + v.who).toLowerCase().includes(text.toLowerCase()))
        .map((v) => (
          <div className="pu-row" key={[v.kind, v.key, v.who].join("/")}>
            <div>
              <strong>{v.name}</strong>
              <small>
                {kind[v.kind]} · {v.who} · {v.mode === "edit" ? "편집" : "열람"}{" "}
                {v.until && date(v.until) + "까지"}
              </small>
            </div>
            <button
              onClick={async () =>
                await askUser(v.name + " · " + v.who + "의 접근을 해제할까요?") &&
                h.perform(async () => {
                  try {
                    await write("pulse/access", v);
                  } finally {
                    await q.refetch();
                  }
                })
              }
            >
              권한 회수
            </button>
          </div>
        ))}
    </>
  );
}
function bytes(n) {
  return Math.abs(n) < 1024 ? n + " B" : (n / 1024).toFixed(1) + " KB";
}
export function Storage() {
  const h = useCenter(),
    q = useReport(h),
    [sort, order] = useState("bytes"),
    apps = [...(q.data?.apps || [])].sort((a, b) => b[sort] - a[sort]);
  return (
    <>
      <State q={q} />
      <strong>앱 문서 합계 {bytes(apps.reduce((n, v) => n + v.bytes, 0))}</strong>
      <Pick
        label="높은 순"
        value={sort}
        set={order}
        items={[
          { id: "bytes", name: "문서 용량" },
          { id: "change", name: "30일 순증가" },
          { id: "visits", name: "30일 사용 횟수" },
        ]}
      />
      <small>
        첨부파일을 제외한 JSON 크기입니다. 사용 횟수는 사용 기록을 켠 기간에 집계합니다. 증감은 최근 30일 중
        마지막 1,000회 변경 기준입니다.
      </small>
      {apps.map((a) => (
        <div className="pu-row" key={a.app}>
          <div>
            <strong>
              {appName(a.app)} · {a.count}{tr("건")}
            </strong>
            <small>
              {bytes(a.bytes)} · {a.change > 0 ? "+" : ""}
              {bytes(a.change)} · {a.visits}{tr("회")} {a.recent ? " · 최근 " + date(a.recent) : ""}
            </small>
          </div>
          <button
            onClick={() => {
              h.setPanel("");
              h.openTool(a.app);
            }}
          >
            {tr("열기")}
          </button>
        </div>
      ))}
    </>
  );
}
export function Log() {
  const h = useCenter(),
    q = useReport(h),
    [kind, set] = useState(""),
    [text, filter] = useState(""),
    [limit, more] = useState(20);
  const list = q.data?.log || [],
    rows = list.filter(
      (r) =>
        (!kind || r.kind === kind) &&
        (r.title + r.detail + r.action + (r.kind === "앱" ? appName(r.title) : ""))
          .toLowerCase()
          .includes(text.toLowerCase()),
    );
  return (
    <>
      <State q={q} />
      <div className="or-pair">
        <Pick
          label="종류"
          empty="전체"
          items={[...new Set(list.map((v) => v.kind))].map((id) => ({ id, name: id }))}
          value={kind}
          set={set}
        />
        <label>
          {tr("검색")}
          <input value={text} onChange={(e) => filter(e.target.value)} />
        </label>
      </div>
      <small>30일 동안 최근 500건 · 본문과 주소는 이력에 저장하지 않습니다.</small>
      {!rows.length && <small>해당하는 변경이 없습니다.</small>}
      {rows.slice(0, limit).map((v, i) => (
        <div className="pu-card" key={i}>
          <small>
            {date(v.at)} · {v.kind} {v.action}
          </small>
          <strong>{v.kind === "앱" ? appName(v.title) : v.title}</strong>
          <small>
            {v.detail} {v.before != null && bytes(v.before) + " → " + bytes(v.after)}
          </small>
        </div>
      ))}
      {limit < rows.length && <button onClick={() => more(limit + 20)}>{tr("더 보기")}</button>}
      <button
        disabled={!list.length}
        onClick={async () =>
          await askUser("전체 변경 이력을 지울까요? 용량 증감 집계도 초기화됩니다.") &&
          h.perform(async () => {
            await write("pulse/changes", undefined, "DELETE");
            await q.refetch();
          })
        }
      >
        전체 이력 지우기
      </button>
    </>
  );
}
