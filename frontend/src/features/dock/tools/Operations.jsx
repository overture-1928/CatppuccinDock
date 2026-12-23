import {DateField} from "../../../shared/ui/DateField";
import {openToolLink} from "../../bookmarks/tools/links";
import {tr} from "../../../shared/lib/locale.js";
import { useRef, useState } from "react";
import { useCenter } from "../center/useHub";
import { endpoints, useReading } from "../center/Surface";
import { QueryState, useRemote } from "../center/Bridge";
import { affected, change } from "./state";
import { newKey } from "../../studio/core";
import { Select, useData } from "./Tools";

export function Impact() {
  const h = useCenter(),
    list = endpoints(h),
    [id, set] = useState("");
  const ids = affected(id, h.settings.dependencies),
    q = useData("workbench/impact/" + id, !!id);
  const services = list.filter((s) => ids.has(s.id)),
    widgets = h.widgets.filter(
      (w) => ids.has(w.integration_id) || w.config.blocks?.some((b) => ids.has(b.server)),
    );
  const links = h.links.filter(
    (l) =>
      ids.has(h.studio.data?.bindings?.[l.id]?.server) ||
      h.extra.bindings?.[l.id]?.some((v) => ids.has(v)) ||
      widgets.some((w) => h.settings.smart?.[l.id] === w.id),
  );
  return (
    <>
      <Select value={id} items={list} set={set} label="중단할 서비스 가정" empty="연결 선택" />
      {id && (
        <>
          <small>저장된 의존 관계를 따라 계산합니다. 실제 서버는 변경하지 않습니다.</small>
          <div className="pd-pair">
            {[
              ["영향을 받는 서비스", services],
              ["연결된 위젯", widgets],
              ["연결된 북마크", links],
            ].map(([k, items]) => (
              <article key={k}>
                <b>
                  {k} · {items.length}
                </b>
                {items.map((s) => (
                  <span key={s.id}>{s.name}</span>
                ))}
              </article>
            ))}
          </div>
          <strong>연결 삭제 시 직접 영향</strong>
          <QueryState query={q} />
          {q.data?.join(" · ") || "확인된 참조 없음"}
        </>
      )}
    </>
  );
}
export function Deviations() {
  const h = useCenter(),
    q = useData("plus/analysis?zone=" + encodeURIComponent(h.page.clock.timezone || "Asia/Seoul")),
    [limit, set] = useState(30);
  return (
    <>
      <label>
        평소 대비 주의 기준 (%)
        <input type="number" min={1} value={limit} onChange={(e) => set(Math.max(1, +e.target.value))} />
      </label>
      <small>최근 30일, 같은 요일·6시간 구간의 평균과 비교합니다. 최소 2구간이 필요합니다.</small>
      <QueryState query={q} />
      {!q.data?.length && <small>자동화에서 측정 규칙을 추가하세요.</small>}
      {q.data?.map((v, i) => (
        <div key={i} className="pd-row">
          <strong>{v.name}</strong>
          <span>
            {tr("현재")} {v.value ?? "—"} {tr("· 평균")} {v.average?.toFixed(2) ?? "—"}
          </span>
          {v.count < 2 || v.delta == null ? (
            <small>{tr("기록 대기")}</small>
          ) : (
            <output className={Math.abs(v.delta) >= limit ? "pd-bad" : ""}>
              {Math.abs(v.delta) >= limit ? "주의 · " : ""}
              {v.delta.toFixed(1)}%
            </output>
          )}
        </div>
      ))}
    </>
  );
}
export function Coverage() {
  const h = useCenter(),
    list = endpoints(h),
    [id, set] = useState(""),
    [pbs, backup] = useState(""),
    [store, type] = useState(""),
    [target, run] = useState(""),
    [days, age] = useState(7);
  const pve = useReading(list.find((s) => s.id === id && s.provider === "proxmox"));
  const snapshots = useRemote(target ? pbs : "", "coverage", { item: target });
  const guests = pve.data?.inventory?.guests || [];
  const copies = snapshots.data?.copies;
  return (
    <>
      <div className="pd-row">
        <Select
          label="원본 Proxmox VE"
          items={list.filter((s) => s.provider === "proxmox")}
          value={id}
          set={set}
          empty="선택"
        />
        <Select
          label="Proxmox Backup Server"
          items={list.filter((s) => s.provider === "pbs")}
          value={pbs}
          set={(v) => {
            backup(v);
            run("");
          }}
          empty="선택"
        />
      </div>
      <div className="pd-row">
        <label>
          데이터스토어
          <input
            value={store}
            onChange={(e) => {
              type(e.target.value);
              run("");
            }}
          />
        </label>
        <label>
          유효 기간 (일)
          <input type="number" min={1} value={days} onChange={(e) => age(Math.max(1, +e.target.value))} />
        </label>
      </div>
      <button
        disabled={!id || !pbs || !store}
        onClick={() => (target === store ? snapshots.refetch() : run(store))}
      >
        백업 목록 대조
      </button>
      <small>
        선택한 저장소의 기본 네임스페이스에서 VM·CT 종류와 ID로 대조합니다. 다른 클러스터와 ID가 겹치면 확인이
        필요합니다.
      </small>
      <QueryState query={pve} />
      <QueryState query={snapshots} />
      {copies &&
        guests.map((g) => {
          const key = (g.type === "qemu" ? "vm/" : "ct/") + (g.vmid ?? g.id.split("/").at(-1)),
            at = copies[key];
          return (
            <div className="pd-row" key={key}>
              <strong>
                {key} · {g.name}
              </strong>
              <output className={!at || at < Date.now() / 1000 - days * 86400 ? "pd-bad" : ""}>
                {!at ? "백업 없음" : new Date(at * 1000).toLocaleDateString()}
              </output>
            </div>
          );
        })}
    </>
  );
}
export function Capacity() {
  const [values, set] = useState([
      [16, 4, 2],
      [64, 28, 8],
      [1024, 476, 120],
    ]),
    [num, count] = useState(1);
  return (
    <>
      <label>
        추가할 VM 수
        <input type="number" min={1} value={num} onChange={(e) => count(Math.max(1, +e.target.value))} />
      </label>
      <small>직접 입력한 할당량 기준입니다. 실제 부하나 중복 할당은 반영하지 않습니다.</small>
      {values.map(([cap, used, vm], i) => {
        const n = used + vm * num;
        return (
          <div className="pd-row" key={i}>
            <strong>{["CPU 코어", "RAM GiB", "디스크 GiB"][i]}</strong>
            {["총 용량", "기존 할당", "VM 한 대"].map((label, j) => (
              <label key={j}>
                {label}
                <input
                  type="number"
                  min={0}
                  value={values[i][j]}
                  onChange={(e) =>
                    set(
                      values.map((row, a) =>
                        row.map((v, b) => (a === i && b === j ? Math.max(0, +e.target.value) : v)),
                      ),
                    )
                  }
                />
              </label>
            ))}
            <output className={n > cap ? "pd-bad" : ""}>
              {cap ? Math.round((n * 100) / cap) + "%" : "—"} · {n > cap ? "초과" : "남음"}{" "}
              {Math.abs(cap - n)}
            </output>
          </div>
        );
      })}
    </>
  );
}
export function Alternative() {
  const h = useCenter(),
    [id, set] = useState(""),
    [url, type] = useState(""),
    p = h.plus.prefs;
  return (
    <form
      className="pd-stack"
      onSubmit={(e) => {
        e.preventDefault();
        const backups = { ...p.backups };
        if (url) backups[id] = url;
        else delete backups[id];
        h.plus.save({ backups });
      }}
    >
      <Select
        label="상태를 확인할 북마크"
        items={h.links}
        value={id}
        set={(id) => {
          set(id);
          type(p.backups[id] || "");
        }}
        empty="선택"
      />
      <label>
        대체 주소
        <input type="url" value={url} onChange={(e) => type(e.target.value)} placeholder="https://…" />
      </label>
      <small>
        상태 검사에서 장애로 확인되면 북마크 옆에 대체 주소가 나타납니다. 비우고 저장하면 해제됩니다.
      </small>
      <button disabled={!id}>{tr("저장")}</button>
    </form>
  );
}
const emptyDevice = {
  kind: "장비",
  asset: "",
  label: "",
  bought: null,
  warranty: null,
  replacement: null,
  repairs: "",
};
export function Lifecycle() {
  const h = useCenter(),
    p = h.plus.prefs,
    [key, select] = useState(""),
    [v, edit] = useState(emptyDevice);
  const reset = () => {
    select("");
    edit(emptyDevice);
  };
  const list = v.kind === "장비" ? h.extra.assets || [] : endpoints(h);
  return (
    <>
      <small>만료와 교체 예정일 30일·7일·1일 전과 당일에 알려줍니다. 토큰 값은 입력하지 마세요.</small>
      <button onClick={()=>{h.setPanel("");openToolLink("장비 이력과 용량 계획")}}>정비 이력과 용량 계획 열기</button>
      {Object.entries(p.devices).map(([id, d]) => (
        <div className="pd-row" key={id}>
          <strong>{d.label}</strong>
          <small>
            {d.kind} · {d.warranty || d.replacement}
          </small>
          <button
            onClick={() => {
              select(id);
              edit(d);
            }}
          >
            {tr("수정")}
          </button>
          <button
            onClick={() => {
              const devices = { ...p.devices };
              delete devices[id];
              h.plus.save({ devices });
              if (id === key) reset();
            }}
          >
            {tr("삭제")}
          </button>
        </div>
      ))}
      <div className="pd-row">
        <Select
          label="유형"
          value={v.kind}
          set={(kind) => edit({ ...v, asset: "", kind })}
          items={["장비", "인증정보"]}
        />
        <Select
          label="연결할 대상"
          value={v.asset}
          items={list}
          empty="직접 등록"
          set={(asset) => edit({ ...v, asset, label: list.find((s) => s.id === asset)?.name || v.label })}
        />
        <label>
          표시 이름
          <input maxLength={80} value={v.label} onChange={(e) => edit({ ...v, label: e.target.value })} />
        </label>
      </div>
      <div className="pd-row">
        {["bought", "warranty", "replacement"].map((k, i) => (
          <label key={k}>
            {
              (v.kind === "장비"
                ? ["구매일", "보증 만료", "교체 예정"]
                : ["발급일", "인증 만료", "갱신 예정"])[i]
            }
            <DateField
              type="date"
              value={v[k] || ""}
              onChange={(e) => edit({ ...v, [k]: e.target.value || null })}
            />
          </label>
        ))}
      </div>
      <label>
        수리 · 갱신 이력
        <textarea
          value={v.repairs}
          maxLength={2400}
          onChange={(e) => edit({ ...v, repairs: e.target.value })}
        />
      </label>
      <div className="pd-row">
        <button
          disabled={!v.label.trim()}
          onClick={async () => {
            if (await h.plus.save({ devices: { ...p.devices, [key || newKey()]: v } })) reset();
          }}
        >
          {key ? "변경 저장" : "등록"}
        </button>
        {key && <button onClick={reset}>{tr("취소")}</button>}
      </div>
    </>
  );
}

export function Blueprint() {
  const h = useCenter(),
    ref = useRef(),
    drag = useRef(),
    [points, set] = useState(h.plus.prefs.diagram),
    [current, select] = useState(""),
    [label, name] = useState(""),
    [asset, pick] = useState("");
  const list = Object.entries(points).map(([id, p]) => ({ id, name: p.label }));
  function update(id, p) {
    set((old) => ({ ...old, [id]: { ...old[id], ...p } }));
  }
  function move(e) {
    if (!drag.current) return;
    const r = ref.current.getBoundingClientRect();
    update(drag.current, {
      x: Math.max(12, Math.min(88, ((e.clientX - r.x) * 100) / r.width)),
      y: Math.max(10, Math.min(90, ((e.clientY - r.y) * 100) / r.height)),
    });
  }
  return (
    <>
      <div className="pd-row">
        <Select
          label="장비"
          empty="직접 입력"
          value={asset}
          items={h.extra.assets || []}
          set={(v) => {
            pick(v);
            name(h.extra.assets?.find((a) => a.id === v)?.name || "");
          }}
        />
        <label>
          {tr("이름")}
          <input value={label} maxLength={80} onChange={(e) => name(e.target.value)} />
        </label>
        <button
          disabled={!label.trim()}
          onClick={() => {
            const id = newKey();
            update(id, { asset, label, x: 50, y: 50, parent: current });
            select(id);
            name("");
            pick("");
          }}
        >
          장비 추가
        </button>
      </div>
      <small>장비를 끌어 배치하세요. 선택한 장비에 새 장비가 연결됩니다.</small>
      <div className="pd-plan" ref={ref}>
        <svg>
          {Object.entries(points).map(([id, p]) => {
            const a = points[p.parent];
            return a && <line key={id} x1={a.x + "%"} y1={a.y + "%"} x2={p.x + "%"} y2={p.y + "%"} />;
          })}
        </svg>
        {Object.entries(points).map(([id, v]) => (
          <button
            key={id}
            style={{ left: v.x + "%", top: v.y + "%" }}
            aria-pressed={id === current}
            onClick={() => select(id)}
            onPointerDown={(e) => {
              drag.current = id;
              select(id);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={move}
            onLostPointerCapture={() => (drag.current = "")}
          >
            {v.label}
          </button>
        ))}
      </div>
      <div className="pd-row">
        {current && (
          <>
            <Select
              label={points[current].label + " 연결 대상"}
              value={points[current].parent}
              set={(parent) => update(current, { parent })}
              items={list.filter((v) => v.id !== current)}
              empty="연결 해제"
            />
            <button
              onClick={() => {
                const next = { ...points };
                delete next[current];
                for (const id in next)
                  if (next[id].parent === current) next[id] = { ...next[id], parent: "" };
                set(next);
                select("");
              }}
            >
              장비 제거
            </button>
          </>
        )}
        <button onClick={() => h.plus.save({ diagram: points })}>도면 저장</button>
      </div>
    </>
  );
}
export function Reviews() {
  const h = useCenter(),
    q = useData("plus/reviews", h.plus.admin);
  const [checks,check]=useState({});
  const labels={alert:"독 알림",incident:"장애 알림",task:"할 일 추가",discord:"Discord 전송",telegram:"Telegram 전송",ntfy:"ntfy 전송",ai:"AI 요청",show:"화면 전환",ask:"응답 요청"};
  const decide = (r, approve) =>
    h.perform(async () => {
      await change("/reviews", { owner: r.owner, run: r.run, approve, reviewed:approve?(checks[r.owner+"/"+r.run]||[]):[] });
      await Promise.all([q.refetch(), h.forge.graphs.refetch()]);
    });
  if (!h.plus.admin)
    return <small>시각적 자동화에서 관리자 승인 요청을 켜세요. 요청 상태는 실행 기록에서 확인합니다.</small>;
  return (
    <>
      <QueryState query={q} />
      <button onClick={() => q.refetch()}>승인 요청 새로고침</button>
      {!q.data?.length && <small>대기 중인 요청이 없습니다.</small>}
      {q.data?.map((r) => (
        <div key={r.owner+"/"+r.run} className="pd-row">
          <strong>
            {r.name} · {r.title}
          </strong>
          <small>
            {new Date(r.at * 1000).toLocaleString()} · {r.steps.join(" → ")}
          </small>
          {!!r.effects?.length&&<fieldset className="fc-review">
            <legend>실행될 수 있는 작업 · {checks[r.owner+"/"+r.run]?.length||0}/{r.effects.length}</legend>
            <small>분기와 반복을 포함합니다. 모두 확인하면 한 번에 승인할 수 있습니다.</small>
            {r.effects.map(n=><label key={n.id}><input type="checkbox" checked={checks[r.owner+"/"+r.run]?.includes(n.id)||false}
              onChange={e=>{const ids=checks[r.owner+"/"+r.run]||[];check({...checks,[r.owner+"/"+r.run]:e.target.checked?[...ids,n.id]:ids.filter(id=>id!==n.id)})}}/>
              {labels[n.kind]||n.kind} · {n.id}{n.target&&" · "+n.target}{n.retries>0&&" · 재시도 "+n.retries+"회"}</label>)}
          </fieldset>}
          <button disabled={h.pending||r.effects?.some(n=>!checks[r.owner+"/"+r.run]?.includes(n.id))} onClick={() => decide(r, true)}>승인 후 실행</button>
          <button onClick={() => decide(r, false)}>{tr("반려")}</button>
        </div>
      ))}
    </>
  );
}
