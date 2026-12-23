import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { api } from "../../../shared/lib/api";
import { useDocument } from "../../dock/insights/Personal";
import { Reference, useRequest, RemoteLink } from "../../bookmarks/sites/Linked";

function blob(data, type) {
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type });
}
function Copy({ data, mime, name }) {
  const h = useCenter(),
    qc = useQueryClient();
  const items = (h.extra.projects || []).map((v) => ({ id: v.name, name: v.name }));
  const [project, to] = useState(""),
    [label, set] = useState(name.slice(0, 80)),
    [info, say] = useState(""),
    [busy, lock] = useState(false);
  const dest = project || items[0]?.name;
  async function save() {
    lock(true);
    try {
      const params = new URLSearchParams({ name: label.trim(), album: "프로젝트", project: dest });
      await api("hub/forge/files?" + params, {
        method: "POST",
        body: blob(data, mime),
        headers: { "Content-Type": "application/octet-stream" },
      });
      for (const key of ["attachments", "files", "forge-files"])
        qc.invalidateQueries({ queryKey: [key, h.owner] });
      say(dest + "에 사본을 첨부했습니다.");
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="fg">
      <input aria-label={tr("사본 이름")} maxLength={80} value={label} onChange={(e) => set(e.target.value)} />
      <button
        onClick={() => {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob(data, mime));
          a.download = label;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        }}
      >
        사본 내려받기
      </button>
      {dest ? (
        <>
          <Pick label="첨부 프로젝트" value={dest} items={items} set={to} />
          <button disabled={busy || !label.trim()} onClick={save}>
            프로젝트에 사본 첨부
          </button>
        </>
      ) : (
        <small>프로젝트를 등록하면 사본을 첨부할 수 있습니다.</small>
      )}
      <small role="status">{info}</small>
    </div>
  );
}
export function Pdf({ server }) {
  const [files, set] = useState([]),
    [operation, choose] = useState("order"),
    [pages, edit] = useState(""),
    [result, show] = useState(null),
    [error, say] = useState(""),
    [busy, lock] = useState(false);
  function change(next) {
    show(null);
    say("");
    set(next);
  }
  function add(list) {
    const next = [...files, ...list];
    if (
      next.length > 8 ||
      next.some((f) => !f.name.toLowerCase().endsWith(".pdf")) ||
      next.reduce((a, f) => a + f.size, 0) > 8388608
    )
      return say("PDF 8개, 합계 8 MiB 이내로 선택하세요.");
    change(next);
    if (next.length > 1) choose("merge");
  }
  async function run() {
    lock(true);
    say("");
    show(null);
    try {
      const params = new URLSearchParams({
        operation,
        pages: operation === "merge" ? "" : pages.replaceAll(" ", ""),
        lengths: files.map((f) => f.size).join(","),
      });
      show(
        await api("hub/catalogue/" + server + "/pdf?" + params, {
          method: "POST",
          body: new Blob(files),
          headers: { "Content-Type": "application/octet-stream" },
        }),
      );
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  const originals =
    result?.originals.flatMap((v, i) =>
      v.pages.map((text, n) => ({ text, file: files[i].name, page: n + 1 })),
    ) || [];
  return (
    <div className="fg">
      <fieldset disabled={busy} className="fg">
        <label
          className="hz-box"
          onDrop={(e) => {
            e.preventDefault();
            if (!busy) add(e.dataTransfer.files);
          }}
          onDragOver={(e) => e.preventDefault()}
        >
          PDF 끌어 놓기 · 합계 8 MiB
          <input
            type="file"
            multiple
            accept="application/pdf"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        {files.map((f, i) => (
          <div className="hz-line" key={i}>
            <b>
              {i + 1}. {f.name}
            </b>
            <button
              disabled={!i}
              onClick={() => {
                const a = files.slice();
                a.splice(i, 1);
                a.splice(i - 1, 0, f);
                change(a);
              }}
            >
              {tr("위로")}
            </button>
            <button onClick={() => change(files.filter((_, j) => i !== j))}>{tr("제거")}</button>
          </div>
        ))}
        <Pick
          label={tr("작업")}
          items={[
            { id: "order", name: "정렬 · 추출" },
            { id: "split", name: "여러 파일로 분리" },
            { id: "merge", name: "대기열 순서로 합치기" },
          ]}
          value={operation}
          set={(v) => {
            choose(v);
            show(null);
          }}
        />
        {operation !== "merge" && (
          <label>
            {operation === "order" ? "새 순서 · 예 3,1-2" : "파일별 범위 · 예 1-3;4-5 (최대 6개)"}
            <input
              value={pages}
              maxLength={1200}
              onChange={(e) => {
                edit(e.target.value);
                show(null);
              }}
            />
          </label>
        )}
        <small>실행 시 선택한 원문을 연결한 Stirling PDF에 보냅니다. 전체 250쪽 이내입니다.</small>
        <button
          disabled={busy || (operation === "merge" ? files.length < 2 : files.length !== 1 || !pages.trim())}
          onClick={run}
        >
          {busy ? "변환 중…" : "서버에 보내고 비교"}
        </button>
      </fieldset>
      <small role="alert">{error}</small>
      {result && (
        <>
          <b>
            {tr("원본")} {originals.length}쪽 → 결과 {result.results.length}{tr("개")}
          </b>
          {result.results.map((v, i) => (
            <div key={i} className="hz-box">
              <b>
                사본 {i + 1} · {v.pages.length}{tr("쪽 ·")} {Math.ceil(v.size / 1024)} KiB
              </b>
              <details>
                <summary>원본과 페이지별 본문 비교</summary>
                {v.pages.map((t, j) => {
                  const from = originals[v.order[j] - 1];
                  return (
                    <p key={j}>
                      {from.file} {from.page}쪽 → {j + 1}{tr("쪽")}<br />
                      {from.text || "추출 텍스트 없음"}
                      <br />
                      {t && t === from.text ? "첫 90자 일치" : t || "파일에서 직접 확인"}
                    </p>
                  );
                })}
              </details>
              <Copy
                {...v}
                mime="application/pdf"
                name={files[0].name.slice(0, -4).slice(0, 58) + "-사본-" + (i + 1) + ".pdf"}
              />
            </div>
          ))}
        </>
      )}
    </div>
  );
}
export function FieldNotes({ server, records }) {
  const [id, choose] = useState(""),
    [note, set] = useState(null),
    [photo, view] = useState(null),
    { request, busy, error } = useRequest(server);
  const key = id || records[0]?.id;
  return (
    <div className="fg">
      <Pick
        label="현장 기록"
        items={records.map((v) => ({ ...v, name: v.date + " · " + v.title }))}
        value={key || ""}
        set={(v) => {
          choose(v);
          set(null);
          view(null);
        }}
      />
      <button
        disabled={!key || busy}
        onClick={async () => {
          const v = await request("note", key);
          if (v) {
            set({ ...v, id: key });
            view(null);
          }
        }}
      >
        메모와 사진 목록
      </button>
      <small role="alert">{error}</small>
      {note && note.id === key && (
        <>
          {note.clipped && <small>48,000자까지만 가져왔습니다.</small>}
          <Reference rows={[note]} />
          {note.photos.map((v) => (
            <button
              key={v.id}
              disabled={busy}
              onClick={async () => {
                const res = await request("photo", key, v.id);
                if (res) view({ ...v, ...res, note: key });
              }}
            >
              사진 확인 · {v.title}
            </button>
          ))}
          {photo?.note === key && (
            <>
              <img
                alt={photo.title}
                style={{ maxWidth: "100%", maxHeight: 240, objectFit: "contain" }}
                src={"data:" + photo.mime + ";base64," + photo.data}
              />
              <Copy key={photo.id} {...photo} name={photo.title} />
            </>
          )}
        </>
      )}
    </div>
  );
}
export function Meetings({ server, records, close }) {
  const h = useCenter(),
    cal = useDocument("calendar"),
    { request, busy, error } = useRequest(server);
  const [event, pick] = useState(""),
    [id, select] = useState(""),
    [v, set] = useState(null),
    [task, type] = useState("");
  const url = records[0]?.url,
    rows = records.filter((r) => r.id),
    key = id || rows[0]?.id,
    selected = cal.rows.find((r) => r.id === event) || cal.rows[0];
  const place = [selected?.place, url].filter(Boolean).join(" ");
  return (
    <div className="fg">
      <RemoteLink url={url}>회의 문서 열기</RemoteLink>
      <Pick
        label="회의 일정"
        value={selected?.id || ""}
        set={pick}
        items={cal.rows.map((v) => ({ ...v, name: v.day + " · " + v.title }))}
      />
      {selected && <small>{place.length > 200 ? "일정 장소의 길이가 200자를 넘습니다." : place}</small>}
      <button
        disabled={!url || !selected || cal.busy || selected?.place.includes(url) || place.length > 200}
        onClick={() =>
          cal.save(
            cal.rows.map((r) => (r === selected ? { ...r, place } : r)),
            "일정에 연결했습니다.",
          )
        }
      >
        일정에 문서 연결
      </button>
      <small role="status">{cal.message}</small>
      <Pick
        label="저장 버전"
        items={rows.map((r) => ({ ...r, name: new Date(+r.id).toLocaleString() + " · " + r.size + "자" }))}
        value={key || ""}
        set={(s) => {
          select(s);
          set(null);
        }}
      />
      <button
        disabled={!key || busy}
        onClick={async () => {
          const res = await request("snapshot", key);
          if (res) set({ ...res, id: key, url, title: res.title + " · " + key });
        }}
      >
        버전 미리보기
      </button>
      <small role="alert">{error}</small>
      {v?.id === key && v && <Reference rows={[v]} />}
      <input placeholder="후속 할 일" value={task} maxLength={160} onChange={(e) => type(e.target.value)} />
      <button
        disabled={!task.trim()}
        onClick={() => {
          close();
          h.today.add(task.trim(), selected?.day);
        }}
      >
        할 일 작성
      </button>
    </div>
  );
}
export function Signing({ records }) {
  return (
    <div className="fg">
      <small>루트 폴더의 서명 대기 문서 중 최근 50건의 단계와 만료일입니다.</small>
      {records.length === 0 && <small>대기 중인 문서 없음</small>}
      {records.map((v, i) => (
        <section key={i} className="hz-box">
          <b>{v.title}</b>
          <p>
            발송 {v.sent} · 열람 {v.read} · 서명 {v.signed}/{v.total}
          </p>
          <progress value={v.signed} max={v.total || 1} />
          <small>{tr("만료")} {v.due || "미지정"}</small>
          <RemoteLink url={v.url}>Documenso에서 진행</RemoteLink>
        </section>
      ))}
    </div>
  );
}
export function Books({ server, records }) {
  const h = useCenter(),
    qc = useQueryClient(),
    q = useQuery({ queryKey: ["shared-home-rooms", h.owner], queryFn: () => api("hub/rooms") });
  const binding = records.find((v) => v.binding)?.binding;
  const rooms = (q.data || []).map((r) => ({ ...r, id: r.owner + "/" + r.key }));
  const [id, pick] = useState(binding ? binding.owner + "/" + binding.room : ""),
    [state, show] = useState(null),
    [busy, lock] = useState(false),
    [msg, say] = useState("");
  const room = rooms.find((r) => r.id === id) || rooms[0];
  const books = records.filter((v) => v.title),
    [book, choose] = useState(""),
    [from, start] = useState(1),
    [to, end] = useState(30),
    [page, at] = useState(1),
    [text, type] = useState("");
  const selected = books.find((r) => r.id === book) || books[0];
  const current = state?.history[0];
  async function send(action, body = {}) {
    lock(true);
    say("");
    try {
      const data = await write("catalogue/" + server + "/club/" + room.id, {
        action,
        revision: state?.revision || "",
        ...body,
      });
      show(data);
      at(data.history[0]?.start || 1);
      type("");
      qc.invalidateQueries({ queryKey: ["reading", h.owner, "booklore"] });
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="fg">
      <fieldset className="fg" disabled={busy}>
        <Pick
          label="독서 모임"
          items={rooms}
          value={room?.id || ""}
          set={(s) => {
            pick(s);
            show(null);
            type("");
          }}
        />
        {room ? (
          <button onClick={() => send("select")}>모임 불러오고 카드에 연결</button>
        ) : (
          <small>공유 공간을 먼저 만드세요.</small>
        )}
        <small role="status">{msg || q.error?.message}</small>
        {state && state.role !== "view" && (
          <details open={!current}>
            <summary>새 회차 정하기</summary>
            <Pick label="이번 도서" items={books} value={selected?.id || ""} set={choose} />
            <div className="hz-line">
              <label>
                시작 쪽
                <input
                  type="number"
                  min="1"
                  max="99999"
                  value={from}
                  onChange={(e) => start(+e.target.value)}
                />
              </label>
              <label>
                목표 쪽
                <input
                  type="number"
                  min={from}
                  max="99999"
                  value={to}
                  onChange={(e) => end(+e.target.value)}
                />
              </label>
            </div>
            <button
              disabled={!selected || from < 1 || to < from}
              onClick={() => send("target", { title: selected.title, start: from, end: to })}
            >
              도서와 범위 공유
            </button>
          </details>
        )}
        {current && (
          <b>
            {current.title} · {current.start}–{current.end}{tr("쪽")}
          </b>
        )}
        {current && state.role !== "view" && (
          <>
            <label>
              기록할 쪽
              <input
                type="number"
                min={current.start}
                max={current.end}
                value={page}
                onChange={(e) => at(+e.target.value)}
              />
            </label>
            <textarea
              placeholder="인용 또는 토론할 내용"
              maxLength={1000}
              value={text}
              onChange={(e) => type(e.target.value)}
            />
            <div className="hz-line">
              {["quote", "question"].map((a) => (
                <button
                  key={a}
                  disabled={!text.trim() || page < current.start || page > current.end}
                  onClick={() => send(a, { page, text })}
                >
                  {a === "quote" ? "인용 공유" : "질문 공유"}
                </button>
              ))}
            </div>
          </>
        )}
        {state?.history.map((r, i) => (
          <details key={r.id} open={!i}>
            <summary>
              {r.title} · {r.start}–{r.end}{tr("쪽 ·")} {r.items.length}{tr("건")}
            </summary>
            {r.items.map((v) => (
              <p key={v.id}>
                {v.kind === "quote" ? "인용" : "질문"} · {v.page}{tr("쪽 ·")} {v.by}
                <br />
                {v.text}
              </p>
            ))}
            {state.role === "owner" && (
              <button
                onClick={async () => {
                  if (await askUser("이 회차의 인용과 질문도 삭제합니다.")) send("remove", { id: r.id });
                }}
              >
                회차 삭제
              </button>
            )}
          </details>
        ))}
      </fieldset>
    </div>
  );
}
export function Table({ server, records }) {
  const h = useCenter(),
    qc = useQueryClient(),
    apps = h.forge.desk?.apps || [];
  const [lens, set] = useState(
    records.find((v) => v.lens)?.lens || { column: "", value: "", mapping: {}, app: "" },
  );
  const [ext, select] = useState(""),
    [local, pick] = useState(""),
    [info, say] = useState("");
  const rows = records.filter((r) => r.values),
    cols = [...new Set(rows.flatMap((r) => Object.keys(r.values)))].map((id) => ({ id, name: id }));
  const matches = rows.filter((r) => !lens.column || r.values[lens.column] === lens.value),
    v = matches.find((r) => r.id === ext) || matches[0],
    app = apps.find((a) => a.id === lens.app),
    localRow = app?.rows.find((r) => r.id === local) || app?.rows[0];
  const update = (p) => {
    set({ ...lens, ...p });
    say("");
  };
  async function save() {
    try {
      await write("catalogue/" + server + "/filter", lens, "PUT");
      qc.invalidateQueries({ queryKey: ["reading", h.owner, "grist"] });
      say("카드 필터와 열 대응을 저장했습니다.");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <div className="fg">
      <b>
        조회한 {rows.length}행 중 {matches.length}행 일치
      </b>
      <small>최대 80행, 열당 160자 기준입니다. 숫자와 텍스트를 비교합니다.</small>
      <Pick
        label="조건 열"
        items={cols}
        value={lens.column}
        empty="모두"
        set={(column) => update({ column, value: "" })}
      />
      {lens.column && (
        <Pick
          label="일치 값"
          value={lens.value}
          empty="빈 문자열"
          set={(value) => update({ value })}
          items={[...new Set(rows.map((r) => r.values[lens.column]).filter(Boolean))].map((id) => ({
            id,
            name: id,
          }))}
        />
      )}
      <Pick
        label="외부 기록"
        value={v?.id || ""}
        set={select}
        items={matches.map((r) => ({
          id: r.id,
          name: "#" + r.id + " · " + Object.values(r.values).slice(0, 2).join(" "),
        }))}
      />
      <Pick
        label="비교할 내 앱"
        value={app?.id || ""}
        items={apps}
        set={(app) => {
          update({ app, mapping: {} });
          pick("");
        }}
        empty="선택 안 함"
      />
      {app && (
        <Pick
          label="내 기록"
          value={localRow?.id || ""}
          set={pick}
          items={app.rows.map((r) => ({
            id: r.id,
            name: Object.values(r.values).slice(0, 2).join(" ") || r.id,
          }))}
        />
      )}
      {v &&
        Object.entries(v.values).map(([key, x]) => {
          const mapped = lens.mapping[key],
            y = mapped && localRow?.values[mapped];
          return (
            <section className="hz-box" key={key}>
              <b>
                {key} · {x}
              </b>
              {app && (
                <Pick
                  label={key + "에 대응할 필드"}
                  value={mapped || ""}
                  set={(id) => update({ mapping: { ...lens.mapping, [key]: id } })}
                  items={app.fields}
                  empty="연결 안 함"
                />
              )}
              {mapped && (
                <small>
                  {x === y ? "일치" : "차이"} · 내 기록 {y ?? "값 없음"}
                </small>
              )}
            </section>
          );
        })}
      <button onClick={save}>조건과 열 대응 저장</button>
      <small role="status">{info}</small>
    </div>
  );
}
