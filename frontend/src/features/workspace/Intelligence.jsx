import {DateField} from "../../shared/ui/DateField";
import {SuggestInput} from "../../shared/ui/SuggestInput";
import {tr} from "../../shared/lib/locale.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { localStamp, stamp, allLinks } from "../dock/panels/logic";
import { hostOf } from "../bookmarks/collections";
import { Multi } from "../dock/appearance/Customize";
import { against } from "../operations/release/evidence";
import { useEffect, useState } from "react";
import { useCenter, write } from "../dock/center/useHub";
import { api } from "../../shared/lib/api";
import { Pick } from "../dock/panels/Shared";
import { newKey } from "../studio/core";
import { evidence, meetingLines, replaceLines } from "../operations/release/evidence";
import { Section } from "../dock/center/Bridge";
const replace = (rows, i, value) => rows.map((r, j) => (j === i ? value : r));

export function Governance({ prefs, patch, server, model, modes, history }) {
  const h = useCenter();
  const [alias, word] = useState(""),
    [meaning, explain] = useState(""),
    [fact, note] = useState(""),
    [until, end] = useState("");
  const [task, select] = useState("summary"),
    [cap, limit] = useState("0.05");
  const terms = prefs.terms || [],
    facts = prefs.facts || [],
    routes = prefs.routes || {};
  return (
    <>
      <details className="hz-box">
        <summary>작업별 허용 모델과 예상 비용 한도</summary>
        <small>
          위에서 연결과 모델, 백만 토큰당 단가를 입력하세요. 등록한 작업은 이 연결과 모델만 허용합니다.
          예상액은 입력 바이트와 최대 출력량으로 계산하며 실제 청구액과 다를 수 있습니다.
        </small>
        <Pick
          label="제한할 작업"
          value={task}
          items={Object.entries(modes).map(([id, name]) => ({ id, name }))}
          set={select}
        />
        <label>
          요청당 예상액 상한(USD)
          <input type="number" min={0} step=".001" value={cap} onChange={(e) => limit(e.target.value)} />
        </label>
        <button
          disabled={!server || !model || !cap || +cap < 0}
          onClick={() =>
            patch({ routes: { ...routes, [task]: { server: server.id, model, ceiling: +cap } } })
          }
        >
          현재 모델 지정
        </button>
        {Object.entries(routes).map(([k, r]) => (
          <div className="hz-line" key={k}>
            <small>
              {modes[k]} · {h.services.find((s) => s.id === r.server)?.name || "연결 없음"} · {r.model} · $
              {r.ceiling}
            </small>
            <button
              onClick={() => {
                const next = { ...routes };
                delete next[k];
                patch({ routes: next });
              }}
            >
              제한 해제
            </button>
          </div>
        ))}
      </details>
      <details className="hz-box">
        <summary>내 용어와 서버 별칭 · {terms.length}{tr("개")}</summary>
        <small>자료 검색과 요청 해석에 사용합니다. 연결을 직접 변경하지 않습니다.</small>
        {terms.map((v, i) => (
          <div className="hz-line" key={i}>
            <span>{v.alias} →</span>
            <input
              aria-label={v.alias + " 뜻"}
              maxLength={140}
              value={v.meaning}
              onChange={(e) => patch({ terms: replace(terms, i, { ...v, meaning: e.target.value }) })}
            />
            <button onClick={() => patch({ terms: terms.filter((x) => x !== v) })}>{tr("제거")}</button>
          </div>
        ))}
        <input
          aria-label="새 별칭"
          placeholder="작업방 NAS"
          value={alias}
          maxLength={64}
          onChange={(e) => word(e.target.value)}
        />
        <SuggestInput
          aria-label="표준 이름"
          items={h.services.map(v=>v.name)}
          placeholder="서비스 이름 또는 용어"
          value={meaning}
          maxLength={140}
          onValueChange={next => explain(next)}
        />
        <button
          disabled={alias.trim().length < 2 || !meaning.trim() || terms.length >= 80}
          onClick={() => {
            patch({ terms: [...terms, { alias: alias.trim(), meaning: meaning.trim() }] });
            word("");
            explain("");
          }}
        >
          별칭 추가
        </button>
      </details>
      <details className="hz-box">
        <summary>승인한 사실과 만료일 · {facts.length}{tr("개")}</summary>
        <small>
          질문마다 선택한 사실만 첨부합니다. 만료일은 UTC 기준이며 대화 보관을 켜면 이전 질문에 첨부한 사실의
          번호도 남습니다.
        </small>
        {facts.map((v, i) => (
          <div className="hz-box" key={v.id}>
            <input
              aria-label="사실 편집"
              maxLength={500}
              value={v.text}
              onChange={(e) => patch({ facts: replace(facts, i, { ...v, text: e.target.value }) })}
            />
            <DateField
              aria-label="사실 만료일"
              type="date"
              value={v.until || ""}
              onChange={(e) => patch({ facts: replace(facts, i, { ...v, until: e.target.value || null }) })}
            />
            <small>
              사용한 질문 ·{" "}
              {history
                .filter((t) => t.facts?.includes(v.id))
                .map((t) => t.question)
                .join(", ") || "없음"}
            </small>
            <button onClick={() => patch({ facts: facts.filter((x) => x !== v) })}>사실 삭제</button>
          </div>
        ))}
        <input
          aria-label="기억할 사실"
          placeholder="기억할 내용"
          value={fact}
          maxLength={500}
          onChange={(e) => note(e.target.value)}
        />
        <label>
          만료일(선택)
          <DateField type="date" value={until} onChange={(e) => end(e.target.value)} />
        </label>
        <button
          disabled={!fact.trim() || facts.length >= 80}
          onClick={() => {
            patch({ facts: [...facts, { id: newKey(), text: fact.trim(), until: until || null }] });
            note("");
            end("");
          }}
        >
          이 사실을 기억하도록 승인
        </button>
      </details>
      <small>변경한 제한·별칭·사실은 AI 설정 저장 후 반영됩니다.</small>
    </>
  );
}

export function Exams({ settings, files, refresh }) {
  const h = useCenter(),
    [question, type] = useState(""),
    [id, choose] = useState(""),
    [expected, quote] = useState(""),
    [results, show] = useState({}),
    [embed, toggle] = useState(false);
  const list = settings.exercises || [];
  async function commit(exercises) {
    return h.perform(async () => {
      const current = await api("hub/ai");
      if (JSON.stringify(current.settings.exercises || []) !== JSON.stringify(list))
        throw Error("다른 창에서 질문 세트를 변경했습니다.");
      await write("ai", { ...current.settings, exercises }, "PUT");
      await refresh();
    });
  }
  const doc = files.find((f) => f.id === id) || files[0];
  function run() {
    h.perform(async () => {
      const results = {};
      for (const row of list) {
        const data = await write("ai/search", { question: row.question, scopes: ["documents"], embed });
        const rank = data.items.findIndex(
          (v) => v.id === row.document && (!row.expected || v.snippet.includes(row.expected)),
        );
        results[row.id] = { rank: rank + 1, engine: data.engine };
      }
      show(results);
    }, "검색 시험을 마쳤습니다.");
  }
  return (
    <Section name="내 문서 검색 평가">
      <small>
        답변을 만들지 않고 상위 10개 인용 후보에서 지정한 문서와 문구를 찾습니다. 질문은 최대 30개입니다.
      </small>
      <input value={question} aria-label="시험 질문" maxLength={400} onChange={(e) => type(e.target.value)} />
      <Pick
        label="정답 문서"
        value={doc?.id || ""}
        items={files}
        empty={doc ? undefined : "등록한 문서 없음"}
        set={choose}
      />
      <input
        placeholder="정답에 들어갈 원문 구절(선택)"
        maxLength={180}
        value={expected}
        onChange={(e) => quote(e.target.value)}
      />
      <button
        disabled={h.pending || !doc || !question.trim() || list.length >= 30}
        onClick={async () => {
          if (await commit([...list, { id: newKey(), document: doc.id, expected, question, previous: [] }])) {
            type("");
            quote("");
          }
        }}
      >
        평가 질문 등록
      </button>
      {settings.embedding && (
        <label>
          <input type="checkbox" checked={embed} onChange={(e) => toggle(e.target.checked)} />
          설정된 로컬 임베딩으로 비교
        </label>
      )}
      <button disabled={!list.length || h.pending || !settings.scopes.includes("documents")} onClick={run}>
        질문 세트 평가
      </button>
      {list.map((r) => (
        <div className="hz-box" key={r.id}>
          <b>
            {r.question} · {files.find((f) => f.id === r.document)?.title || "삭제된 문서"}
          </b>
          <small>
            {r.previous.join(" → ") || "이전 결과 없음"}
            {results[r.id] &&
              " → " + results[r.id].engine + " " + (results[r.id].rank ? results[r.id].rank + "위" : "누락")}
          </small>
          <button onClick={() => commit(list.filter((x) => x !== r))}>평가 질문 삭제</button>
        </div>
      ))}
      {list.length > 0 && list.every((v) => results[v.id]) && (
        <button
          onClick={async () => {
            if (
              await commit(
                list.map((v) => ({
                  ...v,
                  previous: [
                    ...v.previous,
                    results[v.id].engine + " " + (results[v.id].rank ? results[v.id].rank + "위" : "누락"),
                  ].slice(-10),
                })),
              )
            )
              show({});
          }}
        >
          이번 평가 결과 보관
        </button>
      )}
    </Section>
  );
}

export function Evidence({ result }) {
  const [visible, open] = useState(false);
  return (
    <details onToggle={(e) => open(e.currentTarget.open)}>
      <summary>문장별 근거 확인</summary>
      <small>
        인용 번호, 공통 단어, 수치와 부정 표현을 대조합니다. 빠진 근거나 다른 설명의 후보는 원문에서
        확인하세요. 최대 100문장을 봅니다.
      </small>
      {visible &&
        evidence(result.text, result.items).map((r, i) => (
          <div className="hz-box" key={i}>
            <b>
              {r.flag}
              {!!r.invalid.length && " · 없는 번호 " + r.invalid.join(", ")}
            </b>
            <span>{r.line}</span>
            {r.hit && (
              <small>
                [{r.hit.id}] {r.hit.title} · {r.hit.quote}
              </small>
            )}
            {r.other && (
              <small>
                다른 설명 확인 · [{r.other.id}] {r.other.title} · {r.other.quote}
              </small>
            )}
          </div>
        ))}
    </details>
  );
}

export function MeetingReview({ text, append }) {
  const h = useCenter(),
    client = useQueryClient();
  const [consent, accept] = useState(false),
    [batch, set] = useState(null);
  const rows = batch?.source === text ? batch.rows : [];
  const update = (r, p) => set({ ...batch, rows: rows.map((v) => (v.id === r.id ? { ...v, ...p } : v)) });
  function save(r, calendar) {
    const name = [r.owner.trim(), r.title.trim()].filter(Boolean).join(" · ");
    h.perform(
      async () => {
        if (calendar)
          await append("calendar", { title: name, day: r.day, time: r.time, minutes: 30, repeat: "한 번" });
        else
          await api("today/tasks", {
            method: "POST",
            body: JSON.stringify({ name, due: r.day || null, important: false }),
          });
        for (const key of ["today", "desk", "workspace", "orbit"])
          client.invalidateQueries({ queryKey: [key, h.owner] });
        set((b) =>
          b?.source === text
            ? {
                ...b,
                rows: b.rows.map((v) =>
                  v.id === r.id ? { ...v, [calendar ? "scheduled" : "added"]: true } : v,
                ),
              }
            : b,
        );
      },
      calendar ? "일정을 등록했습니다." : "할 일에 추가했습니다.",
    );
  }
  return (
    <details className="hz-box">
      <summary>결정과 약속 발췌</summary>
      <small>직접 첨부한 회의 기록에서 브라우저가 문장 후보를 찾습니다. 상대 날짜는 오늘 기준입니다.</small>
      <label>
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => {
            accept(e.target.checked);
            set(null);
          }}
        />
        참여자가 보관과 활용에 동의한 기록입니다
      </label>
      <button
        disabled={!text.trim() || !consent || h.pending}
        onClick={() => set({ source: text, rows: meetingLines(text, h.date) })}
      >
        기록에서 후보 찾기
      </button>
      {batch?.source === text && !rows.length && <small>결정이나 약속을 찾지 못했습니다.</small>}
      {rows.map((r) => (
        <div key={r.id} className="hz-box">
          <small>
            {r.kind} · {r.raw}
          </small>
          <input
            aria-label="발췌 제목"
            value={r.title}
            maxLength={100}
            onChange={(e) => update(r, { title: e.target.value })}
          />
          <input
            placeholder={tr("담당자")}
            value={r.owner}
            maxLength={30}
            onChange={(e) => update(r, { owner: e.target.value })}
          />
          <div className="hc-pair">
            <DateField
              aria-label="약속 날짜"
              type="date"
              value={r.day}
              onChange={(e) => update(r, { day: e.target.value })}
            />
            <DateField
              aria-label="약속 시각"
              type="time"
              value={r.time}
              onChange={(e) => update(r, { time: e.target.value })}
            />
          </div>
          <label>
            <input type="checkbox" checked={!!r.ok} onChange={(e) => update(r, { ok: e.target.checked })} />
            원문과 대조했습니다
          </label>
          <div className="hz-line">
            <button
              disabled={!r.ok || !r.title.trim() || h.pending || r.added}
              onClick={() => save(r, false)}
            >
              {r.added ? "할 일 등록됨" : "확인한 할 일 등록"}
            </button>
            <button
              disabled={!r.ok || !r.title.trim() || h.pending || r.scheduled || !r.day || !r.time}
              onClick={() => save(r, true)}
            >
              {r.scheduled ? "일정 등록됨" : "30분 일정 등록"}
            </button>
          </div>
        </div>
      ))}
    </details>
  );
}
function ImageText({ context, attach }) {
  const h = useCenter(),
    [file, choose] = useState(null),
    [result, show] = useState(null),
    [url, src] = useState("");
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    src(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <details>
      <summary>이미지에서 글자 가져오기</summary>
      <small>인식 버튼을 누르면 이 서버에서 글자를 읽습니다. 모델에는 첨부한 글자만 보냅니다.</small>
      <input
        type="file" aria-label={tr("글자를 읽을 이미지")}
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          choose(e.target.files[0]);
          show(null);
        }}
      />
      {file && (
        <>
          <img
            src={url}
            alt="선택한 원본"
            style={{ maxWidth: "100%", maxHeight: 180, objectFit: "contain" }}
          />
          <button
            disabled={h.pending}
            onClick={() =>
              h.perform(async () => {
                const { text } = await api("hub/forge/read/ocr", {
                  method: "POST",
                  body: file,
                  headers: { "Content-Type": "application/octet-stream" },
                });
                show({ file, text });
              }, "")
            }
          >
            이 서버에서 글자 인식
          </button>
        </>
      )}
      {result && file === result.file && (
        <>
          <textarea
            aria-label="인식한 글자"
            value={result.text}
            onChange={(e) => show({ file, text: e.target.value })}
          />
          <button
            disabled={!result.text.trim() || context.length + 1 + result.text.length > 14000}
            onClick={() => {
              attach([context, result.text].filter(Boolean).join("\n"));
              show(null);
              choose(null);
            }}
          >
            고친 글자 첨부
          </button>
        </>
      )}
    </details>
  );
}
export function Preflight({
  body,
  settings,
  material,
  options,
  edit,
  check,
  proof,
  allowed,
  context,
  attach,
}) {
  const h = useCenter(),
    [first, start] = useState(0);
  const cuts = options.source === material ? options.cuts : [];
  const lines = material.split("\n");
  const toggle = (xs, x) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const facts = settings.facts || [];
  const after = proof?.data;
  const offset = first >= lines.length ? 0 : first;
  return (
    <>
      <ImageText context={context} attach={attach} />
      <details className="hz-box">
        <summary>전송 자료 확인 · {body.context.length} / 14000자</summary>
        {material && (
          <>
            <small>
              체크한 줄은 이번 요청에서 제외합니다. 원본이나 검색 결과를 바꾸면 제외할 줄을 다시 고르세요.
            </small>
            {lines.slice(offset, offset + 20).map((v, k) => (
              <label key={offset + k}>
                <input
                  type="checkbox"
                  aria-label={offset + k + 1 + "행 제외"}
                  checked={cuts.includes(offset + k)}
                  onChange={() => edit({ source: material, cuts: toggle(cuts, offset + k) })}
                />
                <span style={{ overflowWrap: "anywhere", minWidth: 0 }}>{v || "빈 줄"}</span>
              </label>
            ))}
            {lines.length > 20 && (
              <div className="hz-line">
                <button disabled={!offset} onClick={() => start(offset - 20)}>
                  앞 20줄
                </button>
                <button disabled={offset + 20 >= lines.length} onClick={() => start(offset + 20)}>
                  다음 20줄
                </button>
              </div>
            )}
            <div className="hc-pair">
              <input
                aria-label="첨부에서 바꿀 말"
                value={options.from}
                placeholder="원래 이름"
                onChange={(e) => edit({ from: e.target.value })}
              />
              <input
                aria-label={tr("임시 이름")}
                value={options.to}
                placeholder={tr("임시 이름")}
                onChange={(e) => edit({ to: e.target.value })}
              />
            </div>
            <div className="bridge-copy">{body.context}</div>
          </>
        )}
        {!!settings.terms?.length && (
          <label>
            <input
              type="checkbox"
              checked={body.expand}
              onChange={(e) => edit({ expand: e.target.checked })}
            />
            질문의 별칭을 내 용어로 해석
          </label>
        )}
        {settings.remember && (
          <label>
            <input
              type="checkbox"
              checked={body.history}
              onChange={(e) => edit({ omit: !e.target.checked })}
            />
            대화 기록 포함
          </label>
        )}
        {facts.map((v) => {
          const expired = v.until && v.until < new Date().toISOString().slice(0, 10);
          const checked = body.facts.includes(v.id);
          return (
            <label key={v.id}>
              <input
                type="checkbox"
                checked={checked}
                disabled={!checked && (expired || body.facts.length >= 20)}
                onChange={() => edit({ facts: toggle(body.facts, v.id) })}
              />
              {expired ? "만료 · " : "승인한 사실 · "}
              {v.text}
            </label>
          );
        })}
        <button
          disabled={!allowed || h.pending}
          onClick={() =>
            h.perform(
              async () => check({ signature: JSON.stringify(body), data: await write("ai/preview", body) }),
              "",
            )
          }
        >
          모델 호출 없이 전송 내용 확인
        </button>
        {proof && !after && <small>입력이 바뀌었습니다. 전송 내용을 다시 확인하세요.</small>}
        {after && (
          <>
            <b>최종 질문과 첨부</b>
            <div className="bridge-copy">
              {[...after.history.flat(), after.question, after.instruction, after.context]
                .filter(Boolean)
                .join("\n\n")}
            </div>
            <small>
              예상액 {after.cost == null ? "미산정" : "USD " + after.cost.toFixed(6)} · 최대 출력{" "}
              {after.limit}토큰 {after.cap != null && " · 한도 USD " + after.cap}
            </small>
            {after.error && <small role="alert">{after.error} 설정에서 허용 모델과 단가를 확인하세요.</small>}
          </>
        )}
      </details>
    </>
  );
}
export const filteredMaterial = (material, options) =>
  replaceLines(material, options.source === material ? options.cuts : [], options.from, options.to);

export function Arrange({ question, terms, build }) {
  const h = useCenter(),
    [tab, pick] = useState(""),
    [chosen, choose] = useState(null),
    [offset, skip] = useState(0);
  if (!/(정리|분류|옮|이동|나눠|나누|organize|sort)/i.test(question)) return null;
  const words = question.toLowerCase();
  const targets = [
    words,
    ...terms.filter((t) => words.includes(t.alias.toLowerCase())).map((t) => t.meaning.toLowerCase()),
  ];
  const named = h.page.tabs
    .filter((t) => targets.some((word) => word.includes(t.name.toLowerCase())))
    .sort((a, b) => b.name.length - a.name.length);
  const source =
    h.page.tabs.find((t) => t.id === tab) ||
    named[0] ||
    h.page.tabs.find((t) => t.id === h.activeTab) ||
    h.page.tabs[0];
  if (!source) return null;
  const groups = h.page.tabs.flatMap((t) =>
    t.categories.map((c) => ({ id: c.id, name: t.name + " / " + c.name })),
  );
  const count = question.match(/(두|세|네|다섯|\d+)\s*(?:개|가지|분류|그룹|카테고리)/)?.[1];
  const n = { 두: 2, 세: 3, 네: 4, 다섯: 5 }[count] || +count || 80;
  const ids =
    chosen?.source === source.id ? chosen.ids : source.categories.slice(0, Math.min(n, 80)).map((c) => c.id);
  const categories = groups.filter((c) => ids.includes(c.id));
  const all = allLinks({ tabs: [source] });
  const page = offset >= all.length ? 0 : offset,
    links = all.slice(page, page + 35);
  const context = JSON.stringify({
    categories: categories.map((c, i) => [i + 1, c.name.slice(0, 60)]),
    bookmarks: links.map((v, i) => [
      i + 1,
      v.name.slice(0, 65),
      hostOf(v.url).slice(0, 60),
      (v.tags || []).join(",").slice(0, 45),
    ]),
  });
  return (
    <details className="hz-box">
      <summary>요청에서 북마크 변경안 준비 · {source.name}</summary>
      <Pick
        label="정리할 탭"
        value={source.id}
        items={h.page.tabs}
        set={(v) => {
          pick(v);
          skip(0);
          choose(null);
        }}
      />
      <small>
        기존 카테고리에서 이동할 위치를 고르세요. 요청에는 제목·호스트·태그와 분류 번호만 첨부됩니다.
      </small>
      <Multi items={groups} value={ids} limit={80} set={(ids) => choose({ source: source.id, ids })} />
      <div className="hz-line">
        <button disabled={!page} onClick={() => skip(page - 35)}>
          {tr("이전")}
        </button>
        <small>
          {tr("전체")} {all.length}개 중 {links.length ? page + 1 : 0}–{page + links.length} · {categories.length}개
          위치
        </small>
        <button disabled={page + 35 >= all.length} onClick={() => skip(page + 35)}>
          {tr("다음")}
        </button>
      </div>
      <button
        disabled={!links.length || !ids.length || context.length > 14000}
        onClick={() => build({ categories, links }, context)}
      >
        첨부를 선택 범위로 교체하고 초안 준비
      </button>
    </details>
  );
}
export function Counterexamples({ reason }) {
  const h = useCenter(),
    [key, pick] = useState(""),
    [from, start] = useState(() => localStamp(Date.now() - 3600000)),
    [until, end] = useState(() => localStamp()),
    [op, set] = useState("above"),
    [limit, type] = useState("80");
  const probe = h.probes.find((p) => p.id === key) || h.probes[0];
  const query = useQuery({
    queryKey: ["hub-chart", h.owner, probe?.id, probe?.state?.at],
    queryFn: () => api("hub/probes/" + probe.id),
    enabled: !!probe,
  });
  const a = Date.parse(from) / 1000,
    b = Date.parse(until) / 1000;
  const match = query.data && limit !== "" && b > a && against({ history: query.data }, a, b, op, +limit);
  return (
    <details className="hz-box">
      <summary>원인 후보의 반대 근거 찾기</summary>
      <small>
        {reason || "분석할 증상"} · 원인 후보 지표가 사건 내내 임계값을 넘었고 직전 같은 길이의 구간에서는
        넘지 않았다는 가설을 확인합니다. 이전 구간이 실제 정상인지는 기록과 대조하세요.
      </small>
      {probe ? (
        <>
          <Pick
            label="원인 후보"
            items={h.probes.map((p) => ({ id: p.id, name: p.config.name }))}
            value={probe.id}
            set={pick}
          />
          <div className="hc-pair">
            <DateField
              type="datetime-local"
              aria-label="사건 시작"
              value={from}
              onChange={(e) => start(e.target.value)}
            />
            <DateField
              type="datetime-local"
              aria-label="사건 종료"
              value={until}
              onChange={(e) => end(e.target.value)}
            />
          </div>
          <div className="hc-pair">
            <input
              type="number"
              aria-label="가설 임계값"
              value={limit}
              onChange={(e) => type(e.target.value)}
            />
            <select value={op} onChange={(e) => set(e.target.value)}>
              <option value="above">이상</option>
              <option value="below">이하</option>
            </select>
          </div>
          {query.error && <small>{query.error.message}</small>}
          {match && (
            <>
              {[
                [match.inside, "사건 중 조건 불일치", match.count],
                [match.outside, "직전 구간에도 발생", match.normal],
              ].map(([rows, title, total]) => (
                <div key={title} className="hz-box">
                  <b>
                    {title} · {total ? rows.length + " / " + total : "수집된 표본 없음"}
                  </b>
                  {rows.slice(-8).map((v) => (
                    <small key={v.at}>
                      {stamp(v.at)} · {+v.value.toFixed(3)}
                    </small>
                  ))}
                </div>
              ))}
              <small>
                다음 관측 ·{" "}
                {!match.count || !match.normal
                  ? "두 구간에 모두 측정값이 있는지 수집 시각과 누락을 확인하세요."
                  : match.inside.length
                    ? "불일치 시각 전후의 오류율과 응답 시간을 더 짧은 간격으로 확인하세요."
                    : match.outside.length
                      ? "이전에도 같은 값이 발생했을 때 요청량과 오류율이 달랐는지 확인하세요."
                      : "회복 뒤에도 지표가 같은지 확인하세요. 표본만으로 원인을 단정할 수 없습니다."}
              </small>
            </>
          )}
        </>
      ) : (
        <small>자동화에서 지표 규칙을 먼저 등록하세요.</small>
      )}
    </details>
  );
}
