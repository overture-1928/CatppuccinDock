import {ask as askUser} from "../../../shared/core/confirm";
import { Rack as AssetRack } from "../../dock/center/Insights";
import { Releases } from "../../studio/systems/Admin";
import { useState, useRef, useEffect } from "react";
import { Book, Records, choices, Choice, field, num, opt, pick, label } from "../../apps/collections/Records";
import { write } from "../../dock/center/useHub";
import { useRemote, QueryState } from "../../dock/center/Bridge";
import { uid } from "../../apps/kit";
import { changes, fallout, order, runtime, supported, toggle } from "./logic";
import { Target } from "./Bindings";
import { readTarget, operate, waitReady, sleep } from "./runtime";
const select = (title, rows) => opt(title, choices(rows));
export default function Operations({ h, title }) {
  if (title.startsWith("설정"))
    return (
      <Book h={h} name="config-history">
        {(book) => <History book={book} />}
      </Book>
    );
  const Section = title.startsWith("서비스")
    ? MapView
    : title.startsWith("홈랩 장애")
      ? Drill
      : title.startsWith("서버 기동")
        ? Plan
        : title.startsWith("인증")
          ? Accounts
          : title.startsWith("홈랩 업")
            ? Upgrades
            : Rack;
  return (
    <Book h={h} name="operations-map">
      {(book) => <Section h={h} book={book} nodes={book.data.nodes} />}
    </Book>
  );
}
function MapView({ h, book, nodes }) {
  const [root, pickRoot] = useState(
      () => nodes.find((v) => v.link && v.link === h.forge.jump?.link)?.id || "",
    ),
    [failed, focus] = useState("");
  const visited = new Set(),
    traverse = (id, depth) => {
      const n = nodes.find((v) => v.id === id);
      if (!n || visited.has(id)) return [];
      visited.add(id);
      return [{ ...n, depth }, ...n.needs.flatMap((k) => traverse(k, depth + 1))];
    };
  const rows = root ? traverse(root, 0) : [...order(nodes)].reverse().flatMap((n) => traverse(n.id, 0));
  const affected = fallout(nodes, failed);
  return (
    <div className="wa-stack">
      <small>
        사용자가 접속하는 쪽에서 필요한 서비스로 연결하세요. 예를 들어 프록시는 컨테이너에, 컨테이너는 DB에
        의존합니다.
      </small>
      <Choice name="경로 시작점" value={root} onChange={pickRoot} list={choices(nodes)} empty="모든 경로" />
      <div className="lk-path">
        {rows.map((v) => {
          const service = h.services.find((s) => s.id === v.service);
          return (
            <button
              key={v.id}
              style={{ marginInlineStart: Math.min(v.depth, 6) * 14 }}
              data-bad={affected.some((t) => t.id === v.id) || service?.error}
              onClick={() => focus(failed === v.id ? "" : v.id)}
            >
              <span>
                {v.depth ? "↳ " : ""}
                {v.kind}
              </span>
              <b>{v.name}</b>
              <small>
                {service
                  ? service.error
                    ? "오류"
                    : service.at
                      ? "정상"
                      : "대기"
                  : v.needs.map((id) => label(nodes, id)).join(" · ")}
              </small>
            </button>
          );
        })}
      </div>
      {failed && <small>중단 시 영향 · {affected.map((v) => v.name).join(" → ")}</small>}
      <Records
        book={book}
        group="nodes"
        title="경로 항목"
        seed={{ needs: [] }}
        fields={{
          kind: pick("종류", "도메인|DNS|프록시|서버|컨테이너|VM|DB|스토리지|기타"),
          link: select("북마크", h.links),
          service: select("상태 연결", h.services),
          runtime: select("실행 서버", runtime(h)),
          target: opt("실행 대상 ID 또는 이름"),
          response: opt("장애 대응 절차"),
        }}
        validate={(v) =>
          !order([...nodes.filter((n) => n.id !== v.id), v]).length
            ? "순환하는 의존 관계입니다."
            : v.runtime && !v.target
              ? "실행 대상을 선택하세요."
              : null
        }
        editExtra={(v, on) => (
          <>
            <Target h={h} id={v.runtime} change={on} />
            <div className="wa-wide">
              <small>선행 서비스 · 먼저 실행할 항목</small>
              <div className="wf-row">
                {nodes
                  .filter((n) => n.id !== v.id)
                  .map((n) => (
                    <button
                      type="button"
                      key={n.id}
                      aria-pressed={v.needs.includes(n.id)}
                      onClick={() => on("needs", toggle(v.needs, n.id))}
                    >
                      {n.name}
                    </button>
                  ))}
              </div>
            </div>
          </>
        )}
      >
        {(v) => (
          <small>
            {v.kind} {v.link && " · " + label(h.links, v.link)}{" "}
            {v.needs.length ? "→ " + v.needs.map((id) => label(nodes, id)).join(", ") : ""}
          </small>
        )}
      </Records>
    </div>
  );
}
function Drill({ nodes, book }) {
  const [id, set] = useState(""),
    [done, tick] = useState([]),
    [note, edit] = useState("");
  const affected = fallout(nodes, id),
    steps = order(
      affected.map((v) => ({ ...v, needs: v.needs.filter((k) => affected.some((n) => n.id === k)) })),
    );
  return (
    <div className="wa-list">
      <small>모의 훈련 · 실제 요청 없이 영향 범위와 복구 순서를 확인합니다.</small>
      <Choice
        name="장애 시작점"
        list={choices(nodes)}
        value={id}
        onChange={(v) => {
          set(v);
          tick([]);
          edit("");
        }}
      />
      {steps.map((n, i) => (
        <label key={n.id}>
          <input
            type="checkbox"
            checked={done.includes(n.id)}
            disabled={i > done.length}
            onChange={() => tick(done.includes(n.id) ? done.slice(0, i) : [...done, n.id])}
          />
          {i + 1}. {n.name} · {n.response || "복구 후 상태 확인"}
        </label>
      ))}
      <input
        value={note}
        maxLength={180}
        placeholder="훈련 결과와 개선점"
        onChange={(e) => edit(e.target.value)}
      />
      <button
        disabled={!id || !steps.length || done.length !== steps.length}
        onClick={async () => {
          if (
            await book.save({
              trials: [
                {
                  id: uid(),
                  name: label(nodes, id),
                  impact: steps.map((t) => t.name),
                  at: Date.now(),
                  actions: note,
                },
                ...book.data.trials.slice(0, 79),
              ],
            })
          ) {
            tick([]);
            set("");
            edit("");
          }
        }}
      >
        훈련 완료
      </button>
      {book.data.trials.map((t) => (
        <article key={t.id}>
          <b>
            {new Date(t.at).toLocaleDateString()} · {t.name}
          </b>
          <small>
            {t.impact.join(" → ")} · {t.actions}
          </small>
        </article>
      ))}
    </div>
  );
}
function Plan({ h, nodes }) {
  const [op, set] = useState("start"),
    [logs, append] = useState([]),
    [busy, lock] = useState(false),
    [confirm, type] = useState(""),
    ref = useRef();
  useEffect(() => () => ref.current?.abort(), []);
  const all = order(nodes),
    rows = (op === "stop" ? all.reverse() : all).filter((n) => n.runtime && n.target);
  const phrase = (op === "start" ? "기동" : "종료") + " " + rows.length;
  const status = (msg) => append((old) => [...old, msg]);
  async function run() {
    const c = new AbortController();
    ref.current = c;
    lock(true);
    append([]);
    type("");
    try {
      const prepared = [];
      for (const v of rows) {
        c.signal.throwIfAborted();
        const s = h.services.find((r) => r.id === v.runtime),
          t = await readTarget(s, v.target);
        if (!t.controls || prepared.some((r) => r.s.id === s.id && r.t.row.id === t.row.id))
          throw Error(v.name + " · 제어 권한 또는 중복 대상을 확인하세요.");
        prepared.push({ v, s, t });
      }
      for (const { v, s, t } of prepared) {
        c.signal.throwIfAborted();
        if (
          op === "start" ? t.row.state === "running" : ["exited", "created", "stopped"].includes(t.row.state)
        ) {
          status(v.name + " · 이미 원하는 상태");
          continue;
        }
        status(v.name + " · 요청 중");
        await operate(s, t, op);
        await waitReady(
          s,
          t.row.id,
          op === "stop",
          c.signal,
          v.link && h.monitors.some((m) => m.links.includes(v.link)) ? v.link : "",
        );
        status(v.name + " · 확인 완료");
        await sleep(300);
      }
      status("계획을 완료했습니다.");
    } catch (e) {
      status("계획 중단 · " + (c.signal.aborted ? "사용자 취소" : e.message));
    } finally {
      lock(false);
    }
  }
  return (
    <div className="wa-list">
      <small>
        서비스 경로 지도에 실행 대상을 지정한 항목만 순차 실행합니다. 첫 실패 시 중지하며 이미 실행한 작업은
        유지됩니다.
      </small>
      <select
        aria-label="작업 방향"
        disabled={busy}
        value={op}
        onChange={(e) => {
          set(e.target.value);
          type("");
        }}
      >
        <option value="start">의존 서비스부터 기동</option>
        <option value="stop">역순으로 정상 종료</option>
      </select>
      {rows.map((v, i) => (
        <article key={v.id}>
          <b>
            {i + 1}. {v.name}
          </b>
          <small>
            {label(h.services, v.runtime)} · {v.target}
          </small>
        </article>
      ))}
      {rows.length > 0 && (
        <>
          <label>
            확인 문구 · {phrase}
            <input value={confirm} disabled={busy} onChange={(e) => type(e.target.value)} />
          </label>
          {busy ? (
            <button onClick={() => ref.current.abort()}>이후 실행 취소</button>
          ) : (
            <button disabled={confirm !== phrase} onClick={run}>
              계획 실행
            </button>
          )}
        </>
      )}
      <pre role="status">{logs.join("\n")}</pre>
    </div>
  );
}
function Accounts({ book, h }) {
  const today = new Date().toLocaleDateString("sv-SE");
  return (
    <>
      <small>계정 식별자와 일정만 입력하세요. 비밀번호와 토큰은 서비스 연동에서 관리합니다.</small>
      <Records
        book={book}
        title="인증 일정"
        group="keys"
        note=""
        rows={[...book.data.keys].sort((a, b) => due(a).localeCompare(due(b)))}
        fields={{
          service: select("연결", h.services),
          account: field("계정명"),
          method: pick("인증 방식", "API 키|Bearer|OIDC|인증서|암호|기타"),
          expires: opt("만료일", "date"),
          rotate: opt("교체 예정일", "date"),
        }}
        validate={(d) => (!d.expires && !d.rotate ? "한 가지 이상 날짜를 지정하세요." : null)}
      >
        {(v) => (
          <>
            <small>
              {label(h.services, v.service)} · {v.account} · {v.method}
            </small>
            <b className={due(v) <= today ? "lk-bad" : ""}>
              {due(v) <= today ? "확인 필요 · " : ""}교체 {v.rotate || "—"} / 만료 {v.expires || "—"}
            </b>
          </>
        )}
      </Records>
    </>
  );
}
function due(v) {
  return [v.expires, v.rotate].filter(Boolean).sort()[0] || "9999";
}
function Upgrades({ book, h, nodes }) {
  return (
    <>
      <details>
        <summary>GitHub 저장소 · 설치 버전과 업데이트 확인</summary>
        <Releases />
      </details>
      <UpgradePlans book={book} h={h} nodes={nodes} />
    </>
  );
}
function UpgradePlans({ book, h, nodes }) {
  return (
    <Records
      book={book}
      group="changes"
      title="업그레이드"
      fields={{
        node: select("대상", nodes),
        repo: select("GitHub 릴리스", supported(h, "github")),
        repository: opt(
          "공개 GitHub 저장소",
          (h.forge.desk.releases || []).map((v) => [v.repo, v.repo]),
        ),
        current: field("설치 버전"),
        latest: opt("목표 버전"),
        compat: pick("호환성 검토", "미확인|호환|검토 필요|보류|완료"),
        schedule: opt("작업일", "date"),
        rollback: opt("복구 절차"),
      }}
    >
      {(v, set) => (
        <>
          <b>
            {v.current} → {v.latest || "미정"} · {v.compat}
          </b>
          <small>
            {v.schedule} {v.rollback}
          </small>
          {v.repo && <Release v={v} set={set} />}
          {v.repository && (
            <button
              onClick={async () => {
                let tag;
                if (
                  await h.perform(async () => {
                    tag = (await write("forge/release", { repo: v.repository, current: v.current })).tag;
                  })
                )
                  await set({ latest: tag, compat: "미확인" });
              }}
            >
              {v.repository} · 목표 버전 갱신
            </button>
          )}
        </>
      )}
    </Records>
  );
}
function Release({ v, set }) {
  const q = useRemote(v.repo, "explore");
  return (
    <>
      <QueryState query={q} />
      {q.data && (
        <details>
          <summary>
            최신 {q.data.tag} · {q.data.tag === v.current ? "동일" : "차이 있음"}
          </summary>
          <pre>{q.data.notes}</pre>
          {q.data.url && (
            <a href={q.data.url} rel="noreferrer" target="_blank">
              릴리스 노트 ↗
            </a>
          )}
          <button onClick={() => set({ latest: q.data.tag, compat: "미확인" })}>검토 대상으로 지정</button>
        </details>
      )}
    </>
  );
}

function Rack({ book, h, nodes }) {
  const old = (h.extra.rack || []).filter((v) => !book.data.rack.some((t) => v.asset === t.asset));
  const additions = [],
    collisions = [];
  for (const v of old) {
    const next = {
      id: uid(),
      name: h.extra.assets?.find((a) => a.id === v.asset)?.name || "이전 장비",
      asset: v.asset,
      bottom: v.start,
      size: v.height,
      rack: v.rack,
      watts: 0,
      temp: 0,
    };
    if (
      [...book.data.rack, ...additions].some(
        (t) => t.rack === next.rack && t.bottom < next.bottom + next.size && next.bottom < t.bottom + t.size,
      )
    )
      collisions.push(next.name);
    else additions.push(next);
  }
  return (
    <>
      {!!h.extra.rack?.length && (
        <details>
          <summary>기존 자산의 랙 위치 관리 · 미연결 {old.length}</summary>
          {!!collisions.length && <small>위치 중복 · {collisions.join(", ")}</small>}
          {!!additions.length && (
            <button onClick={() => book.save({ rack: [...book.data.rack, ...additions] })}>
              기존 장비 {additions.length}개를 현재 랙에 연결
            </button>
          )}
          <AssetRack />
        </details>
      )}
      <LiveRack book={book} h={h} nodes={nodes} />
    </>
  );
}
function LiveRack({ book, h, nodes }) {
  const [name, set] = useState(""),
    all = book.data.rack,
    racks = [...new Set(all.map((v) => v.rack))],
    current = racks.includes(name) ? name : racks[0],
    units = all.filter((v) => v.rack === current);
  const value = (r, key, field) => h.services.find((s) => s.id === r.metric)?.metrics?.[r[field]] ?? r[key];
  return (
    <div className="wa-stack">
      {current && (
        <>
          <Choice name="랙 보기" value={current} onChange={set} list={racks.map((x) => [x, x])} empty="" />
          <b>
            {units.reduce((sum, r) => sum + r.size, 0)} / 48 U ·{" "}
            {units.reduce((sum, r) => sum + value(r, "watts", "power"), 0).toFixed(1)} W
          </b>
          <div className="lk-rack">
            {Array.from({ length: 48 }, (_, i) => (
              <small key={i} style={{ gridRow: i + 1, gridColumn: 1 }}>
                {48 - i}
              </small>
            ))}
            {units.map((r) => (
              <div
                key={r.id}
                style={{ gridColumn: 2, gridRow: 50 - r.bottom - r.size + " / span " + r.size }}
                title={r.note}
              >
                {r.name} · {value(r, "watts", "power")} W · {value(r, "temp", "heat")}°C · {r.port}
              </div>
            ))}
          </div>
        </>
      )}
      <Records
        book={book}
        title="랙 장비"
        group="rack"
        fields={{
          asset: select("자산", h.extra.assets || []),
          rack: field("랙 이름"),
          bottom: num("하단 U", 1),
          size: num("높이 U", 1),
          node: select("경로 항목", nodes),
          port: opt("네트워크 포트"),
          watts: num("기본 전력 W"),
          temp: num("기본 온도 °C"),
          metric: select("실시간 연결", h.services),
          power: opt("전력 지표 키"),
          heat: opt("온도 지표 키"),
        }}
        validate={(v) =>
          v.bottom < 1 ||
          v.size < 1 ||
          v.bottom + v.size > 49 ||
          all.some(
            (r) =>
              v.id !== r.id &&
              v.rack === r.rack &&
              v.bottom < r.bottom + r.size &&
              v.bottom + v.size > r.bottom,
          )
            ? "1~48 U 범위에서 빈자리를 선택하세요."
            : null
        }
        after={(v) => v && set(v.rack)}
      >
        {(v) => (
          <small>
            {v.rack} · {v.bottom}U · {label(nodes, v.node)} · {v.port}
          </small>
        )}
      </Records>
    </div>
  );
}
function History({ book }) {
  const all = book.data.versions,
    [name, title] = useState(""),
    [text, edit] = useState(""),
    [prev, choose] = useState(""),
    [msg, say] = useState(""),
    [watch, follow] = useState(null);
  const versions = all.filter((v) => v.name === name),
    latest = versions[0],
    base = versions.find((v) => v.id === prev) || latest;
  const blocked =
    /(password|secret|authorization|token|api[-_]?key|private[-_]?key)["']?\s*[:=]|-----BEGIN .*PRIVATE KEY/i.test(
      text,
    );
  const diff = changes(base?.content || "", text);
  async function read(file) {
    if (!file) return;
    if (file.size > 64000) {
      say("64 KB 이하의 파일을 선택하세요.");
      return;
    }
    title(file.name.slice(-80));
    edit(await file.text());
    choose("");
    say("");
  }
  useEffect(() => {
    if (!watch) return;
    let active = true,
      stamp = watch.stamp;
    const timer = setInterval(async () => {
      try {
        const f = await watch.handle.getFile();
        if (active && f.lastModified !== stamp) {
          stamp = f.lastModified;
          await read(f);
          say("파일 변경 감지 · 차이를 확인하고 저장하세요.");
        }
      } catch {
        if (active) {
          follow(null);
          say("파일 읽기 권한을 확인하세요.");
        }
      }
    }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [watch]);
  async function observe() {
    try {
      const [handle] = await window.showOpenFilePicker();
      const f = await handle.getFile();
      await read(f);
      follow({ handle, stamp: f.lastModified });
    } catch (e) {
      if (e.name !== "AbortError") say("다시 파일을 선택하세요.");
    }
  }
  return (
    <div className="wa-list">
      <small>
        선택한 파일을 이 화면에서 감시합니다. 저장한 원문은 계정에 동기화됩니다. 비밀 정보는 먼저 지우세요.
      </small>
      {window.showOpenFilePicker && (
        <button onClick={() => (watch ? follow(null) : observe())}>
          {watch ? "감시 중지" : "파일 변경 감시 시작"}
        </button>
      )}
      <input
        type="file"
        aria-label="설정 파일 읽기"
        disabled={!!watch}
        onChange={(e) => read(e.target.files[0])}
      />
      <Choice
        name="저장한 파일"
        list={[...new Set(all.map((v) => v.name))].map((n) => [n, n])}
        value={name}
        onChange={(v) => {
          follow(null);
          title(v);
          edit(all.find((t) => t.name === v)?.content || "");
          choose("");
        }}
      />
      <input
        aria-label="설정 파일 이름"
        disabled={!!watch}
        value={name}
        maxLength={80}
        onChange={(e) => title(e.target.value)}
      />
      <textarea
        aria-label="설정 원문"
        disabled={!!watch}
        rows="5"
        value={text}
        maxLength={64000}
        onChange={(e) => edit(e.target.value)}
      />
      <Choice
        name="비교할 버전"
        value={base?.id || ""}
        list={versions.map((v) => [v.id, new Date(v.at).toLocaleString()])}
        onChange={choose}
      />
      {blocked ? (
        <strong className="lk-bad">민감한 설정을 제거하세요.</strong>
      ) : (
        <>
          <small>변경 {diff.length}줄 · 최대 300줄 미리보기</small>
          <pre>
            {diff.slice(0, 300).map(([k, i, t], j) => (
              <span key={j} style={{ color: k === "+" ? "var(--green)" : "var(--red)" }}>
                {k} {i} {t}
                {"\n"}
              </span>
            ))}
          </pre>
        </>
      )}
      <button
        disabled={!text || !name.trim() || text === latest?.content || blocked}
        onClick={async () => {
          if (
            await book.save({
              versions: [
                { id: uid(), name: name.trim(), content: text, at: Date.now() },
                ...all.slice(0, 99),
              ],
            })
          ) {
            choose("");
            say("저장했습니다.");
          }
        }}
      >
        버전 저장
      </button>
      {base && (
        <div className="wf-row">
          <button disabled={!!watch} onClick={() => edit(base.content)}>
            비교 원문 불러오기
          </button>
          <button
            onClick={async () =>
              await askUser("선택한 버전을 삭제할까요?") &&
              book.save({ versions: all.filter((v) => v !== base) })
            }
          >
            선택한 버전 삭제
          </button>
        </div>
      )}
      <small role="status">{msg}</small>
    </div>
  );
}
