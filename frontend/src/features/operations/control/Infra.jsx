import { useState } from "react";
import { Servers, remote } from "../../dock/center/Bridge";
import { endpoints } from "../services/readings";
import { Create } from "../../integrations/builder/Studio";
import Feed, { Lines, sources } from "./Feed";
import { Choice } from "../../apps/collections/Records";
function Browse({ s, h }) {
  const [config, show] = useState({ server: s.id, question: "", minutes: 60, item: "" });
  return (
    <>
      <form
        className="wf-row"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.target);
          show({
            server: s.id,
            item: f.get("item") || "",
            question: f.get("q"),
            minutes: Number(f.get("minutes") || 60),
          });
        }}
      >
        {s.provider === "harbor" && (
          <input name="item" maxLength={200} placeholder="프로젝트/저장소 · 비워 두면 목록" />
        )}
        {s.provider === "victorialogs" && (
          <label>
            최근 몇 분<input name="minutes" defaultValue={60} type="number" min={1} max={1440} />
          </label>
        )}
        <input name="q" placeholder="로그 검색 또는 결과 필터" maxLength={160} />
        <button>조회</button>
      </form>
      <Feed config={config} />
      <details>
        <summary>이 조회를 위젯으로 저장</summary>
        <Create h={h} type="hub.inventory" config={config} title={s.name + " 탐색"} />
      </details>
    </>
  );
}
function Release({ s, h }) {
  const kube = s.provider === "kubernetes",
    argo = s.provider === "argocd";
  const [item, id] = useState(""),
    [kind, choose] = useState(kube ? "Deployment" : ""),
    [text, edit] = useState(""),
    [review, set] = useState(null),
    [restore, save] = useState(""),
    [check, confirm] = useState("");
  function reset() {
    edit("");
    save("");
    set(null);
    confirm("");
  }
  function run(stage) {
    h.perform(
      async () => {
        const d = await remote(s.id, "release", {
          item,
          question: kind,
          context: stage ? text : "",
          ...(stage === 2
            ? { flag: true, revision: review.revision, cursor: review.review, confirm: check }
            : {}),
        });
        if (!stage) {
          edit(d.text);
          save(d.restore);
          set(null);
        } else if (stage === 1) set(d);
        else reset();
      },
      stage === 2 ? "배포 요청을 보냈습니다. 서비스 상태를 확인하세요." : "",
    );
  }
  return (
    <div className="wa-stack">
      <small>
        관리자 제어를 허용한 연결에서만 사용할 수 있습니다.{" "}
        {kube
          ? "네임스페이스 내 이미지, 복제 수, 서비스 포트를 검토합니다."
          : argo
            ? "현재 Git 리비전으로 동기화하려면 sync 값을 true로 바꾸세요."
            : "Portainer의 단일 Compose 파일에서 이미지 버전을 바꿉니다. 환경 변수는 전송 화면에 표시하지 않습니다."}
      </small>
      {kube && (
        <Choice
          name="리소스 종류"
          list={[
            ["Deployment", "Deployment"],
            ["Service", "Service"],
          ]}
          empty=""
          value={kind}
          onChange={(t) => {
            reset();
            choose(t);
          }}
        />
      )}
      <input
        placeholder={kube ? "리소스 이름" : argo ? "애플리케이션 이름" : "스택 ID"}
        value={item}
        onChange={(e) => {
          reset();
          id(e.target.value);
        }}
      />
      <button disabled={!item} onClick={() => run(0)}>
        현재 설정 읽기
      </button>
      {(text || restore) && (
        <>
          <textarea
            aria-label="배포 YAML"
            rows={9}
            value={text}
            onChange={(e) => {
              set(null);
              edit(e.target.value);
            }}
          />
          {restore && (
            <button
              onClick={() => {
                edit(restore);
                set(null);
              }}
            >
              이전 배포 구성 불러오기
            </button>
          )}
          <button onClick={() => run(1)}>변경 비교{kube ? " · 서버 모의 적용" : ""}</button>
        </>
      )}
      {review && (
        <>
          <pre style={{ whiteSpace: "pre-wrap" }}>{review.diff}</pre>
          <input
            value={check}
            onChange={(e) => confirm(e.target.value)}
            placeholder={"승인하려면 " + s.name + " 입력"}
          />
          <button disabled={check !== s.name} onClick={() => run(2)}>
            검토한 변경 승인 및 적용
          </button>
        </>
      )}
    </div>
  );
}
function Lab() {
  const [raw, edit] = useState('{"rows":["demo · Healthy","demo-worker · Error"]}'),
    [filter, find] = useState("");
  let rows;
  try {
    const d = JSON.parse(raw);
    if (Array.isArray(d.rows) && d.rows.every((r) => typeof r === "string"))
      rows = d.rows.filter((v) => v.includes(filter));
  } catch {
    rows = null;
  }
  return (
    <>
      <small>시험 데이터만 사용하는 읽기 전용 위젯입니다. 서버 요청과 계정 저장은 실행하지 않습니다.</small>
      <textarea
        aria-label="시험 응답"
        maxLength={30000}
        rows={5}
        value={raw}
        onChange={(e) => edit(e.target.value)}
      />
      <input placeholder="시험 필터" value={filter} onChange={(e) => find(e.target.value)} />
      {rows ? <Lines rows={rows} /> : <small role="alert">rows 문자열 목록을 확인하세요.</small>}
    </>
  );
}
export default function Infra({ title, h }) {
  if (title.includes("시험")) return <Lab />;
  if (title.includes("배포"))
    return (
      <>
        <strong>Proxmox VE · 마이그레이션, 스냅샷, 백업, 복제</strong>
        {endpoints(h)
          .filter((s) => s.provider === "proxmox")
          .map((s) => (
            <button
              key={s.id}
              onClick={() => {
                h.setPanel("");
                h.openPve(s.id);
              }}
            >
              {s.name} 작업 관리
            </button>
          ))}
        <strong>Kubernetes · Compose · Argo CD</strong>
        <Servers kinds={["kubernetes", "portainer", "argocd"]}>{(s) => <Release h={h} s={s} />}</Servers>
      </>
    );
  return <Servers kinds={sources}>{(s) => <Browse h={h} s={s} />}</Servers>;
}
