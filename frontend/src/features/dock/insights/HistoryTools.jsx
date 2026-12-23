import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { downloadText } from "../../bookmarks/collections";
import { Pick } from "../panels/Shared";
import { historical, linkedItem, archive, clearLocal, fmt, Trend } from "../../bookmarks/tools/History";
import { historyId } from "../panels/metrics";
import { stamp } from "../panels/logic";
import { combine } from "./history";
import { measurementsCsv } from "./series";

const periods = [
  { id: "6", name: "6시간" },
  { id: "24", name: "하루" },
  { id: "72", name: "3일" },
  { id: "168", name: "7일" },
];
export function HistoryTools() {
  return (
    <details>
      <summary>{tr("위젯별 기록 관리와 CSV")}</summary>
      <div className="dk-body">
        <Records />
      </div>
    </details>
  );
}
function Records() {
  const h = useCenter(),
    d = h.desk;
  const [key, pick] = useState(""),
    [period, range] = useState("168"),
    [ver, version] = useState(""),
    [metric, select] = useState("");
  const [, refresh] = useState(0);
  if (h.forge.masked) return <small>측정 기록 가림</small>;
  const list = h.widgets.filter(historical);
  const w = list.find((x) => x.id === key) || list[0];
  if (!w) return <small>측정할 위젯을 추가하면 기록을 관리할 수 있습니다.</small>;
  const local = archive(h),
    server = d.archive.series || {},
    current = historyId(linkedItem(h, w));
  const variants = [...new Set([current, ...Object.keys(local), ...Object.keys(server)])]
    .filter((id) => id.slice(0, id.lastIndexOf("-")) === w.id)
    .map((id) => ({ id, rows: combine(local[id], server[id]) }))
    .filter((x) => x.id === current || x.rows.length)
    .map((x, i) => ({ ...x, name: i ? "다른 설정 " + i + " · " + stamp(x.rows.at(-1)[0]) : "현재 연결" }));
  const active = variants.find((x) => x.id === ver) || variants[0];
  const cutoff = Date.now() / 1000 - Number(period) * 3600;
  const rows = active.rows.filter(([at]) => at >= cutoff);
  const fields = [...new Set(rows.flatMap(([, v]) => Object.keys(v)))];
  const field = fields.includes(metric) ? metric : fields[0];
  const privateIds = d.prefs.history_local || [],
    hidden = privateIds.includes(w.id);
  return (
    <>
      <Pick
        label="기록을 관리할 위젯"
        items={list}
        value={w.id}
        set={(id) => {
          pick(id);
          version("");
          select("");
        }}
      />
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={hidden}
          disabled={d.saving}
          onChange={() =>
            d.save({ history_local: hidden ? privateIds.filter((x) => x !== w.id) : [...privateIds, w.id] })
          }
        />
        이 위젯은 기기에만 기록
      </label>
      <small>
        모든 기기에서 이 위젯의 새 기록 전송을 중지합니다. 이전에 보낸 기록은 직접 삭제할 수 있습니다.
      </small>
      {variants.length > 1 && <Pick label="기록 원본" items={variants} value={active.id} set={version} />}
      <div className="dk-row">
        <Pick label="조회 기간" items={periods} value={period} set={range} />
        {field && (
          <Pick label="기록 지표" items={fields.map((id) => ({ id, name: id }))} value={field} set={select} />
        )}
      </div>
      {rows.length ? (
        <>
          {rows.length === 1 ? (
            <div className="or-pair">
              {fields.map((k) => (
                <article className="or-item" key={k}>
                  <small>{k}</small>
                  <b>{fmt(rows[0][1][k])}</b>
                </article>
              ))}
            </div>
          ) : (
            <Trend
              points={rows.filter(([, v]) => Number.isFinite(v[field])).map(([at, v]) => [at, v[field]])}
            />
          )}
          <small>
            {rows.length}개 표본 · {stamp(rows[0][0])} ~ {stamp(rows.at(-1)[0])}
          </small>
        </>
      ) : (
        <small>이 기간에 기록한 표본이 없습니다.</small>
      )}
      <div className="dk-row">
        <button
          disabled={!rows.length}
          onClick={() =>
            downloadText(
              measurementsCsv(rows),
              "text/csv;charset=utf-8",
              "dock-" + w.id + "-" + period + "h.csv",
            )
          }
        >
          기간 내 전체 지표 CSV
        </button>
        <button
          onClick={() => {
            refresh((n) => n + 1);
            if (d.prefs.history_sync) d.archive.refresh();
          }}
        >
          기록 갱신
        </button>
      </div>
      <small>삭제하면 선택한 위젯의 모든 기간과 연결 설정에 적용됩니다. 새 측정은 계속됩니다.</small>
      <div className="dk-row">
        <button
          disabled={!variants.some((x) => local[x.id]?.length)}
          onClick={async () => {
            if (await askUser(w.name + " 위젯의 이 기기 기록을 모두 지울까요?")) {
              clearLocal(h, w.id);
              refresh((n) => n + 1);
            }
          }}
        >
          이 위젯의 기기 기록 삭제
        </button>
        <button
          onClick={async () => {
            if (await askUser(w.name + " 위젯의 서버 기록을 모두 지울까요?"))
              h.perform(() => d.archive.clear(w.id), "선택한 위젯의 서버 기록을 지웠습니다.");
          }}
        >
          이 위젯의 서버 기록 삭제
        </button>
      </div>
    </>
  );
}
