import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { newKey } from "../../studio/core";
import { stamp, localStamp } from "../../dock/panels/logic";
import { Pick } from "../../dock/panels/Shared";
import { Multi } from "../../dock/appearance/Customize";
import { Journal, Link, Text, external, seconds, now, minutes } from "../../workspace/research/Journal";
import { windowEnd, previewState, contractChecks } from "./engineering";

function Windows({ h, data, save }) {
  const [w, set] = useState({
    title: "",
    start: localStamp(),
    build: 10,
    approval: 5,
    maintenance: 0,
    rollback: 15,
  });
  const [p, edit] = useState({
    project: "",
    pr: "",
    url: "",
    owner: "",
    status: "open",
    deployment: "",
    expiry: localStamp(Date.now() + 86400000),
  });
  const labels = { build: "빌드", approval: "승인 대기", maintenance: "정기 점검", rollback: "복구 여유" };
  const window = {
    title: w.title,
    id: newKey(),
    start: seconds(w.start),
    ...Object.fromEntries(Object.keys(labels).map((k) => [k, w[k] * 60])),
  };
  const history = data.jobs.filter((r) => r.project === w.title && r.duration);
  const total = windowEnd(window);
  const [watch, setTime] = useState(false);
  return (
    <div className="hz-box">
      <strong>예상 배포 시간</strong>
      <small>브라우저 현지 시각으로 입력합니다. 저장하면 캘린더에는 독의 시간대로 표시됩니다.</small>
      <Text label="배포 프로젝트" field="title" val={w} update={set} max={80} />
      <Text label={tr("시작 시각")} field="start" val={w} update={set} kind="datetime-local" />
      <button onClick={() => set({ ...w, start: localStamp() })}>지금 시작 기준</button>
      {!!history.length && (
        <button
          onClick={() =>
            set({ ...w, build: Math.ceil(history.reduce((s, v) => s + v.duration, 0) / history.length / 60) })
          }
        >
          저장된 빌드 평균 사용 · {history.length}{tr("건")}
        </button>
      )}
      <div className="hz-line hz-lens">
        {Object.entries(labels).map(([k, v]) => (
          <Text key={k} label={v + "(분)"} val={w} field={k} update={set} kind="number" />
        ))}
      </div>
      <b>
        {w.start && stamp(total)} 종료 예상 · {minutes(total - window.start)}
      </b>
      <button
        disabled={h.busy || !w.title.trim() || !w.start || total <= window.start}
        onClick={() => save({ windows: [window, ...data.windows] })}
      >
        캘린더에 배포 시간 표시
      </button>
      {data.windows.map((r) => (
        <div key={r.id} className="hz-line">
          <small>
            {r.title} · {stamp(r.start)} – {stamp(windowEnd(r))}
          </small>
          <button onClick={() => save({ windows: data.windows.filter((v) => v.id !== r.id) })}>
            배포 표시 제거
          </button>
        </div>
      ))}
      <strong>리뷰용 임시 환경</strong>
      <small>작업 종료 시 정리 후보로 표시합니다. 시험 환경은 변경하지 않습니다.</small>
      <label>
        <input type="checkbox" checked={watch} onChange={(e) => setTime(e.target.checked)} />
        정리 후보만 보기
      </label>
      {data.previews
        .filter((v) => !watch || v.status !== "open")
        .map((v) => (
          <div key={v.id} className="hz-box">
            <b>
              <Link url={v.url}>
                {v.project} · {v.pr}
              </Link>
            </b>
            <small>
              {v.owner} · {stamp(v.expiry)}까지 · {v.deployment} · {previewState(v, now())}
            </small>
            <div className="hz-line">
              <button onClick={() => edit({ ...v, expiry: localStamp(v.expiry * 1000) })}>
                환경 기록 편집
              </button>
              <button onClick={() => save({ previews: data.previews.filter((a) => a.id !== v.id) })}>
                목록에서 제거
              </button>
            </div>
          </div>
        ))}
      <div className="hz-line hz-lens">
        {Object.entries({
          project: "임시 환경 프로젝트",
          pr: "PR 번호",
          url: "시험 주소",
          owner: "담당자",
          expiry: "사용 기한",
          deployment: "마지막 배포 상태",
        }).map(([k, label]) => (
          <Text
            key={k}
            field={k}
            val={p}
            update={edit}
            label={label}
            kind={k === "expiry" ? "datetime-local" : "text"}
            max={k === "url" ? 1000 : k === "project" ? 80 : 180}
          />
        ))}
      </div>
      <Pick
        label="리뷰 상태"
        value={p.status}
        set={(status) => edit({ ...p, status })}
        items={[
          { id: "open", name: "진행 중" },
          { id: "merged", name: "병합 완료" },
          { id: "closed", name: "종료" },
        ]}
      />
      <button
        disabled={
          h.busy || !p.expiry || !external(p.url) || ![p.project, p.pr, p.owner].every((v) => v.trim())
        }
        onClick={async () => {
          if (
            await save({
              previews: [
                { ...p, id: p.id || newKey(), expiry: seconds(p.expiry) },
                ...data.previews.filter((v) => v.id !== p.id),
              ],
            })
          )
            edit({ ...p, id: undefined, pr: "", url: "", status: "open", deployment: "" });
        }}
      >
        임시 환경 저장
      </button>
    </div>
  );
}
function ContractEditor({ h, data, save }) {
  const [draft, set] = useState({
    project: "",
    environment: "계약",
    key: "",
    kind: "문자",
    present: true,
    version: "",
  });
  const envs = ["계약", "개발", "시험", "운영"];
  const choices = (rows) => rows.map((id) => ({ id, name: id }));
  const match = (v) =>
    v.project === draft.project && v.key === draft.key && v.environment === draft.environment;
  const existing = data.contracts.find(match);
  return (
    <div className="hz-box">
      <small>
        계약에 필수 키를 등록하고 환경별로 타입과 버전만 기록하세요. 비밀 항목은 존재 여부만 비교합니다. 환경
        파일과 실제 값을 입력하지 마세요.
      </small>
      <div className="hz-line hz-lens">
        <Text label="설정 프로젝트" val={draft} update={set} field="project" max={80} />
        <Text label="환경 키" field="key" val={draft} update={set} max={80} />
        <Pick
          label="검사 환경"
          value={draft.environment}
          set={(environment) => set({ ...draft, environment })}
          items={choices(envs)}
        />
        <Pick
          label="설정 타입"
          value={draft.kind}
          set={(kind) => set({ ...draft, kind, version: "" })}
          items={choices(["문자", "정수", "참거짓", "비밀", "주소"])}
        />
        {draft.kind !== "비밀" && (
          <Text label="계약 버전" field="version" val={draft} update={set} max={32} />
        )}
      </div>
      {draft.environment !== "계약" && (
        <label>
          <input
            type="checkbox"
            checked={draft.present}
            onChange={(e) => set({ ...draft, present: e.target.checked })}
          />
          키 있음
        </label>
      )}
      <div className="hz-line">
        <button
          disabled={h.busy || !draft.project.trim() || !/^[a-zA-Z_][a-zA-Z0-9_.-]{0,79}$/.test(draft.key)}
          onClick={() =>
            save({
              contracts: [
                {
                  project:draft.project,key:draft.key,kind:draft.kind,environment:draft.environment,version:draft.version,
                  id: existing?.id || newKey(),
                  present: draft.environment === "계약" || draft.present,
                },
                ...data.contracts.filter((v) => !match(v)),
              ],
            })
          }
        >
          {existing ? "키 정보 변경" : "키 정보 등록"}
        </button>
        {existing && (
          <button onClick={() => save({ contracts: data.contracts.filter((v) => !match(v)) })}>
            등록 삭제
          </button>
        )}
      </div>
      {contractChecks(data.contracts).map((v) => (
        <div className="hz-box" key={v.id}>
          <button onClick={() => set(v)}>
            {v.project} · {v.key} · {v.kind} {v.version}
          </button>
          <div className="hz-line">
            {v.checks.map((check, i) => (
              <button
                key={i}
                onClick={() =>
                  set(
                    data.contracts.find(
                      (r) => r.project === v.project && r.key === v.key && r.environment === envs[i + 1],
                    ) || { ...v, environment: envs[i + 1] },
                  )
                }
              >
                {envs[i + 1]} · {check}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
function Transfer({ h, data, save }) {
  const fresh = { project: "", repository: "", docs: [], servers: [], checklist: [], done: [] };
  const [d, set] = useState(fresh);
  const [text, type] = useState("");
  function load(v) {
    set(v);
    type(v.checklist.join("\n"));
  }
  const list = [
    ...new Set(
      text
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ];
  const entries = data.handovers;
  return (
    <div className="hz-box">
      <b>프로젝트별 시작 순서</b>
      {entries.map((v) => (
        <details key={v.project}>
          <summary>
            {v.project} · {v.done.length} / {v.checklist.length}
          </summary>
          <div className="hz-box">
            <Link url={v.repository}>저장소</Link>
            {v.docs.map((id) => {
              const b = h.links.find((b) => b.id === id);
              return b ? (
                <Link url={b.url} key={id}>
                  {b.title}
                </Link>
              ) : (
                <small key={id}>끊어진 문서</small>
              );
            })}
            {v.servers.map((id) => {
              const s = h.services.find((s) => s.id === id);
              return s ? (
                <button
                  key={id}
                  onClick={() => {
                    h.chooseServer(id);
                    h.setPanel("운영");
                  }}
                >
                  {s.name} · {s.error ? "확인 필요" : "연결 정보"}
                </button>
              ) : (
                <small key={id}>끊어진 연결</small>
              );
            })}
            {v.checklist.map((step, i) => (
              <label key={step}>
                <input
                  type="checkbox"
                  checked={v.done.includes(step)}
                  disabled={h.busy}
                  onChange={(e) =>
                    save({
                      handovers: entries.map((r) =>
                        r === v
                          ? {
                              ...v,
                              done: e.target.checked ? [...v.done, step] : v.done.filter((k) => k !== step),
                            }
                          : r,
                      ),
                    })
                  }
                />
                {i + 1}. {step}
              </label>
            ))}
            <button onClick={() => load(v)}>인계서 편집</button>
            <button onClick={() => save({ handovers: entries.filter((r) => r !== v) })}>인계서 삭제</button>
          </div>
        </details>
      ))}
      <Text label="인계 프로젝트" val={d} update={set} field="project" max={80} />
      <Text label="저장소 주소" val={d} update={set} field="repository" max={1000} />
      <details>
        <summary>문서 북마크</summary>
        <Multi items={h.links} value={d.docs} set={(docs) => set({ ...d, docs })} limit={50} />
      </details>
      <details>
        <summary>개발 서버</summary>
        <Multi items={h.services} value={d.servers} set={(servers) => set({ ...d, servers })} limit={50} />
      </details>
      <textarea
        aria-label="시작 전 점검"
        placeholder="점검할 순서대로 한 줄에 하나"
        value={text}
        onChange={(e) => type(e.target.value)}
      />
      <button
        disabled={!d.project.trim() || !external(d.repository) || !list.length || h.busy}
        onClick={async () => {
          const saved = entries.find((v) => v.project === d.project);
          if (
            await save({
              handovers: [
                { ...d, checklist: list, done: (saved?.done || []).filter((k) => list.includes(k)) },
                ...entries.filter((v) => v !== saved),
              ],
            })
          )
            load(fresh);
        }}
      >
        인계서 저장
      </button>
    </div>
  );
}
export function Contracts() {
  return <Journal view={ContractEditor} />;
}
export function DeployWindows() {
  return <Journal view={Windows} />;
}
export function Handover() {
  return <Journal view={Transfer} />;
}
