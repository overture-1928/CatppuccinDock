import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { Journal, Entries, Text, now, seconds, minutes } from "../../workspace/research/Journal";
import { canary, failures, buildCosts, impact } from "./engineering";
import { Pick } from "../../dock/panels/Shared";
import { Multi } from "../../dock/appearance/Customize";
import { remote } from "../../dock/center/Bridge";
import { localStamp } from "../../dock/panels/logic";
import { newKey } from "../../studio/core";
const statuses = { success: "성공", failed: "실패", pending: "진행 중", cancelled: "취소" };
const metrics = {
  duration: "실행 시간(초)",
  queue: "대기 시간(초)",
  hourly: "시간당 단가(원)",
  cache_mb: "캐시(MB)",
  requests: "표본 수",
  errors: "오류 수",
  latency: "평균 응답(ms)",
  sample_minutes: "관측 구간(분)",
};
const labels = {
  project: "프로젝트",
  env: "환경",
  pipeline: "파이프라인",
  release: "릴리스 이름",
  sha: "커밋",
  build: "빌드 번호",
  image: "빌드 이미지",
  desired: "GitOps 대상 이미지",
  running: "실행 중 이미지",
  issue: "이슈",
};
const short = (v) => (v || "미확인").slice(0, 64);
const sameImage = (a, b) => a && b && a === b;
const collate = (jobs) => jobs.slice().sort((a, b) => b.at - a.at);
function blank() {
  return {
    project: "",
    pipeline: "build",
    env: "prod",
    sha: "",
    links: [],
    status: "pending",
    hit: false,
    sample_minutes: 5,
  };
}
function Evidence({ h, data, save }) {
  const [form, set] = useState(blank),
    [stamp, date] = useState(localStamp()),
    [tests, revise] = useState(""),
    [files, paths] = useState("");
  const [raw, source] = useState(""),
    [notice, warn] = useState(""),
    [inventory, show] = useState([]),
    [filter, search] = useState("");
  const list = collate(data.jobs).filter((v) =>
    [v.sha, v.project, v.build, v.release, v.image, v.running]
      .join(" ")
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  function edit(r) {
    set(r);
    date(localStamp(r.at * 1000));
    revise(
      Object.entries(r.tests)
        .map(([n, v]) => n + "=" + v)
        .join("\n"),
    );
    paths(r.files.join("\n"));
    warn("");
  }
  function reset() {
    set(blank());
    revise("");
    paths("");
    date(localStamp());
    warn("");
  }
  function submit() {
    const entries = tests
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.split("="));
    if (
      entries.some((v) => v.length !== 2 || !v[0] || !["pass", "fail", "skip"].includes(v[1])) ||
      new Set(entries.map((e) => e[0])).size !== entries.length
    ) {
      warn("한 줄에 테스트명=pass, fail 또는 skip을 적으세요. 중복 이름은 허용되지 않습니다.");
      return;
    }
    const record = {
      ...form,
      id: form.id || newKey(),
      at: seconds(stamp),
      files: files
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean),
      tests: Object.fromEntries(entries),
    };
    for (const key of Object.keys(metrics)) if (record[key] === "") delete record[key];
    save({ jobs: [record, ...data.jobs.filter((r) => r.id !== form.id)] }).then((ok) => {
      if (ok) reset();
    });
  }
  function batch() {
    try {
      const items = JSON.parse(raw);
      if (!Array.isArray(items) || items.length === 0 || items.length > 300) throw Error();
      save({ jobs: [...items.map((v) => ({ ...v, at: v.at ?? now(), id: newKey() })), ...data.jobs] }).then(
        (ok) => {
          if (ok) {
            source("");
            warn("");
          }
        },
      );
    } catch {
      warn("빌드 기록 배열을 확인하세요.");
    }
  }
  async function collect() {
    const servers = h.services.filter((s) =>
      ["github", "gitlab", "argocd", "flux", "docker", "portainer"].includes(s.provider),
    );
    if (!servers.length) {
      warn("GitHub, GitLab, Argo CD, Flux 또는 Docker 연결이 필요합니다.");
      return;
    }
    const results = [];
    for (const s of servers.slice(0, 12)) {
      try {
        const container = ["docker", "portainer"].includes(s.provider);
        const response = await remote(s.id, container ? "containers" : "inventory");
        for (const v of response.rows.slice(0, 40))
          results.push({ server: s.name, provider: s.provider, ...v });
      } catch {
        results.push({ server: s.name, name: "조회 실패" });
      }
    }
    show(results);
  }
  return (
    <div className="hz-box">
      <small>저장한 커밋부터 실제 실행 이미지까지 추적합니다. 자동으로 서비스를 변경하지 않습니다.</small>
      <input
        aria-label="배포 기록 검색"
        placeholder="프로젝트, 커밋, 이미지 검색"
        value={filter}
        onChange={(e) => search(e.target.value)}
      />
      {list.map((v) => (
        <details key={v.id}>
          <summary>
            {v.project} · {v.release || v.sha.slice(0, 10)} · {v.env} ·{" "}
            {sameImage(v.image, v.desired) && sameImage(v.desired, v.running)
              ? "이미지 일치"
              : v.running && v.desired
                ? "확인 필요"
                : statuses[v.status]}
          </summary>
          <small>
            커밋 {short(v.sha)} → 빌드 {short(v.build)} ({statuses[v.status]}) → 이미지 {short(v.image)} →
            GitOps {short(v.desired)} → 실행 {short(v.running)}
          </small>
          <small>
            {v.issue} {v.note}
          </small>
          <div className="hz-line">
            <button onClick={() => edit(v)}>{tr("기록 편집")}</button>
            <button
              onClick={() => {
                edit(v);
                set({ ...v, id: undefined, build: "", status: "pending" });
                date(localStamp());
              }}
            >
              재실행 기록
            </button>
            <button
              disabled={h.busy}
              onClick={async () => {
                if (await askUser("이 빌드 기록만 지울까요?"))
                  save({ jobs: data.jobs.filter((r) => r.id !== v.id) }).then((ok) => {
                    if (ok) reset();
                  });
              }}
            >
              {tr("기록 삭제")}
            </button>
          </div>
        </details>
      ))}
      <details>
        <summary>{form.id ? "빌드 기록 변경" : "빌드 기록 추가"}</summary>
        <button disabled={h.busy} onClick={() => h.perform(collect)}>
          연결에서 빌드와 실행 정보 조회
        </button>
        <div style={{ maxHeight: 220, overflow: "auto" }}>
          {inventory.map((r, i) => (
            <div key={i} className="hz-line">
              <small>
                {r.server} · {r.name} · {r.revision || r.image || r.group} · {r.state}
              </small>
              {r.revision && ["github", "gitlab"].includes(r.provider) && (
                <button
                  onClick={() =>
                    set({
                      ...form,
                      project: form.project || r.server,
                      sha: r.revision,
                      build: r.name,
                      status:
                        r.state === "success"
                          ? "success"
                          : ["failure", "failed"].includes(r.state)
                            ? "failed"
                            : "pending",
                    })
                  }
                >
                  빌드 선택
                </button>
              )}
              {r.images?.map((img) => (
                <button key={img} onClick={() => set({ ...form, running: img })}>
                  Argo 관측 · {img}
                </button>
              ))}
              {r.image && r.state === "running" && (
                <button onClick={() => set({ ...form, running: r.image })}>실행 이미지 선택</button>
              )}
            </div>
          ))}
        </div>
        <div className="hz-line hz-lens">
          {Object.entries(labels).map(([k, label]) => (
            <Text key={k} field={k} val={form} update={set} label={label} max={k === "project" ? 80 : 180} />
          ))}
          <label>
            빌드·관측 종료 시각
            <DateField type="datetime-local" value={stamp} onChange={(e) => date(e.target.value)} />
          </label>
          <Pick
            label="빌드 결과"
            value={form.status}
            items={Object.entries(statuses).map(([id, name]) => ({ id, name }))}
            set={(status) => set({ ...form, status })}
          />
        </div>
        <textarea
          placeholder="이슈 영향·배포 메모"
          maxLength={1600}
          value={form.note || ""}
          onChange={(e) => set({ ...form, note: e.target.value })}
        />
        <textarea
          placeholder="변경 파일 · 한 줄에 하나"
          value={files}
          onChange={(e) => paths(e.target.value)}
        />
        <textarea
          placeholder="테스트 결과 · 로그인=pass"
          value={tests}
          onChange={(e) => revise(e.target.value)}
        />
        <details>
          <summary>관련 북마크</summary>
          <Multi items={h.links} limit={50} value={form.links} set={(links) => set({ ...form, links })} />
        </details>
        <div className="hz-line hz-lens">
          {Object.entries(metrics).map(([k, label]) => (
            <Text key={k} field={k} val={form} update={set} label={label} kind="number" />
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            checked={form.hit}
            onChange={(e) => set({ ...form, hit: e.target.checked })}
          />
          캐시 적중
        </label>
        <button disabled={h.busy || !form.project.trim() || !form.sha.trim() || !stamp} onClick={submit}>
          빌드 기록 저장
        </button>
        <button onClick={reset}>초기화</button>
      </details>
      <details>
        <summary>CI 기록 일괄 입력</summary>
        <small>
          JSON 배열 · 시각은 유닉스 초, 단가는 원/시간, 대기·실행은 초입니다. 인증값과 원시 로그는 넣지
          마세요. 전체 300건까지 보관합니다.
        </small>
        <textarea
          aria-label="빌드 기록 JSON"
          value={raw}
          onChange={(e) => source(e.target.value)}
          placeholder={
            '[{"project":"api","sha":"abc","release":"1.0","tests":{"login":"fail"},"queue":60,"duration":90}]'
          }
        />
        <button disabled={!raw || h.busy} onClick={batch}>
          빌드 기록 가져오기
        </button>
      </details>
      {notice && <small role="alert">{notice}</small>}
    </div>
  );
}
export function Releases() {
  return <Journal view={Evidence} />;
}

function Analytics({ h, data }) {
  const [a, setA] = useState(""),
    [b, setB] = useState(""),
    [limit, min] = useState(100);
  const list = collate(data.jobs);
  if (list.length === 0) return <small>‘커밋부터 실행 이미지까지’에서 빌드 기록을 추가하세요.</small>;
  const left = list.find((v) => v.id === a) || list[1] || list[0];
  const right = list.find((v) => v.id === b) || list[0];
  const effects = impact(list, left, right);
  const unstable = failures(list);
  return (
    <div className="hz-box">
      <Entries title="기준 빌드" rows={list} id={left.id} action={setA} />
      <Entries title="비교 빌드" rows={list} id={right.id} action={setB} />
      <b>버전 사이의 사용자 영향</b>
      <small>같은 프로젝트에서 이른 기록 이후부터 늦은 기록까지 집계합니다.</small>
      {!effects.length && <small>같은 프로젝트의 서로 다른 기록을 선택하세요.</small>}
      {effects.map((v) => {
        const link = h.links.find((l) => l.id === v.id);
        return (
          <div key={v.id} className="hz-box">
            <strong>{link?.name || (v.id === "*" ? "공통 변경" : "연결 끊김")}</strong>
            <small>이슈 · {v.issues.join(", ") || "없음"}</small>
            <small>변경 파일 · {v.files.join(", ") || "미등록"}</small>
            {v.notes.map((n) => (
              <span key={n}>{n}</span>
            ))}
            <small>확인할 실패 테스트 · {v.checks.join(", ") || "없음"}</small>
          </div>
        );
      })}
      <b>점진 배포 비교</b>
      {[left, right].map((v, i) => (
        <small key={i}>
          {v.release || v.sha} · {v.sample_minutes}분 · 표본 {v.requests}건 · 오류율{" "}
          {v.requests ? ((100 * v.errors) / v.requests).toFixed(2) + "%" : "—"} · {v.latency}ms
        </small>
      ))}
      <label>
        최소 표본 수
        <input type="number" min={1} value={limit} onChange={(e) => min(Math.max(1, +e.target.value))} />
      </label>
      <b>{canary(left, right, limit)}</b>
      <small>비교 빌드에서 기준 빌드를 뺀 차이입니다. 한쪽 트래픽이 10% 미만이면 비교를 보류합니다.</small>
      <strong>재실행 때 결과가 달라진 테스트</strong>
      {!unstable.length && <small>같은 커밋과 환경에서 바뀐 결과가 없습니다.</small>}
      {unstable.map((v, i) => (
        <div key={i}>
          <b>
            {v.name} · {v.env}
          </b>
          <small>
            {v.project} / {v.pipeline} · {v.flaky.length} / {v.observations}개 커밋 · 재시도 대기{" "}
            {minutes(v.loss)} · {v.flaky.join(", ")}
          </small>
        </div>
      ))}
      <small>동일 작업의 여러 테스트에는 대기 시간이 중복될 수 있습니다.</small>
      <strong>빌드 비용 · 대기 시간순</strong>
      {buildCosts(list).map((v, i) => (
        <div key={i} className="hz-box">
          <b>
            {v.project} · {v.name} · {Math.round(v.cost).toLocaleString()}{tr("원")}
          </b>
          <small>
            {v.count}회 · 실행 {minutes(v.seconds)} {tr("· 대기")} {minutes(v.queue)} · 캐시 {v.mb}MB · 적중 {v.hits}
            {tr("회")}
          </small>
          {v.saved != null && <small>적중·미적중 평균 차이 기준 추정 절감 {minutes(v.saved)}</small>}
        </div>
      ))}
    </div>
  );
}
export function BuildStats() {
  return <Journal view={Analytics} />;
}
