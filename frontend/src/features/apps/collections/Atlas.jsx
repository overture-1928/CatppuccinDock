import { useRemote, Servers, QueryState } from "../../dock/center/Bridge";
import { useState } from "react";
import { Book, Records, Choice, choices, label, field, num, pick, opt, download } from "./Records";
import { addresses, paths, manual, moveReport } from "./atlas";
export default function Atlas({ h, title }) {
  return (
    <Book h={h} name="atlas">
      {(book) => (
        <div className="wa-stack">
          <Tools h={h} book={book} title={title} />
        </div>
      )}
    </Book>
  );
}
const vlan = num("VLAN · 미지정 0");
const resources = { cpu: num("CPU 코어", 1), ram: num("메모리 GiB", 1) };
function Machine({ book }) {
  return (
    <Records
      book={book}
      group="machines"
      title="장비"
      fields={{
        role: pick("종류", "서버|스위치|라우터|NAS|기타"),
        rack: opt("랙 위치"),
        ...resources,
        vlans: opt("VLAN 목록 · 쉼표 구분"),
      }}
    >
      {(v) => (
        <small>
          {v.role} · {v.rack} · {v.cpu} CPU · {v.ram} GiB · VLAN {v.vlans || "—"}
        </small>
      )}
    </Records>
  );
}
function Tools({ h, book, title }) {
  const d = book.data,
    hosts = choices(d.machines),
    guests = choices(d.instances),
    host = field("장비", hosts),
    guest = field("서비스", guests);
  const sensors = [
    ...h.monitors.map((m) => ({
      id: m.id,
      name: m.name,
      result: [m.state, m.ms != null ? m.ms + " ms" : ""].join(" "),
      bad: m.state === "down",
      at: m.at,
    })),
    ...h.probes.map((p) => ({
      id: p.id,
      name: p.config.name,
      result: p.state.invalid ? "원본 변경" : String(p.state.value ?? "—"),
      bad: p.state.invalid || p.state.active,
      at: p.state.at,
    })),
    ...h.services.map((s) => ({ ...s, result: s.error ? "오류" : s.at ? "정상" : "미측정", bad: s.error })),
  ];
  const [filter, select] = useState(""),
    [target, choose] = useState(""),
    [moving, move] = useState([]);
  const service = (v) => label(d.instances, v),
    machine = (v) => label(d.machines, v);
  const main = <Machine book={book} />;
  const intro = !d.instances.length && (
    <small>먼저 운영 → 통합 서비스 인벤토리에서 장비와 서비스를 등록하세요.</small>
  );
  if (title === "통합 서비스 인벤토리")
    return (
      <>
        {main}
        <input
          aria-label="인벤토리 검색"
          placeholder="서비스, 장비, 도메인"
          value={filter}
          onChange={(e) => select(e.target.value)}
        />
        <Records
          book={book}
          group="instances"
          title="서비스"
          rows={d.instances.filter((v) =>
            [v.name, v.domain, machine(v.host)].join(" ").toLowerCase().includes(filter.toLowerCase()),
          )}
          fields={{
            host,
            role: pick("실행 환경", "VM|컨테이너|프로세스"),
            ...resources,
            vlan,
            domain: opt("도메인"),
            service: opt("서비스 연동", choices(h.services)),
            metric: opt("관측 지표", choices(sensors)),
            needs: opt("의존 서비스", guests),
          }}
        >
          {(v) => (
            <>
              <span>
                {machine(v.host)} / {v.role} · {v.domain} · {v.cpu} CPU · {v.ram} GiB
              </span>
              {v.service && (
                <button onClick={() => h.setPanel("상태", v.service)}>
                  {label(h.services, v.service)} · 상태
                </button>
              )}
              {v.metric && (
                <small>
                  {label(sensors, v.metric)} · {sensors.find((x) => x.id === v.metric)?.result}
                </small>
              )}
              {v.needs && <small>의존 → {service(v.needs)}</small>}
            </>
          )}
        </Records>
      </>
    );
  if (title === "네트워크 배선도")
    return (
      <>
        {!hosts.length && main}
        <Choice name="장비 필터" empty="전체 장비" value={filter} onChange={select} list={hosts} />
        <Records
          book={book}
          group="wires"
          title="케이블"
          rows={d.wires.filter((v) => !filter || [v.left, v.right].includes(filter))}
          fields={{
            left: field("시작 장비", hosts),
            port: field("시작 포트"),
            right: field("도착 장비", hosts),
            target: field("도착 포트"),
            vlan,
          }}
        >
          {(v) => (
            <div className="wa-pair">
              <span>
                {machine(v.left)} · {v.port}
              </span>
              <b>⟷ {v.vlan ? "VLAN " + v.vlan : ""} ⟷</b>
              <span>
                {machine(v.right)} · {v.target}
              </span>
            </div>
          )}
        </Records>
      </>
    );
  if (title === "IP 주소 관리")
    return (
      <>
        <Records book={book} title="서브넷" group="nets" fields={{ cidr: field("IPv4 CIDR") }}>
          {(n) => {
            const a = addresses(n, d.ips);
            return (
              <>
                <span>
                  {n.cidr} · {a.taken} / {a.size} 사용 · 빈 주소 {a.size - a.taken}
                </span>
                <progress value={a.taken} max={a.size} />
                {a.conflicts.map((items) => (
                  <small key={items[0].id} role="alert">
                    충돌 {items[0].ip} · {items.map((x) => x.name).join(", ")}
                  </small>
                ))}
                <div className="wf-row">
                  {a.free.map((ip) => (
                    <button
                      key={ip}
                      onClick={() => {
                        select(n.id);
                        choose(ip);
                      }}
                    >
                      {ip}
                    </button>
                  ))}
                </div>
              </>
            );
          }}
        </Records>
        <Choice
          name="주소 범위"
          list={choices(d.nets)}
          value={filter}
          onChange={(id) => {
            select(id);
            choose("");
          }}
          empty="전체 서브넷"
        />
        {target && <small>{target} 선택됨 · 주소 추가로 등록하세요.</small>}
        <Records
          key={filter + target}
          book={book}
          group="ips"
          title="주소"
          rows={d.ips.filter((v) => !filter || v.net === filter)}
          seed={{ net: filter || d.nets[0]?.id || "", ip: target }}
          after={() => choose("")}
          fields={{
            net: field("소속 서브넷", choices(d.nets)),
            ip: field("IPv4"),
            status: pick("용도", "할당|예약"),
            host: opt("대상 장비", hosts),
          }}
        >
          {(v) => (
            <span>
              {v.ip} · {v.status} · {machine(v.host)}
            </span>
          )}
        </Records>
      </>
    );
  if (title === "스토리지 구성도") {
    const opts = choices(d.volumes);
    return (
      <>
        {intro}
        <Records
          book={book}
          group="volumes"
          title="저장소"
          fields={{
            host,
            role: pick("계층", "디스크|풀|데이터셋|볼륨"),
            parent: opt("원본 저장소", opts),
            extra: opt("두 번째 원본", opts),
            size: num("용량 GiB"),
            used: num("사용 GiB"),
            guest: opt("연결 서비스", guests),
          }}
        >
          {(v) => (
            <>
              {paths(d, v).map((path, i) => (
                <div className="wa-pair" key={i}>
                  {machine(v.host)} · {path} {v.guest && "→ " + service(v.guest)}
                </div>
              ))}
              <progress max={v.size || 1} value={v.used} />
              <small>
                {v.role} · {v.used} / {v.size} GiB
              </small>
            </>
          )}
        </Records>
      </>
    );
  }
  if (title === "다중 지점 모니터링")
    return (
      <>
        {intro}
        <small>
          같은 서비스에 서로 다른 관측 서버, 북마크 모니터 또는 지표를 연결하세요. 아래 시각은 연결별 마지막
          확인 시각입니다.
        </small>
        <Choice name="비교할 서비스" value={filter} list={guests} onChange={select} empty="전체" />
        <Records
          book={book}
          group="observers"
          title="관측 지점"
          rows={d.observers.filter((x) => !filter || x.guest === filter)}
          fields={{ guest, source: field("관측 원본", choices(sensors)) }}
        >
          {(v) => {
            const s = sensors.find((x) => x.id === v.source);
            return (
              <div className="wa-pair" data-alert={s?.bad}>
                <b>{service(v.guest)}</b>
                {s?.name} · {s?.result || "미연결"}
                <small>{s?.at ? new Date(s.at * 1000).toLocaleString() : "미측정"}</small>
              </div>
            );
          }}
        </Records>
      </>
    );
  if (title === "컨테이너 업데이트 관리")
    return (
      <>
        {intro}
        {h.services.some((s) => ["docker", "portainer"].includes(s.provider)) && (
          <Servers kinds={["docker", "portainer"]}>
            {(s) => (
              <Running
                s={s}
                onPick={(v) => {
                  select(v.image);
                  choose(v.digest);
                }}
              />
            )}
          </Servers>
        )}
        {filter && <small>{filter} 선택됨 · 업데이트 추가를 누르세요.</small>}
        <small>이미지별 변경과 적용 순서를 기록합니다. 적용 상태는 직접 배포 후 갱신하세요.</small>
        <Records
          book={book}
          key={filter + target}
          seed={
            filter
              ? { name: filter.slice(-80), image: filter.slice(0, 180), tag: (target || filter).slice(-80) }
              : {}
          }
          group="releases"
          title="업데이트"
          rows={[...d.releases].sort((a, b) => a.step - b.step)}
          fields={{
            guest,
            image: field("이미지"),
            tag: field("실행 버전"),
            next: field("대상 버전"),
            step: num("적용 순서", 1),
            state: pick("배포 단계", "검토|승인|적용|보류"),
          }}
          note="변경 내용과 복구 계획"
        >
          {(v, update) => (
            <>
              <span>
                {v.step} · {service(v.guest)} · {v.image} {v.tag} → {v.next}
              </span>
              <Choice
                name="처리 상태"
                value={v.state}
                onChange={(state) => update({ state })}
                empty=""
                list={pick("", "검토|승인|적용|보류").type}
              />
            </>
          )}
        </Records>
      </>
    );
  if (title === "서버 이전 시뮬레이션") {
    const dest = d.machines.find((x) => x.id === target),
      rep = dest && moveReport(d, dest, moving);
    return (
      <>
        {intro}
        <Choice name="이전할 장비" list={hosts} value={target} onChange={choose} />
        {d.instances
          .filter((x) => x.host !== target)
          .map((x) => (
            <div key={x.id}>
              <label>
                <input
                  type="checkbox"
                  checked={moving.includes(x.id)}
                  onChange={(e) =>
                    move(e.target.checked ? [...moving, x.id] : moving.filter((k) => k !== x.id))
                  }
                />
                {x.name} · {machine(x.host)}
              </label>
            </div>
          ))}
        {rep && (
          <>
            <div className="wa-pair">
              CPU {rep.cpu} / {dest.cpu} · 메모리 {rep.ram} / {dest.ram} GiB
            </div>
            {rep.issues.length ? (
              rep.issues.map((s, i) => (
                <small role="alert" key={i}>
                  {s}
                </small>
              ))
            ) : (
              <small>등록한 자원과 네트워크 조건에 맞습니다.</small>
            )}
          </>
        )}
      </>
    );
  }
  const md = manual(d, h.services);
  return (
    <>
      <button onClick={() => download("homelab.md", md)}>구성 문서 내려받기</button>
      <pre>{md}</pre>
    </>
  );
}
function Running({ s, onPick }) {
  const q = useRemote(s.id, "containers");
  return (
    <details>
      <summary>컨테이너와 실행 이미지 · {q.data?.rows.length || 0}</summary>
      <QueryState query={q} />
      <button onClick={() => q.refetch()}>새로고침</button>
      {q.data?.rows.map((v) => (
        <div key={v.id} className="wa-pair">
          <small>
            {v.name} · {v.state} · {v.image}
          </small>
          <button onClick={() => onPick(v)}>실행 버전 가져오기</button>
        </div>
      ))}
    </details>
  );
}
