import {accountFetch} from "../../../shared/lib/accountRequests.js";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { Multi } from "../../dock/appearance/Customize";
import { useCenter, write } from "../../dock/center/useHub";
import { apps } from "../../apps/catalog";
import { appUrl } from "../../../shared/lib/navigation";

const names = new Map(apps.map((a) => ["app:" + a.id, a.name]));
export const blankChoice = { apps: [], projects: [], custom: [], files: false };
export function hasChoice(c) {
  return !!(c.apps.length + c.projects.length + c.custom.length);
}
const size = (n) => Math.ceil(n / 1024).toLocaleString(displayLocale()) + " KiB";
export function Sources({ value, set }) {
  const h = useCenter();
  const items = [
    ["projects", "프로젝트", (h.extra.projects || []).map((p) => ({ id: p.name, name: p.name }))],
    ["apps", "기본 앱", apps.filter((a) => !a.local)],
    ["custom", "내 앱", h.forge.desk?.apps || []],
  ];
  return items
    .filter(([, , list]) => list.length)
    .map(([key, name, list]) => (
      <details className="hz-box" key={key}>
        <summary>
          {name} 선택 · {value[key].length}{tr("개")}
        </summary>
        <Multi items={list} value={value[key]} set={(v) => set({ ...value, [key]: v })} />
      </details>
    ));
}
export function Info({ data }) {
  return (
    <div className="hz-box">
      <strong>
        {tr("자료")} {Object.keys(data.rows).length}건 · 첨부 {Object.keys(data.attachments).length}개 · 약{" "}
        {size(data.bytes)}
      </strong>
      {Object.entries(data.sections).map(([id, s]) => (
        <small key={id}>
          {names.get(id) || s.name} · {s.refs.length}{tr("건")}
        </small>
      ))}
      <b>참조 확인 · {data.warnings.length}{tr("건")}</b>
      {data.warnings.map((w, i) => (
        <small key={i}>{w}</small>
      ))}
    </div>
  );
}
export async function travel(choice) {
  if (!hasChoice(choice)) return null;
  const data = await write("collection/inspect", choice);
  const copies = Object.entries(data.sections).map(([id, s]) => {
    const records = s.refs.map((ref) => ({ ref, ...data.rows[ref] }));
    return {
      id,
      name: names.get(id) || s.name,
      records,
      bytes: new TextEncoder().encode(JSON.stringify(records)).length,
      at: data.at,
    };
  });
  return copies;
}
export function Collection() {
  const h = useCenter(),
    [choice, set] = useState(blankChoice),
    [preview, show] = useState(null);
  function change(next) {
    show(null);
    set(next);
  }
  async function download() {
    const response = await accountFetch(appUrl("api/hub/collection/export"), {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CatppuccinDock": "1" },
      body: JSON.stringify(choice),
    });
    if (!response.ok) throw Error("자료를 다시 검사한 후 내보내세요.");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await response.blob());
    a.download = "dock-" + new Date().toISOString().slice(0, 10) + ".zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  return (
    <div className="dk-body">
      <small>
        압축을 풀고 index.html을 열면 목차와 본문을 볼 수 있습니다. 문서·표·일정은 Markdown, CSV, iCalendar로,
        ID와 연결 정보는 manifest.json과 relations.csv로 보관합니다.
      </small>
      <Sources value={choice} set={change} />
      <label>
        <input
          type="checkbox"
          checked={choice.files}
          onChange={(e) => change({ ...choice, files: e.target.checked })}
        />
        연결된 첨부 원본 포함
      </label>
      <button
        disabled={h.busy || !hasChoice(choice)}
        onClick={() => h.perform(async () => show(await write("collection/inspect", choice)), "")}
      >
        자료와 참조 검사
      </button>
      {preview && (
        <>
          <Info data={preview} />
          <small>
            선택한 문서의 이전 버전과 표의 숨긴 필드도 포함됩니다. 내보낸 파일은 암호화되지 않습니다.
          </small>
          <button disabled={h.busy} onClick={() => h.perform(download, "")}>
            {preview.warnings.length ? "누락을 남기고 ZIP 저장" : "자료집 ZIP 저장"}
          </button>
        </>
      )}
      <button onClick={() => h.setPanel("전송")}>암호화 사본 설정으로 이동 · 오프라인 북마크와 메모</button>
    </div>
  );
}
