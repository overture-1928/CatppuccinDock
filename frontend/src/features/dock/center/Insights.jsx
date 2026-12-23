import {DateField} from "../../../shared/ui/DateField";
import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "./useHub";
import { useHistory } from "../../operations/services/readings";
import { Section, QueryState } from "./Bridge";
import { useDocument } from "../../operations/services/Services";
import { Picker, Multi, Remove } from "../appearance/Customize";
import { useOps } from "./Desk";
import { metricsFor } from "./Surface";
import { api } from "../../../shared/lib/api";
import { metrics } from "../../operations/services/Monitor";
import { forecast, clusters, parseRule, simulate } from "./analysis";

const num = (value) =>
  Number.isFinite(value) ? value.toLocaleString(displayLocale(), { maximumFractionDigits: 2 }) : "—";
const time = (t) => new Date(t * 1000).toLocaleString(displayLocale());
export function Rack() {
  const h = useCenter(),
    rows = h.extra.rack || [],
    assets = h.extra.assets || [];
  const [rack, set] = useState("A"),
    [height, size] = useState(1),
    [start, move] = useState(1),
    [asset, pick] = useState("");
  const items = rows.filter((r) => r.rack === rack);
  const clash = items.find(
    (r) => r.asset !== asset && r.start < start + height && start < r.start + r.height,
  );
  const others = rows.filter((r) => r.asset !== asset);
  return (
    <>
      <div className="hc-pair">
        <label>
          랙 이름
          <SuggestInput items={rows.map(r=>r.rack)} value={rack} onValueChange={next => set(next)} />
        </label>
        <Picker
          label="등록 장비"
          items={assets}
          value={asset}
          onChange={(id) => {
            pick(id);
            const r = rows.find((x) => x.asset === id);
            if (r) {
              set(r.rack);
              size(r.height);
              move(r.start);
            }
          }}
        />
      </div>
      {!assets.length && <small>아래 자산 관리에서 장비를 먼저 등록하세요.</small>}
      <div className="hc-pair">
        {[
          ["시작 U", start, move],
          ["높이 U", height, size],
        ].map(([label, value, fn]) => (
          <label key={label}>
            {label}
            <input type="number" min="1" max="48" value={value} onChange={(e) => fn(+e.target.value)} />
          </label>
        ))}
      </div>
      <div className="hc-row">
        <button
          disabled={!asset || !!clash || !rack.trim() || start < 1 || height < 1 || height + start > 49}
          onClick={() => h.saveExtra({ rack: [...others, { rack, asset, height, start }] })}
        >
          {clash ? "다른 장비와 겹침" : "랙에 배치"}
        </button>
        {rows.length !== others.length && (
          <button onClick={() => h.saveExtra({ rack: others })}>장비 빼기</button>
        )}
      </div>
      <div className="orbit-rack">
        {Array.from({ length: 48 }, (_, i) => (
          <span key={i} style={{ gridRow: i + 1, gridColumn: 1 }}>
            {48 - i}
          </span>
        ))}
        {items.map((r) => (
          <b
            key={r.asset}
            style={{ gridRow: 50 - r.start - r.height + " / span " + r.height, gridColumn: 2 }}
          >
            {assets.find((a) => a.id === r.asset)?.name || "제거된 장비"} · {r.height}U
          </b>
        ))}
      </div>
      {items
        .filter((r) => !assets.some((a) => a.id === r.asset))
        .map((r) => (
          <button key={r.asset} onClick={() => h.saveExtra({ rack: rows.filter((x) => x !== r) })}>
            {r.start}U 비우기
          </button>
        ))}
    </>
  );
}
function Costs() {
  const h = useCenter(),
    doc = useDocument("subscriptions"),
    rows = h.extra.costs || [];
  const [kind, set] = useState("클라우드"),
    [name, type] = useState(""),
    [monthly, price] = useState(0);
  const sums = {
    전기: (h.extra.assets || []).reduce(
      (s, r) => s + ((r.watts * 24 * 30) / 1000) * (h.extra.price ?? 150),
      0,
    ),
    구독: doc.records
      .filter((r) => !r.paused && r.first <= h.date)
      .reduce((s, r) => s + r.amount / (r.cycle === "연간" ? 12 : 1), 0),
    도메인: 0,
    클라우드: 0,
    기타: 0,
  };
  for (const r of rows) sums[r.kind] += r.monthly;
  return (
    <>
      <QueryState query={doc} />
      <strong>월 예상 {num(Object.values(sums).reduce((x, y) => x + y, 0))}{tr("원")}</strong>
      <small>장비 정격 전력과 30일 가동 기준 · 시작된 구독 포함 · 연간 금액은 12개월로 나눕니다.</small>
      {Object.entries(sums).map(([k, v]) => (
        <div className="hc-row" key={k}>
          {k}
          <b>{num(v)}{tr("원")}</b>
        </div>
      ))}
      {rows.map((r, i) => (
        <div className="hc-row" key={i}>
          {r.kind} · {r.name} · {num(r.monthly)}{tr("원")}
          <Remove label="비용" onClick={() => h.saveExtra({ costs: rows.filter((x) => x !== r) })} />
        </div>
      ))}
      <label>
        비용 분류
        <select value={kind} onChange={(e) => set(e.target.value)}>
          {Object.keys(sums)
            .slice(1)
            .map((k) => (
              <option key={k}>{k}</option>
            ))}
        </select>
      </label>
      <div className="hc-pair">
        <label>
          항목
          <input value={name} onChange={(e) => type(e.target.value)} />
        </label>
        <label>
          월 비용 (원)
          <input type="number" min="0" value={monthly} onChange={(e) => price(+e.target.value)} />
        </label>
      </div>
      <button
        disabled={!name.trim() || monthly <= 0}
        onClick={async () => {
          if (await h.saveExtra({ costs: [...rows, { name, kind, monthly }] })) type("");
        }}
      >
        비용 추가
      </button>
    </>
  );
}
function Incidents() {
  const h = useCenter(),
    rows = clusters(h.services, h.settings.dependencies);
  return (
    <>
      <small>
        의존 관계를 따라 동시에 실패한 연결을 묶습니다. 원인 후보는 실패한 상위 연결이 없는 서비스입니다.
      </small>
      {!rows.length && <small>현재 연결 실패 없음</small>}
      {rows.map((g) => (
        <div key={g.rows[0].id} className="hc-card">
          <strong>원인 후보 · {g.roots.map((r) => r.name).join(" / ") || "순환 관계 확인 필요"}</strong>
          {g.rows.map((r) => (
            <button key={r.id} onClick={() => h.setPanel("상태", r.id)}>
              {r.name} · {time(r.at)}
            </button>
          ))}
        </div>
      ))}
    </>
  );
}
function History() {
  const h = useCenter(),
    q = useHistory(),
    ops = useOps();
  const [ids, set] = useState([]),
    [at, move] = useState(0),
    [days, period] = useState(7),
    [limit, cap] = useState(90),
    [link, choose] = useState(""),
    [stamp, deploy] = useState(""),
    [span, windowSize] = useState(24);
  const all = q.data?.series || {},
    probes = q.data?.probes || {};
  const times = [
    ...new Set(
      [...Object.values(all), ...Object.values(probes)].flatMap((series) => series.map((row) => row[0])),
    ),
  ].sort((a, b) => a - b);
  const target = times[Math.max(0, times.length - 1 - at)];
  const options = [
    ...h.services.filter((s) => all[s.id]?.length),
    ...h.probes
      .filter((p) => probes[p.id]?.length)
      .map((p) => ({
        id: "probe-" + p.id,
        name: p.config.name,
        unit: metrics(h.widgets.find((w) => w.id === p.config.widget)).find((m) => m.id === p.config.field)
          ?.unit,
      })),
  ];
  const data = options
    .filter((o) => ids.includes(o.id))
    .flatMap((o) => {
      if (!o.provider)
        return [
          {
            name: o.name,
            unit: o.unit,
            series: probes[o.id.slice(6)].filter((r) => r[2]).map(([t, total, n]) => [t, total / n]),
            width: 21600,
          },
        ];
      const series = all[o.id];
      return [...new Set(series.flatMap((r) => Object.keys(r[1])))].map((k) => {
        const f = metricsFor(o).find((r) => r[0] === k);
        return {
          name: o.name + " · " + (f?.[1] || k),
          unit: f?.[2],
          series: series.filter((r) => r[1][k] != null).map(([t, v]) => [t, v[k]]),
          width: 3600,
        };
      });
    });
  const pivot = Date.parse(stamp) / 1000;
  const checks = ops.data?.states[link]?.history || [];
  const compare = [
    ...data,
    { name: "응답 시간 (ms)", series: checks.filter((r) => Number.isFinite(r.ms)).map((r) => [r.at, r.ms]) },
    { name: "오류율 (%)", series: checks.map((r) => [r.at, r.state === "down" ? 100 : 0]) },
  ];
  const avg = (rows) => (rows.length ? rows.reduce((s, r) => s + r[1], 0) / rows.length : null);
  return (
    <>
      <QueryState query={q} />
      <small>
        최근 31일의 시간별 서버 평균과 6시간 단위 측정 기록을 비교합니다. 값이 없는 구간은 추정하지 않습니다.
      </small>
      <Multi items={options} value={ids} set={set} limit={6} />
      {times.length > 0 && (
        <label>
          공통 시점 · {time(target)}
          <input
            type="range"
            min="0"
            max={times.length - 1}
            value={Math.max(0, times.length - 1 - at)}
            onChange={(e) => move(times.length - 1 - Number(e.target.value))}
          />
        </label>
      )}
      <div className="hc-pair">
        <label>
          추세 기간 (일)
          <select value={days} onChange={(e) => period(+e.target.value)}>
            {[1, 7, 14, 30].map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label>
          목표 사용률 (%)
          <input type="number" min="1" max="100" value={limit} onChange={(e) => cap(+e.target.value)} />
        </label>
      </div>
      <small>사용률은 3개 이상 구간의 직선 추세로 예측합니다. 일시적인 부하에도 영향을 받습니다.</small>
      {data.map((d, i) => {
        const series = d.series.filter((r) => r[0] <= target && r[0] > target - days * 86400);
        const value = series.at(-1);
        const prediction = d.unit === "%" && forecast(series, limit);
        return (
          <div className="hc-card" key={i}>
            <div className="hc-row">
              {d.name}
              <b>{value && target - value[0] < d.width ? num(value[1]) + (d.unit || "") : "—"}</b>
            </div>
            {prediction && (
              <small>
                {tr("하루")} {num(prediction.slope)}%p ·{" "}
                {prediction.days === null
                  ? "상승 추세 없음"
                  : prediction.days
                    ? limit + "%까지 약 " + prediction.days + "일"
                    : "기준 도달"}
              </small>
            )}
          </div>
        );
      })}
      <h3>배포 전후 변화</h3>
      <Picker
        label="응답과 오류를 비교할 북마크"
        items={h.links.filter((l) => ops.data?.states[l.id])}
        value={link}
        onChange={choose}
      />
      <div className="hc-pair">
        <label>
          배포 시각
          <DateField type="datetime-local" value={stamp} onChange={(e) => deploy(e.target.value)} />
        </label>
        <label>
          전후 구간 (시간)
          <select value={span} onChange={(e) => windowSize(+e.target.value)}>
            {[1, 6, 12, 24, 72, 168].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>
      {h.events
        .filter((e) => e.kind === "activity")
        .slice(0, 5)
        .map((e) => (
          <button
            key={e.id}
            onClick={() =>
              deploy(
                new Date(e.at * 1000 - new Date(e.at * 1000).getTimezoneOffset() * 60000)
                  .toISOString()
                  .slice(0, 16),
              )
            }
          >
            {time(e.at)} · {e.message}
          </button>
        ))}
      {stamp &&
        compare.map((d, i) => {
          const a = avg(d.series.filter(([t]) => t >= pivot - span * 3600 && t < pivot)),
            b = avg(d.series.filter(([t]) => t >= pivot && t < pivot + span * 3600));
          return (
            <div className="hc-row" key={i}>
              {d.name}
              <b>
                {num(a)} → {num(b)} {a != null && b != null ? "(차이 " + num(b - a) + ")" : ""}
              </b>
            </div>
          );
        })}
    </>
  );
}
export function Insights() {
  return (
    <>
      <Section name="이력 비교 · 용량 예측 · 배포 전후">
        <History />
      </Section>
      <Section name="연쇄 장애 묶음">
        <Incidents />
      </Section>

      <Section name="월 운영 비용">
        <Costs />
      </Section>
    </>
  );
}
function Draft() {
  const h = useCenter(),
    [text, type] = useState(""),
    [widget, set] = useState(""),
    [field, pick] = useState(""),
    [probe, select] = useState("");
  const rule = parseRule(text),
    options = h.widgets.filter((w) => metrics(w).length);
  const contains = (f) =>
    [f.id, f.name.split(" (")[0]].some((v) => v.length >= 2 && text.toLowerCase().includes(v.toLowerCase()));
  const w =
    options.find((w) => w.id === widget) ||
    options.find((w) => text.includes(w.name)) ||
    options.find((w) => metrics(w).some(contains));
  const fs = metrics(w),
    f = fs.find((i) => i.id === field) || fs.find(contains) || fs[0];
  const existing =
    h.probes.find((p) => p.id === probe) ||
    h.probes.find((p) => p.config.widget === w?.id && p.config.field === f?.id);
  const q = useQuery({
    queryKey: ["simulation", h.owner, existing?.id],
    queryFn: () => api("hub/probes/" + existing.id),
    enabled: !!existing,
  });
  const results = rule && q.data ? simulate(q.data.day || [], rule, 600) : [];
  return (
    <>
      <label>
        조건 문장
        <input
          placeholder="서버 메모리가 90% 이상으로 5분 지속되면 알려줘"
          value={text}
          maxLength={180}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <small>
        숫자와 이상·이하 또는 응답 없음, 지속 시간(분·시간)을 인식합니다. 대상과 조건을 검토한 뒤 저장하세요.
      </small>
      {rule ? (
        <>
          <div className="hc-pair">
            <Picker
              label="측정 위젯"
              items={options}
              value={w?.id || ""}
              onChange={(v) => {
                set(v);
                pick("");
                select("");
              }}
            />
            <Picker label={tr("측정값")} items={fs} value={f?.id || ""} onChange={pick} />
          </div>
          <strong>
            {f?.name || "항목 선택 필요"} ·{" "}
            {rule.mode === "unavailable"
              ? "응답 없음"
              : rule.threshold + " " + (rule.mode === "above" ? "이상" : "이하")}{" "}
            · {rule.minutes}분 지속 · 1분 간격
          </strong>
          <Picker
            label="모의 실행에 쓸 과거 기록"
            items={h.probes.map((p) => ({ id: p.id, name: p.config.name }))}
            value={existing?.id || ""}
            onChange={select}
          />
          <QueryState query={q} />
          {q.data?.day?.length ? (
            <>
              <small>
                최근 하루의 10분 평균으로 추정 · 실제 알림은 전송하지 않습니다. 짧은 변동은 누락될 수
                있습니다.
              </small>
              <strong>예상 경보 {results.length}{tr("회")}</strong>
              {results.slice(-8).map((t) => (
                <small key={t}>{time(t)}</small>
              ))}
            </>
          ) : (
            <small>모의 실행에 사용할 기록이 없습니다.</small>
          )}
          <button
            disabled={!f}
            onClick={() =>
              h.perform(
                () => write("probes", { ...rule, widget: w.id, field: f.id, name: text.slice(0, 80) }),
                "측정 규칙을 추가했습니다.",
              )
            }
          >
            검토한 규칙 저장
          </button>
        </>
      ) : (
        text && <small>조건을 인식하지 못했습니다. 숫자와 비교 조건을 확인하세요.</small>
      )}
    </>
  );
}
export function RuleDraft() {
  return (
    <Section name="문장으로 규칙 만들기 · 모의 실행">
      <Draft />
    </Section>
  );
}
