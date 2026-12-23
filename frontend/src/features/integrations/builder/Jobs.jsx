import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser, confirmText} from "../../../shared/core/confirm";
import { useState } from "react";
import { write } from "../../dock/center/useHub";
import { Book, Records, Choice, choices, field, num, opt } from "../../apps/collections/Records";
import { Servers, useRemote, QueryState } from "../../dock/center/Bridge";
import { toggle, fallout } from "../bindings/logic";
import { references } from "./rules";
import { go } from "./deck";
import { useTasks } from "./Tasks";
import { Spec } from "./Spec";
const states = {
  verifying:"결과 검증 중",
  pending: "승인 대기",
  ready: "실행 대기",
  running: "진행 중",
  stopping: "현재 단계 후 취소",
  cancelled: "취소",
  complete: "완료",
  failed: "확인 필요",
  armed: "경보 대기",
};
const actions = { restart: "재시작", start: "시작", stop: "중지" };
function Queue({ h, onlyPolicy = false }) {
  const { browser, query, uploads, items } = useTasks(h, true);
  const rows = items.filter((v) => !onlyPolicy || v.probe);
  function change(path, body, method) {
    h.perform(async () => {
      await write(path, body, method);
      await query.refetch();
    });
  }
  return (
    <div className="wa-list">
      <QueryState query={query} />
      {!onlyPolicy && (
        <>
          {browser.map((v, i) => (
            <article key={i}>
              {v.name}
              <progress />
              <button onClick={() => v.controller.abort()}>요청 중지</button>
            </article>
          ))}
          {uploads.map((v) => (
            <article key={v.id}>
              {v.name}
              {v.verify&&<small>컨테이너 상태{v.probe?"와 마지막 단계의 새 경보 판정":""}를 최대 3분간 확인합니다. 실패 시 알림을 남기고 중단합니다.</small>}
            <progress value={v.parts.length} max={Math.max(1, Math.ceil(v.size / v.chunk))} />
              <button
                onClick={async () =>
                  await askUser("미완료 조각을 삭제할까요?") && change("transfers/" + v.id, undefined, "DELETE")
                }
              >
                전송 취소
              </button>
            </article>
          ))}
        </>
      )}
      {!rows.length && !uploads.length && !browser.length && <small>등록된 작업이 없습니다.</small>}
      {rows.map((v) => (
        <details key={v.id}>
          <summary>
            {v.name} · {states[v.state]} · {v.done}/{v.steps.length}
          </summary>
          <div className="wa-stack">
            <p>
              {h.services.find((s) => s.id === v.server)?.name} · {actions[v.action]} · {v.reason}
            </p>
            {v.probe && (
              <small>
                반복 승인 · {v.condition.name} 발생 시 · 최소 {v.cooldown / 60}분 간격
              </small>
            )}
            {v.steps.map((r) => (
              <small key={r.id}>
                {r.project} / {r.name} · {r.state} · {r.image}
              {["before","after"].map(k=>r[k]&&<span key={k}><br/>{k==="before"?"변경 전":"변경 후"} · {r[k].state||"미확인"} {r[k].status} · 메모리 {r[k].memory==null?"—":(r[k].memory/1048576).toFixed(1)+" MiB"} · CPU 누계 {r[k].cpu==null?"—":(r[k].cpu/1e9).toFixed(2)+" s"}</span>)}
              </small>
            ))}
            <progress value={v.done} max={v.steps.length} />
            {v.state === "pending" && (
              <button
                onClick={async () => {
                  const confirm = await confirmText("승인할 계획 이름을 입력하세요.", v.name);
                  if (confirm) change("wave/jobs/" + v.id, { action: "approve", confirm });
                }}
              >
                검토 후 승인
              </button>
            )}
            {["pending", "armed", "ready", "running","verifying"].includes(v.state) && (
              <button onClick={() => change("wave/jobs/" + v.id, { action: "cancel" })}>계획 취소</button>
            )}
            {v.history.map((m, i) => (
              <small key={i}>
                {new Date(m.at * 1000).toLocaleString()} · {m.text}
              </small>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
function Capacity({ book, h }) {
  const { pools, holds } = book.data;
  const resources = { cpu: num("vCPU", 1), ram: num("메모리 GiB", 1), disk: num("디스크 GiB", 1) };
  const now = new Date(),
    [time, set] = useState(new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
  return (
    <>
      <label>
        가용량 기준 시각
        <DateField type="datetime-local" value={time} onChange={(e) => set(e.target.value)} />
      </label>
      <Records
        book={book}
        group="pools"
        title="자원 풀"
        fields={{ host: opt("서버", choices(h.services)), ...resources }}
      >
        {(p) => {
          const busy = holds.filter((v) => v.pool === p.id && v.start <= time && v.end > time);
          return (
            <small>
              남은 용량 ·{" "}
              {Object.entries(resources)
                .map(([key, f]) => f.name + " " + (p[key] - busy.reduce((s, v) => s + v[key], 0)).toFixed(1))
                .join(" · ")}
            </small>
          );
        }}
      </Records>
      <Records
        book={book}
        group="holds"
        title="예약"
        canAdd={!!pools.length}
        fields={{
          pool: field("자원 풀", choices(pools)),
          start: field("시작", "datetime-local"),
          end: field("종료", "datetime-local"),
          ...resources,
        }}
      >
        {(v) => (
          <small>
            {pools.find((p) => p.id === v.pool)?.name} · {v.start} ~ {v.end} · CPU {v.cpu} / RAM {v.ram} /
            디스크 {v.disk}
          </small>
        )}
      </Records>
    </>
  );
}
function Compose({ h, s, policy, nodes }) {
  const q = useRemote(s.id, "containers", {}, 30000);
  const [project, pick] = useState(""),
    [ids, select] = useState([]),
    [action, set] = useState("restart"),
    [name, edit] = useState(""),
    [reason, explain] = useState(""),
    [probe, alarm] = useState(""),
    [cooldown, delay] = useState(30);
  const rows = q.data?.rows || [],
    projects = [...new Set(rows.map((r) => r.project).filter(Boolean))];
  const relevant = rows.filter((r) => !project || r.project === project);
  const detail = useRemote(ids.length === 1 ? s.id : "", "configuration", { item: ids[0] });
  const affected = [
    ...new Set(
      nodes
        .filter((v) => v.runtime === s.id && ids.includes(v.target))
        .flatMap((v) => fallout(nodes, v.id).map((n) => n.name)),
    ),
  ];
  async function submit() {
    if (
      await h.perform(
        () =>
          write("wave/jobs", {
            server: s.id,
            revision: q.data.revision,
            items: ids,
            action,
            name,
            reason,
            verify:true,
            probe: policy ? probe : null,
            cooldown: cooldown * 60,
          }),
        "승인 대기 목록에 등록했습니다.",
      )
    ) {
      select([]);
      go(h, "운영", "작업과 변경 승인");
    }
  }
  return (
    <div className="wa-stack">
      <QueryState query={q} />
      <Choice
        name="프로젝트"
        list={projects.map((v) => [v, v])}
        value={project}
        onChange={(v) => {
          pick(v);
          select([]);
        }}
        empty="모든 컨테이너"
      />
      <div className="un-picks">
        {relevant.map((r) => (
          <label key={r.id}>
            <input type="checkbox" checked={ids.includes(r.id)} onChange={() => select(toggle(ids, r.id))} />
            {r.service || r.name} · {r.state} · {r.image}
          </label>
        ))}
      </div>
      {ids.length === 1 && (
        <>
          <QueryState query={detail} />
          {detail.data?.rows.map((r) => (
            <small key={r.id}>
              네트워크 {r.network} · 포트 {r.ports?.join(", ")} · 재시작 {r.restart} · 환경 변수 이름{" "}
              {r.keys?.join(", ")}
            </small>
          ))}
        </>
      )}
      {!policy && (
        <Spec h={h} current={relevant.map((r) => ({ ...r, name: r.service || r.name }))} kind="compose" />
      )}
      {q.data && !q.data.controls ? (
        <small>조회 전용입니다. 관리자 동작을 허용한 연결에서 계획을 등록할 수 있습니다.</small>
      ) : (
        <>
          {policy && (
            <>
              <Choice
                name="발동 경보"
                value={probe}
                list={h.probes.map((v) => [v.id, v.config.name])}
                onChange={alarm}
              />
              <label>
                최소 간격(분)
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={cooldown}
                  onChange={(e) => delay(+e.target.value)}
                />
              </label>
            </>
          )}
          <Choice
            name="동작"
            list={Object.entries(actions).filter(([k]) => !policy || k !== "stop")}
            value={action}
            onChange={set}
            empty=""
          />
          <input placeholder="변경 계획 이름" value={name} onChange={(e) => edit(e.target.value)} />
          <input placeholder="목적과 복구 절차" value={reason} onChange={(e) => explain(e.target.value)} />
          <small>
            선택 순서로 실행 · {ids.map((k) => rows.find((v) => v.id === k)?.name || "대상 변경").join(" → ")}
          </small>
          <small>영향 범위 · {affected.join(", ") || "서비스 경로에 연결된 항목 없음"}</small>
          <button
            disabled={!ids.length || !name.trim() || (policy && !probe) || !q.data?.controls}
            onClick={submit}
          >
            승인 요청 등록
          </button>
        </>
      )}
    </div>
  );
}
function Topology({ h, nodes }) {
  const [id, set] = useState(h.services.some((s) => s.id === h.server) ? h.server : "");
  const services = h.services.filter((s) => !id || s.id === id);
  const server = h.services.find((s) => s.id === id);
  const kind = server?.provider,
    docker = ["docker", "portainer"].includes(kind);
  const q = useRemote(
    docker || kind === "kubernetes" ? id : "",
    docker ? "containers" : "explore",
    {},
    30000,
  );
  return (
    <div className="wa-stack">
      <Choice name="중심 서버" list={choices(h.services)} value={id} onChange={set} empty="전체" />
      {services.map((s) => {
        const profiles = h.deck.profiles.filter((p) => p.servers.includes(s.id));
        const links = h.links.filter(
          (l) => h.extra.bindings?.[l.id]?.includes(s.id) || profiles.some((p) => p.link === l.id),
        );
        const related = h.widgets.filter(
          (w) => references(w).includes(s.id) || profiles.some((p) => p.widgets.includes(w.id)),
        );
        const graph = nodes.filter((v) => v.service === s.id || v.runtime === s.id);
        return (
          <div className="un-topology" key={s.id}>
            <small>
              {[...profiles.map((p) => p.cluster), ...links.map((l) => l.title)]
                .filter(Boolean)
                .join(" · ") || "연동"}
            </small>
            <button onClick={() => set(s.id)} data-error={!!s.error}>
              {s.name}
              <small>{s.error ? "오류" : s.at ? "정상" : s.provider}</small>
            </button>
            <small>
              {[
                ...related.map((w) => w.name),
                ...graph.map((v) => v.name),
                ...h.monitors.filter((m) => links.some((l) => m.links.includes(l.id))).map((m) => m.name),
              ].join(" · ") || "—"}
            </small>
          </div>
        );
      })}
      <QueryState query={q} />
      {(q.data?.rows || q.data?.items || []).map((v) => (
        <small key={v.id || v.detail + v.name}>
          {v.project || v.detail} → {v.service || v.deploy?.join(", ")} → {v.name} · {v.state}
        </small>
      ))}
      {id && <button onClick={() => h.setPanel("상태", id)}>측정값 확인</button>}
    </div>
  );
}
export default function Jobs({ h, title }) {
  const policy = title.includes("복구");
  if (title.includes("승인"))
    return (
      <>
        <Queue h={h} />
        <button onClick={() => go(h, "운영", "Docker Compose 관리")}>변경 계획 만들기</button>
      </>
    );
  if (title.includes("예약"))
    return (
      <Book name="capacity" h={h}>
        {(book) => <Capacity book={book} h={h} />}
      </Book>
    );
  return (
    <Book name="operations-map" h={h}>
      {(book) =>
        title.includes("토폴로지") ? (
          <Topology h={h} nodes={book.data.nodes} />
        ) : (
          <>
            {policy && <Queue h={h} onlyPolicy />}
            <Servers kinds={["docker", "portainer"]}>
              {(s) => <Compose s={s} h={h} nodes={book.data.nodes} policy={policy} />}
            </Servers>
          </>
        )
      }
    </Book>
  );
}
