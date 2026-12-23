import {tr} from "../../../shared/lib/locale.js";
import { useCenter } from "../../dock/center/useHub";
import { endpoints } from "../../operations/services/readings";
import { resolve } from "../../widgets/registry";
import { readingCost } from "./budget";
export function Budget() {
  const h = useCenter(),
    { value: v, change } = h.local;
  const choices = h.board.catalog.data || {};
  const list = (h.board.dashboard.data?.widgets || []).flatMap((item) => {
    const spec = choices[item.widget_type];
    const renderer = spec && resolve(item.widget_type, spec);
    if (!item.enabled || !renderer || renderer.local) return [];
    return [
      {
        item,
        key: JSON.stringify([item.widget_type.split(".")[0], renderer.dataKey(item)]),
        name: item.title || spec.name,
      },
    ];
  });
  const rows = readingCost(list),
    targets = endpoints(h),
    favorites = v.important || [];
  return (
    <div className="dk-body">
      <small>
        이 브라우저에서 사용 중인 대시보드 위젯이 계속 보이는 경우의 분당 예상 조회 수입니다. 갱신 단위가 여러
        원본을 동시에 읽는 카드 하나보다 작으면 그 카드 한 번까지 허용합니다.
      </small>
      <table>
        <thead>
          <tr>
            <th>{tr("원본")}</th>
            <th>조회 / 분</th>
            <th>중복 절약 / 분</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.kind + "/" + row.id}>
              <td>{targets.find((t) => t.id === row.id)?.name || row.kind}</td>
              <td>{row.calls.toFixed(2)}</td>
              <td>{row.overlap.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <label>
        분당 갱신 한도
        <select value={v.limit || 0} onChange={(e) => change({ limit: +e.target.value })}>
          {[0, 5, 10, 20, 30, 60, 120].map((n) => (
            <option value={n} key={n}>
              {n || "제한 없음"}
            </option>
          ))}
        </select>
      </label>
      <small>
        대기 중인 위젯은 화면에 보이는 중요 카드부터 갱신합니다. 경보와 서버의 자동 수집에는 적용되지
        않습니다.
      </small>
      {list.map(({ item, name }) => (
        <label className="hz-line" key={item.id}>
          <input
            type="checkbox"
            checked={favorites.includes(item.id)}
            onChange={(e) =>
              change({
                important: e.target.checked
                  ? [...favorites, item.id]
                  : favorites.filter((x) => x !== item.id),
              })
            }
          />
          {name}
        </label>
      ))}
    </div>
  );
}
