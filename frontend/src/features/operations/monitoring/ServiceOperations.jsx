import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { Pick } from "../../dock/panels/Shared";
import { RemoteLink, useRequest } from "../../bookmarks/sites/Linked";

export const duration = (n) =>
  n == null
    ? "—"
    : Math.abs(n) < 60
      ? Math.round(n) + "초"
      : Math.abs(n) < 3600
        ? (n / 60).toFixed(1) + "분"
        : (n / 3600).toFixed(1) + "시간";
const date = (s) => (s ? new Date(s * 1000).toLocaleString() : "—");
const amount = (n) => (n == null ? "—" : n.toLocaleString(displayLocale(), { maximumFractionDigits: 3 }));
const bytes = (n) =>
  n == null
    ? "—"
    : n >= 2 ** 30
      ? amount(n / 2 ** 30) + " GiB"
      : n >= 2 ** 20
        ? amount(n / 2 ** 20) + " MiB"
        : amount(n) + " B";
const uniq = (items) => [...new Set(items)].map((id) => ({ id, name: id }));
function samplesPath(server, id) {
  return "hub/catalogue/" + server + "/samples/" + id;
}
function useHistory(server, id) {
  const h = useCenter();
  return useQuery({
    queryKey: ["service-samples", h.owner, server, id],
    queryFn: () => api(samplesPath(server, id)),
    enabled: !!id,
  });
}
export function Signals({ server, records }) {
  const [id, pick] = useState(""),
    selected = records.find((v) => v.id === id) || records[0];
  return (
    <div className="fg">
      <Pick
        label="신호 확인 작업"
        value={selected?.id || ""}
        items={records.map((r) => ({ ...r, name: (r.late ? "지연 · " : "") + r.title }))}
        set={pick}
      />
      {selected ? (
        <Intervals key={selected.id} item={selected} server={server} />
      ) : (
        <small>등록된 작업 없음</small>
      )}
    </div>
  );
}
function Intervals({ server, item }) {
  const h = useCenter(),
    q = useHistory(server, item.id),
    { busy, error, request } = useRequest(server);
  const [times, set] = useState([]),
    [id, pick] = useState("");
  const dates = h.forge.desk.service_dates
    .filter((v) => v.kind === "maintenance" && !v.done)
    .sort((a, b) => a.date.localeCompare(b.date));
  const target = dates.find((v) => v.id === id) || dates[0];
  const list = [...new Set([...times, ...(q.data || [])])].filter(Boolean).sort((a, b) => b - a);
  return (
    <div className="fg">
      <b>
        {item.state} · {item.late ? "예정 지남" : "예정 초과 없음"}
      </b>
      <small>마지막 신호 {date(item.last)}</small>
      <small>다음 예정 {date(item.next)}</small>
      {item.logs ? (
        <button
          disabled={busy}
          onClick={async () => {
            const v = await request("pings", item.id);
            if (v) set(v.times);
          }}
        >
          최근 성공 신호 가져오기
        </button>
      ) : (
        <small>읽기 전용 키는 이 카드에서 관측한 신호 간격만 표시합니다.</small>
      )}
      <small role="status">{error || q.error?.message}</small>
      {list.length < 2 ? (
        <small>간격을 계산하려면 성공 신호가 두 번 이상 필요합니다.</small>
      ) : (
        list.slice(0, 12).map(
          (t, i) =>
            list[i + 1] && (
              <small key={t}>
                {date(t)} · 이전과 {duration(t - list[i + 1])} {tr("차이")}
              </small>
            ),
        )
      )}
      {dates.length ? (
        <>
          <Pick
            label="비교할 정기 점검"
            items={dates.map((v) => ({ ...v, name: v.date + " · " + v.name }))}
            value={target.id}
            set={pick}
          />
          {item.next && (
            <b>
              {new Date(item.next * 1000).toDateString() === new Date(target.date + "T00:00").toDateString()
                ? "점검 당일"
                : item.next * 1000 < new Date(target.date + "T00:00").getTime()
                  ? "점검 전"
                  : "점검 이후"}{" "}
              {tr("예정")}
            </b>
          )}
        </>
      ) : (
        <small>예정된 정기 점검 없음</small>
      )}
    </div>
  );
}
export function netRate(r) {
  return r.incoming == null || r.drain == null ? null : r.drain - r.incoming;
}
export function Queues({ records }) {
  return (
    <div className="fg">
      <small>현재 속도가 유지된다는 가정입니다. 처리 확인 통계가 없으면 전달 속도를 사용합니다.</small>
      {records.map((v, i) => {
        const n = netRate(v),
          all = v.ready + v.inflight;
        return (
          <div className="hz-box" key={i}>
            <b>
              {v.title} {tr("· 대기")} {amount(v.ready)} · 처리 중 {amount(v.inflight)}
            </b>
            <small>
              유입 {amount(v.incoming)}건/s · {v.estimate ? "전달" : "처리"} {amount(v.drain)}건/s
            </small>
            <p>
              {!all
                ? "대기 없음"
                : n == null
                  ? "속도 정보 부족"
                  : n <= 0
                    ? "현재 속도로는 해소되지 않음"
                    : "예상 해소 " + duration(all / n)}{" "}
              {n != null && " · 순처리 " + amount(n) + "건/s"}
            </p>
          </div>
        );
      })}
      {!records.length && <small>대기열 없음</small>}
    </div>
  );
}
export function Lag({ records }) {
  return (
    <div className="fg">
      <small>
        지연량 절반 이상이 한 파티션에 있으면 편중으로 표시합니다. 처리량 부족은 지연 추이로 확인하세요.
      </small>
      {records.map((v, i) => (
        <details key={i} open={!i}>
          <summary>
            {v.title} · {amount(v.total)}{tr("건")}
          </summary>
          <p>
            {v.active}/{v.count}개 지연 ·{" "}
            {!v.total
              ? "정상"
              : v.count < 2
                ? "단일 파티션"
                : v.parts[0].lag / v.total >= 0.5
                  ? "특정 파티션 편중"
                  : v.active / v.count >= 0.8
                    ? "전반적 지연"
                    : "일부 지연"}
          </p>
          {v.parts.map((p, j) => (
            <div key={j} className="hz-line">
              <span>
                {p.topic} #{p.part}
              </span>
              <progress value={p.lag} max={v.total || 1} />
              {amount(p.lag)}
            </div>
          ))}
          {v.count > v.parts.length && <small>지연량 상위 40개만 표시</small>}
        </details>
      ))}
      {!records.length && <small>Kafka Exporter에 표시된 유효한 지연 지표가 없습니다.</small>}
    </div>
  );
}
function Growth({ server, item }) {
  const [days, set] = useState("7");
  const q = useHistory(server, item.id);
  const list = (q.data || []).filter(([t]) => t >= Date.now() / 1000 - +days * 86400);
  return (
    <div className="fg">
      <Pick
        label="비교 기간"
        set={set}
        value={days}
        items={["1", "7", "30", "90"].map((id) => ({ id, name: id + "일" }))}
      />
      <small>
        {q.error?.message ||
          (list.length < 2
            ? "비교할 관측값이 더 필요합니다."
            : "기간 증감 " + bytes(list.at(-1)[1] - list[0][1]))}
      </small>
      {list.length > 0 && (
        <details>
          <summary>기간별 관측 {list.length}{tr("건")}</summary>
          {list.toReversed().map(([t, n, raw, packed, count]) => (
            <p key={t}>
              {date(t)} · {bytes(n)}
              {raw != null &&
                " · 압축 " + bytes(raw) + " → " + bytes(packed) + " · 최근 24시간 쿼리 " + amount(count)}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
export function Tables({ server, records }) {
  const [id, pick] = useState(""),
    rows = records.toSorted((a, b) => (b.rate ?? 0) - (a.rate ?? 0)),
    v = rows.find((r) => r.id === id) || rows[0];
  return (
    <div className="fg">
      <small>용량 상위 80개 테이블 · 시간당 증가는 최소 1분 간격의 관측값으로 추정합니다.</small>
      <Pick label="테이블" value={v?.id || ""} items={rows} set={pick} />
      {v && (
        <>
          <b>
            디스크 {bytes(v.size)} · 시간당 {amount(v.rate)} MiB
          </b>
          <small>
            압축 전 {bytes(v.raw)} → 압축 후 {bytes(v.packed)} · 최근 24시간 쿼리 {amount(v.queries)}
          </small>
          <Growth item={v} server={server} />
        </>
      )}
    </div>
  );
}
export function Indexing({ records }) {
  const [id, pick] = useState(""),
    [modified, set] = useState("");
  const target = records.find((r) => r.id === id) || records[0];
  const diff = target?.ended - Date.parse(modified) / 1000;
  return (
    <div className="fg">
      <small>
        원본 수정 시각을 지정하면 선택한 작업의 완료 시각과 비교합니다. 미입력 시 색인 요청 시각을 사용합니다.
      </small>
      <Pick
        label="색인 작업"
        items={records.map((v) => ({ ...v, name: "#" + v.id + " · " + v.title + " · " + v.state }))}
        value={target?.id || ""}
        set={(s) => {
          pick(s);
          set("");
        }}
      />
      {target && (
        <>
          <label>
            원본 수정 시각
            <DateField type="datetime-local" step="1" value={modified} onChange={(e) => set(e.target.value)} />
          </label>
          <b>
            {target.kind} · {target.error || target.state}
          </b>
          <small>
            요청 {date(target.queued)} · 종료 {date(target.ended)}
          </small>
          {target.state === "succeeded" && target.ended && (
            <b>
              {modified
                ? diff < 0
                  ? "원본이 더 최근에 수정됐습니다."
                  : "원본 변경부터 반영까지 " + duration(diff)
                : "색인 요청부터 반영까지 " + duration(target.ended - target.queued)}
            </b>
          )}
        </>
      )}
    </div>
  );
}
export function Allocation({ records }) {
  const [cluster, choose] = useState(""),
    [field, pick] = useState("namespace");
  const clusters = uniq(records.map((r) => r.title)),
    costs = Object.create(null),
    sums = Object.create(null);
  for (const row of records) {
    sums[row.title] = (sums[row.title] || 0) + row.cost;
    if (cluster && row.title !== cluster) continue;
    const k = row.idle ? "유휴" : row[field] === "__unallocated__" ? "미배분" : row[field];
    costs[k] = (costs[k] || 0) + row.cost;
  }
  return (
    <div className="fg">
      <small>최근 24시간 · 서버 통화 기준 · 상세에 포함된 할당분</small>
      {Object.entries(sums).map(([k, n]) => (
        <b key={k}>
          {k} · {amount(n)}
        </b>
      ))}
      <Pick label="클러스터" value={cluster} items={clusters} set={choose} empty="모두" />
      <Pick
        label="비용 분류"
        value={field}
        items={[
          { id: "namespace", name: "네임스페이스" },
          { id: "project", name: "프로젝트 라벨" },
        ]}
        set={pick}
      />
      {Object.entries(costs)
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => (
          <div className="hz-line" key={k}>
            {k} <progress value={Math.max(0, n)} max={Math.max(1, ...Object.values(costs))} />
            {amount(n)}
          </div>
        ))}
    </div>
  );
}
function Recovery({ server, summary }) {
  const h = useCenter(),
    [notes, set] = useState(""),
    [message, say] = useState("");
  const tools = h.forge.desk.tools,
    old = tools.plans[server] || "";
  const next = [old, summary, notes].filter(Boolean).join("\n");
  return (
    <details>
      <summary>복구 계획 · {old ? "저장됨" : "새 기록"}</summary>
      {old && <pre style={{ whiteSpace: "pre-wrap" }}>{old}</pre>}
      <p>{summary}</p>
      <textarea
        placeholder="복구 우선순위와 확인 순서"
        maxLength={1200}
        value={notes}
        onChange={(e) => set(e.target.value)}
      />
      {next.length > 2400 && <small>계획은 2,400자까지입니다.</small>}
      <button
        disabled={!notes.trim() || next.length > 2400}
        onClick={async () => {
          if (
            (await h.forge.save({ tools: { ...tools, plans: { ...tools.plans, [server]: next } } })) !== false
          ) {
            set("");
            say("복구 계획에 추가했습니다.");
          }
        }}
      >
        복구 계획에 추가
      </button>
      {old && (
        <button
          onClick={async () => {
            if (await askUser("이 연결의 복구 계획을 지울까요?")) {
              const plans = { ...tools.plans };
              delete plans[server];
              h.forge.save({ tools: { ...tools, plans } });
              say("");
            }
          }}
        >
          계획 지우기
        </button>
      )}
      <small role="status">{message}</small>
    </details>
  );
}
export function Backup({ server, records }) {
  const [ns, pick] = useState(""),
    [only, toggle] = useState(false);
  const list = records.filter(
    (r) =>
      (!ns || r.namespace === ns) &&
      (!only || r.status !== "범위 안" || ["PVC 제외", "스냅샷 꺼짐"].includes(r.volume)),
  );
  return (
    <div className="fg">
      <small>
        완료·미만료 백업의 설정과 Deployment, StatefulSet, DaemonSet을 대조합니다. 개별 볼륨 복원 여부는 복구
        시험에서 확인하세요.
      </small>
      <Pick
        label="네임스페이스"
        value={ns}
        items={uniq(records.map((r) => r.namespace))}
        set={pick}
        empty="모두"
      />
      <label>
        <input type="checkbox" checked={only} onChange={(e) => toggle(e.target.checked)} />
        누락·확인 필요만
      </label>
      <Recovery
        server={server}
        summary={list
          .slice(0, 8)
          .map((r) => r.namespace + "/" + r.title + " · " + r.status + " · " + r.volume)
          .join("\n")
          .slice(0, 900)}
      />
      {list.map((v, i) => (
        <div key={i} className="hz-box">
          <b>
            {v.namespace} / {v.title} · {v.status}
          </b>
          <small>
            {v.kind} · {v.backup || "백업 미확인"} · {date(v.ended)}
          </small>
          <p>
            {v.volume} · {v.claims.join(", ")}{" "}
            {v.snapshots != null && " · 백업 전체 스냅샷 " + v.snapshots + "개"}
          </p>
        </div>
      ))}
      {!list.length && <small>표시할 워크로드 없음</small>}
    </div>
  );
}
export function Releases({ records }) {
  return (
    <div className="fg">
      {records.map((r, i) => (
        <section className="hz-box" key={i}>
          <b>
            {r.title} · {r.phase}
          </b>
          <p>
            목표 대비 새 복제본 {r.progress}% · 준비 {r.ready}/{r.desired}
            {r.weight != null && " · 트래픽 " + r.weight + "%"}
          </p>
          {r.step != null && <small>{r.step + 1}{tr("단계")}</small>}
          <p>{r.reason}</p>
          {r.analysis.length ? (
            r.analysis.map((a, j) => (
              <small key={j}>
                {a.title} · {a.phase} · {a.last}
              </small>
            ))
          ) : (
            <small>연결된 분석 지표 없음</small>
          )}
          {r.url ? (
            <RemoteLink url={r.url}>{r.commit || "관련 커밋"}</RemoteLink>
          ) : (
            <small>{r.commit || "커밋 주석 없음"}</small>
          )}
        </section>
      ))}
      {!records.length && <small>배포 없음</small>}
    </div>
  );
}
export function Dag({ records, close }) {
  const h = useCenter();
  return (
    <div className="fg">
      <small>최근 실행 50건 중 마지막 실패와 뒤따르는 단계입니다.</small>
      {records.map((r, i) => (
        <div className="hz-box" key={i}>
          <small>
            {r.run} · {date(r.at)}
          </small>
          <b>
            {r.title} · {r.state}
          </b>
          <p>{r.delayed.length ? "갱신 대기 → " + r.delayed.join(" → ") : "하위 지연 단계 없음"}</p>
          <button
            onClick={() => {
              close();
              h.today.add(
                ("Airflow · " + r.title + " 확인 후 " + r.delayed.join(", ") + " 갱신").slice(0, 160),
              );
            }}
          >
            복구 할 일 작성
          </button>
        </div>
      ))}
      {!records.length && <small>확인할 실패 단계가 없습니다.</small>}
    </div>
  );
}
export function Buckets({ records, server }) {
  const status = records.find((r) => r.kind === "replicas"),
    items = records.filter((r) => r.kind === "bucket"),
    [id, select] = useState(""),
    v = items.find((r) => r.id === id) || items[0];
  const overview = status
    ? "파티션 복제 " +
      (status.all ?? "—") +
      "/" +
      (status.total ?? "—") +
      " · 정족수 " +
      (status.quorum ?? "—")
    : "상태 미확인";
  return (
    <div className="fg">
      <b>{overview}</b>
      {records
        .filter((v) => v.kind === "node")
        .map((r, i) => (
          <small key={i}>
            {r.title} · {r.up ? "온라인" : "오프라인"} {tr("· 남음")} {bytes(r.available)}
          </small>
        ))}
      {records
        .filter((v) => v.kind === "notice")
        .map((r, i) => (
          <small key={i}>{r.title}</small>
        ))}
      <Pick label="버킷" items={items} value={v?.id || ""} set={select} />
      {v && (
        <>
          <b>
            {bytes(v.size)} · 객체 {amount(v.objects)}개 · 미완료 업로드 {v.pending}{tr("건")}
          </b>
          <small>시간당 {amount(v.rate)} MiB · 복제는 클러스터 전체 기준</small>
          <Growth key={v.id} server={server} item={v} />
        </>
      )}
      <Recovery
        server={server}
        summary={[overview, v && v.title + " · " + bytes(v.size) + " · " + amount(v.objects) + "개"]
          .filter(Boolean)
          .join("\n")}
      />
    </div>
  );
}
