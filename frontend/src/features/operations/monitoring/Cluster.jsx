import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter } from "../../dock/center/useHub";
import { useReading, endpoints } from "../../dock/center/Surface";
import { Pick } from "../../dock/panels/Shared";
import { stamp } from "../../dock/panels/logic";
import { newKey } from "../../studio/core";
import { gib, evacuate, allocation } from "./fleet";
const label = {
  node: "호스트",
  maxcpu: "CPU",
  maxmem: "메모리",
  maxdisk: "디스크",
  name: "이름",
  parent: "상위 장비",
  address: "주소",
  specs: "사양",
  system: "운영체제",
  version: "버전",
  inventory: "인벤토리",
  kind: "종류",
};
const num = (n) => n.toLocaleString(displayLocale(), { maximumFractionDigits: 2 });
const show = (k, v) =>
  v == null || v === "" ? "—" : ["maxmem", "maxdisk"].includes(k) ? num(v / gib) + " GiB" : v;
function History({ records }) {
  const [filter, set] = useState("");
  const visible = (records || []).filter((r) =>
    (r.name + " " + r.key).toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <details className="hz-box">
      <summary>자산 변경 기록 · {visible.length}{tr("건")}</summary>
      <input placeholder="장비 이름이나 ID" value={filter} onChange={(e) => set(e.target.value)} />
      {visible.slice(0, 100).map((r, i) => (
        <details key={i}>
          <summary>
            {stamp(r.at)} · {r.name} · {r.action}
          </summary>
          <small>{r.key}</small>
          {Object.entries(r.changes).map(([k, [a, b]]) => (
            <p key={k}>
              {label[k]} · {show(k, a)} → {show(k, b)}
            </p>
          ))}
        </details>
      ))}
    </details>
  );
}
function Bind({ source, item, items }) {
  const h = useCenter(),
    client = useQueryClient();
  const assets = h.extra.assets,
    ref = source.id + ":" + item.id,
    linked = assets.find((v) => v.inventory === ref),
    matches = assets.filter((v) => !v.inventory && v.name.toLowerCase() === item.name.toLowerCase());
  const [picked, choose] = useState("");
  const old = linked || matches.find((v) => v.id === picked);
  const host = assets.find((v) => v.inventory === source.id + ":node/" + item.node);
  const patch = {
    name: item.name.slice(0, 80),
    kind: { node: "서버", qemu: "VM", lxc: "컨테이너" }[item.type],
    inventory: ref,
    service: source.id,
    specs: [
      item.maxcpu + " CPU",
      num(item.maxmem / gib) + " GiB RAM",
      num(item.maxdisk / gib) + " GiB 디스크",
    ].join(" · "),
  };
  if (host && item.type !== "node" && host.id !== old?.id) patch.parent = host.id;
  async function save() {
    const next = old
      ? assets.map((a) => (a === old ? { ...old, ...patch } : a))
      : [...assets, { ...patch, id: newKey() }];
    if (await h.saveExtra({ assets: next }))
      client.invalidateQueries({ queryKey: ["fleet-history", h.owner] });
  }
  return (
    <div className="hz-box">
      <b>
        {item.name} · {item.id}
      </b>
      {!linked && !!matches.length && (
        <>
          <small>같은 이름이 있습니다. 연결 대상을 고르거나 별도 장비로 등록하세요.</small>
          <Pick
            label="동명 자산 검토"
            items={matches.map((v) => ({ id: v.id, name: v.id + " · " + (v.address || v.kind) }))}
            value={picked}
            set={choose}
            empty="별도 등록"
          />
        </>
      )}
      {old && (
        <small>
          {old.id} · 기존 {old.specs || "사양 없음"}
        </small>
      )}
      <p>반영할 사양 · {patch.specs}</p>
      <small>
        호스트 {item.node}
        {item.type !== "node" && !host ? " · 상위 장비를 먼저 등록하면 자동 연결됩니다." : ""}
      </small>
      {items.filter((x) => x.name === item.name).length > 1 && (
        <small>동명 리소스가 있습니다. 원본 ID를 확인하세요.</small>
      )}
      <button disabled={h.busy} onClick={save}>
        {old ? "기존 자산에 반영" : "다른 자산으로 등록"}
      </button>
    </div>
  );
}
function Cluster({ source }) {
  const h = useCenter(),
    q = useReading(source),
    inventory = q.data?.inventory;
  const [key, select] = useState(""),
    [exclude, pick] = useState(""),
    [reserve, change] = useState(10);
  const log = useQuery({
    queryKey: ["fleet-history", h.owner, source.id, q.dataUpdatedAt],
    queryFn: () => api("hub/fleet/history?server=" + encodeURIComponent(source.id)),
    enabled: !!inventory,
  });
  if (!inventory)
    return <button onClick={() => q.refetch()}>{q.error?.message || "Proxmox 자산 확인 중…"}</button>;
  const list = [...inventory.nodes, ...inventory.guests],
    items = list.map((n) => ({ id: n.id, name: n.id + " · " + n.name }));
  const item = list.find((v) => v.id === key) || list[0];
  const stats = inventory.guests.map((g) => ({ g, result: allocation(g, log.data?.stats?.[g.id]) }));
  return (
    <>
      <small>
        연결과 리소스 ID를 기준으로 수집합니다. 노드 범위·서버 주소·인증 대상 변경 시 이력을 새로 시작합니다.
        최대 1,000개 리소스의 변경 800건을 보관합니다.
      </small>
      {log.data?.truncated && <small>표시 한도를 넘어 일부 변경 내역이 빠질 수 있습니다.</small>}
      <Pick label="인벤토리 원본" items={items} value={item?.id || ""} set={select} />
      {item && <Bind key={item.id} source={source} item={item} items={list} />}
      <History records={log.data?.entries} />
      <details className="hz-box">
        <summary>노드 제외 가상 배치</summary>
        <small>
          기존 예약량과 실사용량 중 큰 쪽을 차감하고 메모리가 큰 VM부터 남는 자원이 적은 노드에 넣어봅니다.
          공유 스토리지 호환성은 별도 확인이 필요합니다. 실제 이전 명령은 보내지 않습니다.
        </small>
        <Pick
          label="제외할 노드"
          value={exclude}
          set={pick}
          items={inventory.nodes.map((n) => ({ id: n.node, name: n.node }))}
          empty="노드 선택"
        />
        <label>
          예비 용량 · {reserve}%
          <input type="range" min={0} max={60} value={reserve} onChange={(e) => change(+e.target.value)} />
        </label>
        {exclude &&
          evacuate(inventory, exclude, reserve).map(({ g, error, target }) => (
            <p key={g.id}>
              {g.name} · {g.id} → {target || error}
            </p>
          ))}
      </details>
      <details className="hz-box">
        <summary>최근 7일 자원 제안 · {stats.length}{tr("개")}</summary>
        <small>
          가동 중 표본 5개 이상부터 최고치에 20% 여유를 둡니다. 관측 사이의 부하 급증은 포함되지 않습니다.
          변경은 서버에서 따로 검토하세요.
        </small>
        {stats.map(({ g, result }) => (
          <details key={g.id}>
            <summary>
              {g.name} · {g.id} · {result ? result.days + "일 " + result.n + "개 표본" : "관측 대기"}
            </summary>
            {result?.values.map((v) => (
              <p key={v.unit}>
                {v.unit} · 예약 {num(v.limit)} / 평균 {num(v.average)} / 최대 {num(v.peak)}
                <br />
                {!v.usable
                  ? "자료 부족"
                  : v.warning
                    ? "최대 부하 시 여유 부족 · 권장 " + num(v.target)
                    : "검토값 " + num(v.target) + " · 회수 가능 " + num(v.save)}
              </p>
            ))}
          </details>
        ))}
      </details>
    </>
  );
}
export function Inventory() {
  const h = useCenter(),
    servers = endpoints(h).filter((s) => s.provider === "proxmox");
  const [id, set] = useState("");
  const q = useQuery({
    queryKey: ["fleet-history", h.owner, "local", h.extra.assets],
    queryFn: () => api("hub/fleet/history"),
  });
  const server = servers.find((v) => v.id === id) || servers[0];
  return (
    <div className="dk-body">
      <strong>등록한 장비 · {h.extra.assets.length}대</strong>
      <History records={q.data?.entries} />
      <Pick label="Proxmox 연결" items={servers} value={server?.id || ""} set={set} empty="연결 선택" />
      {server ? (
        <Cluster key={server.id} source={server} />
      ) : (
        <small>연결을 추가하면 VM의 이동, 사양과 가상 배치를 볼 수 있습니다.</small>
      )}
    </div>
  );
}
