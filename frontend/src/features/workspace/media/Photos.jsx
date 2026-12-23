import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { useGo } from "../../dock/center/Bridge";
import { useState } from "react";
import { useCenter } from "../../dock/center/useHub";
import { files } from "../../studio/lab/vault";
import { metadata } from "./exif";
import { Pick } from "../../dock/panels/Shared";
import { useDocument } from "../../operations/services/Services";
import { localStamp } from "../../dock/panels/logic";
export function Photos({ pictures, open, query, Thumb }) {
  const [visible, set] = useState(false);
  if (!pictures.length) return null;
  return (
    <details onToggle={(e) => set(e.currentTarget.open)} className="hz-box">
      <summary>촬영 순서와 현장 기록 · 사진 {pictures.length}장</summary>
      {visible && <History pictures={pictures} query={query} open={open} Thumb={Thumb} />}
    </details>
  );
}
function History({ pictures, query, open, Thumb }) {
  const go = useGo(),
    h = useCenter(),
    [selection, pick] = useState([]),
    [gps, locate] = useState(false),
    [project, filter] = useState("");
  const trips = useDocument("travel"),
    calendar = useDocument("calendar");
  const options = (h.extra.projects || []).map((p) => ({ id: p.name, name: p.name }));
  const list = pictures
    .filter((v) => v.capture && (!project || v.capture.project === project))
    .sort((a, b) => a.capture.at.localeCompare(b.capture.at));
  function save(v, patch) {
    h.perform(async () => {
      await files(h.owner, "put", { ...v, capture: patch ? { ...v.capture, ...patch } : null });
      await query.refetch();
    });
  }
  function parse() {
    h.perform(async () => {
      for (const v of pictures.filter((v) => selection.includes(v.id))) {
        const data = metadata(await v.file.slice(0, 1024 * 1024).arrayBuffer(), gps);
        const capture = {
          at: data.at || localStamp(v.file.lastModified || v.at),
          source: data.at ? "촬영 시각" : "파일 시각 · 확인 필요",
          coords: data.coords || "",
          project,
          link: "",
        };
        await files(h.owner, "put", { ...v, capture });
      }
      await query.refetch();
      pick([]);
    });
  }
  return (
    <>
      <small>
        이 기기에서 JPEG의 촬영 날짜를 읽습니다. 정보가 없으면 파일 시각을 사용합니다. 원본은 수정되지 않으며
        위치를 제외해도 원본에 기록된 위치는 남습니다.
      </small>
      <Pick
        label="프로젝트 선택"
        items={options}
        value={project}
        set={filter}
        empty="전체 · 새 사진은 미분류"
      />
      <label>
        <input type="checkbox" checked={gps} onChange={(e) => locate(e.target.checked)} />
        위치 좌표도 기록
      </label>
      <div className="fg-scroll">
        {pictures.map((v) => (
          <label key={v.id}>
            <input
              type="checkbox"
              checked={selection.includes(v.id)}
              onChange={(e) =>
                pick(e.target.checked ? [...selection, v.id] : selection.filter((id) => id !== v.id))
              }
            />
            {v.name}
            {v.capture ? " · 재등록 시 연결 초기화" : ""}
          </label>
        ))}
      </div>
      <button disabled={!selection.length || h.busy} onClick={parse}>
        선택 사진으로 기록 만들기
      </button>
      {list.map((v, i) => {
        const c = v.capture,
          day = c.at.slice(0, 10);
        const rows = [
          ...calendar.records
            .filter((r) => r.day === day)
            .map((r) => ({ id: "calendar:" + r.id, name: "일정 · " + r.time + " " + r.title })),
          ...trips.records
            .filter((r) => r.day === day)
            .map((r) => ({ id: "travel:" + r.id, name: "여행 · " + r.trip + " · " + r.title })),
        ];
        const dest = rows.find((r) => r.id === c.link);
        return (
          <div key={v.id} className="hz-box">
            {list[i - 1]?.capture.at.slice(0, 10) !== day && <b>{day}</b>}
            <div className="hz-line">
              <Thumb item={v} open={open} />
              <div>
                <small>{c.source}</small>
                <label>
                  사진 시각
                  <DateField
                    type="datetime-local"
                    defaultValue={c.at}
                    onBlur={(e) => {
                      if (e.target.value && c.at !== e.target.value)
                        save(v, { at: e.target.value, source: "직접 입력", link: "" });
                    }}
                  />
                </label>
              </div>
            </div>
            {c.coords && (
              <button onClick={() => save(v, { coords: "" })}>{c.coords} · 기록에서 위치 제외</button>
            )}
            <Pick
              label="소속 프로젝트"
              items={options}
              value={c.project}
              set={(project) => save(v, { project })}
              empty="미분류"
            />
            <Pick
              label="같은 날의 기록"
              value={c.link}
              items={rows}
              set={(link) => save(v, { link })}
              empty={rows.length ? "일정 선택" : "연결 가능한 기록 없음"}
            />
            {dest && (
              <button
                onClick={() => {
                  const [id, record] = dest.id.split(":");
                  go({ app: id, id: record, day });
                }}
              >
                {dest.name} {tr("열기")}
              </button>
            )}
            {c.link && !dest && !calendar.isPending && !trips.isPending && (
              <small>연결 대상이 삭제되거나 날짜가 바뀌었습니다.</small>
            )}
            <button disabled={h.busy} onClick={() => save(v, null)}>
              사진 기록만 제거
            </button>
          </div>
        );
      })}
    </>
  );
}
