import {DateField} from "../../../shared/ui/DateField";
import { useState } from "react";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { apps } from "../../apps/catalog";
import { useCenter } from "../center/useHub";
import { newKey } from "../../studio/core";
import { Select, useData } from "./Tools";
import { QueryState } from "../center/Bridge";
import { change } from "./state";
import { useQueryClient, useQuery } from "@tanstack/react-query";

export function QR({ url }) {
  const [code, set] = useState(),
    h = useCenter();
  return (
    <div className="pd-stack">
      <button
        type="button"
        disabled={!url}
        onClick={() => h.perform(async () => set({ url, ...(await change("/qr", { url })) }), "")}
      >
        QR 코드 만들기
      </button>
      {code && code.url === url && (
        <img alt="기기에서 열기 QR" width="230" style={{ maxWidth: "100%" }} src={code.image} />
      )}
    </div>
  );
}
export function Send() {
  const h = useCenter(),
    [id, set] = useState(""),
    items = [
      ...h.page.tabs.map((t) => ({
        id: "tab" + t.id,
        name: "탭 · " + t.name,
        url: appUrl("?dockTab=" + encodeURIComponent(t.id)),
      })),
      ...apps.map((t) => ({
        id: "app" + t.id,
        name: "앱 · " + t.name,
        url: appUrl("?app=" + encodeURIComponent(t.id)),
      })),
      ...h.links.filter((l) => !l.managed).map((l) => ({ ...l, name: "북마크 · " + l.name })),
    ];
  const url = items.find((i) => i.id === id)?.url;
  return (
    <>
      <Select label="다른 기기에서 열기" items={items} value={id} set={set} empty="탭 · 앱 · 북마크 선택" />
      <small>앱과 탭은 같은 계정으로 로그인해야 합니다. 북마크 주소 전체가 코드에 포함됩니다.</small>
      <span>{url}</span>
      <QR url={url} />
    </>
  );
}
export function Reverse() {
  const h = useCenter(),
    cache = useQueryClient(),
    [text, type] = useState(""),
    [end, date] = useState(h.date),
    [hour, time] = useState("10:00"),
    [week, set] = useState(true),
    [gap, every] = useState(1);
  const ds = text
    .split("\n")
    .map((v) => v.trim())
    .filter(Boolean);
  const rows = [];
  if (end && hour && ds.length <= 60) {
    let n = Date.parse(end + "T00:00:00Z");
    for (const title of ds.reverse()) {
      while (week && [0, 6].includes(new Date(n).getUTCDay())) n -= 86400000;
      rows.unshift({
        title,
        day: new Date(n).toISOString().slice(0, 10),
        time: hour,
        minutes: 60,
        repeat: "한 번",
      });
      n -= gap * 86400000;
    }
  }
  async function submit() {
    const doc = await api("workspace/calendar");
    const next = rows.filter(
      (v) => !doc.records.some((x) => x.title === v.title && x.day === v.day && x.time === v.time),
    );
    if (!next.length) throw Error("이미 등록된 일정입니다.");
    const updated = await api("workspace/calendar", {
      method: "PUT",
      body: JSON.stringify({
        revision: doc.revision,
        records: [...doc.records, ...next.map((v) => ({ ...v, id: newKey() }))],
      }),
    });
    cache.setQueryData(["workspace", h.owner, "calendar"], updated);
    cache.invalidateQueries({ queryKey: ["orbit", h.owner, "calendar"] });
    type("");
  }
  return (
    <>
      <label>
        작업 순서 · 한 줄에 하나, 최대 60개
        <textarea
          rows={4}
          value={text}
          placeholder={"조사\n구현\n최종 검토"}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <div className="pd-row">
        <label>
          마감일
          <DateField type="date" value={end} onChange={(e) => date(e.target.value)} />
        </label>
        <label>
          시작 시간
          <DateField type="time" value={hour} onChange={(e) => time(e.target.value)} />
        </label>
        <label>
          간격 (일)
          <input
            type="number"
            value={gap}
            min={1}
            max={365}
            onChange={(e) => every(Math.min(365, Math.max(1, Math.floor(+e.target.value))))}
          />
        </label>
      </div>
      <label className="pd-check">
        <input type="checkbox" checked={week} onChange={(e) => set(e.target.checked)} />
        주말을 앞 영업일로 옮기기
      </label>
      {rows.map((r) => (
        <small key={r.day}>
          {r.day} · {r.time} {r.title}
        </small>
      ))}
      <button disabled={!rows.length} onClick={() => h.perform(submit, "캘린더에 추가했습니다.")}>
        캘린더에 1시간씩 추가
      </button>
    </>
  );
}
export function Timeline() {
  const h = useCenter(),
    [key, set] = useState("wiki"),
    [id, pick] = useState("");
  const note = h.widgets.find((w) => w.id === key),
    kind = note ? "widget" : "app";
  const q = useData("studio/versions/" + kind + "/" + key);
  const doc = useQuery({
    queryKey: ["workspace", h.owner, key],
    queryFn: () => api("workspace/" + key),
    enabled: !note,
  });
  const groups = [
    { id: "wiki", name: "개인 위키" },
    { id: "journal", name: "하루 일기" },
    { id: "meetings", name: "회의록" },
    ...h.widgets
      .filter((w) => w.widget_type === "personal.note")
      .map((w) => ({ id: w.id, name: "메모 · " + w.name })),
  ];
  const list = doc.data?.records || [];
  const selected = list.find((r) => r.id === id) || list[0];
  const rows = [{ data: note || list, at: 0 }, ...(q.data?.items || [])]
    .map((v) => ({ at: v.at, row: note ? v.data : v.data.find((r) => r.id === selected?.id) }))
    .filter((v) => v.row);
  const body = (v) => v?.config?.text ?? v?.body ?? JSON.stringify(v || {});
  return (
    <>
      <Select
        label="자료 종류"
        items={groups}
        value={key}
        set={(v) => {
          set(v);
          pick("");
        }}
      />
      {!note && (
        <Select
          label="문서"
          items={list.map((v) => ({ id: v.id, name: v.title }))}
          value={selected?.id}
          set={pick}
          empty={!list.length ? "저장된 문서 없음" : undefined}
        />
      )}
      <QueryState query={q} />
      {rows.map(({ row, at }, i) => {
        const before = body(rows[i + 1]?.row).split("\n"),
          now = body(row).split("\n");
        return (
          <details key={at}>
            <summary>
              {at ? new Date(at * 1000).toLocaleString() : "현재"} · {row.title}
            </summary>
            <pre>{body(row)}</pre>
            {rows[i + 1] && (
              <>
                <pre className="pd-bad">
                  {before
                    .filter((x) => !now.includes(x))
                    .map((x) => "− " + x)
                    .join("\n")}
                </pre>
                <output>
                  {now
                    .filter((x) => !before.includes(x))
                    .map((x) => "+ " + x)
                    .join("\n")}
                </output>
              </>
            )}
          </details>
        );
      })}
      <button
        onClick={() => {
          h.viewVersion(kind + "/" + key);
          h.setPanel("배치");
        }}
      >
        버전 복원 열기
      </button>
    </>
  );
}
