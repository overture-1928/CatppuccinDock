import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { api } from "../../../shared/lib/api";
import { newKey } from "../../studio/core";
function useRooms() {
  const h = useCenter();
  return useQuery({ queryKey: ["bulletin-rooms", h.owner], queryFn: () => api("hub/rooms"), gcTime: 0 });
}
const options = (q) =>
  (q.data || []).map((v) => ({
    id: v.owner + "/" + v.key,
    name: v.title + (v.role === "view" ? " · 보기 전용" : ""),
  }));
export function BoardPicker({ value, set }) {
  const q = useRooms();
  return (
    <>
      <Pick value={value} set={set} label="암호화할 로컬 게시판" items={options(q)} empty="포함하지 않음" />
      <small>
        {q.error?.message ||
          "공유 작업 공간의 공지·점검·텍스트 자료를 보관합니다. 다른 사람이 권한을 회수해도 이미 저장한 사본은 남습니다."}
      </small>
    </>
  );
}
export function Bulletin() {
  const h = useCenter(),
    q = useRooms(),
    rooms = options(q),
    [choice, set] = useState("");
  const id = rooms.some((v) => v.id === choice) ? choice : rooms[0]?.id;
  return (
    <div className="dk-body">
      <small>
        외부 서비스 없이 내부 서버에서 사용합니다. 서버 연결도 끊기면 암호화 사본에서 글을 추가하거나 수정할
        수 있습니다.
      </small>
      {id ? (
        <>
          <Pick label={tr("게시판 공간")} value={id} set={set} items={rooms} />
          <Posts key={id} room={id} />
        </>
      ) : (
        <small>{q.error?.message || "세션의 공유 작업 공간을 먼저 만들어 주세요."}</small>
      )}
      <button onClick={() => h.setPanel("전송")}>오프라인 북마크와 메모에서 게시판 저장</button>
    </div>
  );
}
function Posts({ room }) {
  const h = useCenter(),
    path = "bulletin/" + room,
    q = useQuery({
      queryKey: ["bulletin", h.owner, room],
      queryFn: () => api("hub/" + path),
      retry: false,
      refetchInterval: 30000,
      gcTime: 0,
    });
  const [draft, set] = useState(null),
    [conflict, clash] = useState(false),
    [busy, lock] = useState(false),
    [msg, say] = useState("");
  if (q.error || !q.data) return <small role="status">{q.error?.message || "게시판을 여는 중…"}</small>;
  const data = q.data,
    can = data.role !== "view",
    current = draft && data.items.find((v) => v.id === draft.id);
  function start(v) {
    set(v);
    clash(false);
    say("");
  }
  async function submit(v, remove = false) {
    lock(true);
    try {
      const { id, revision, title, kind, state, text } = v;
      const r = await write(path, { edits: [{ id, revision, title, kind, state, text, remove }] }, "PUT");
      await q.refetch();
      if (r.conflicts.length) {
        clash(true);
        say("글이 변경됐습니다. 현재 게시물과 편집본을 대조하세요.");
      } else {
        start(null);
        say(remove ? "게시물을 삭제했습니다." : "게시했습니다.");
      }
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className="hz-line">
        <b>
          {data.title} · {data.items.length}{tr("건")}
        </b>
        {can && !draft && (
          <button
            onClick={() =>
              start({ id: newKey(), revision: "", title: "", kind: "공지", state: "안내", text: "" })
            }
          >
            {tr("게시물 작성")}
          </button>
        )}
        <button disabled={busy} onClick={() => q.refetch()}>
          {tr("글 새로고침")}
        </button>
      </div>
      {can && draft && (
        <section className="hz-box">
          <label>
            {tr("게시물 제목")}
            <input
              maxLength={80}
              value={draft.title}
              onChange={(e) => set({ ...draft, title: e.target.value })}
            />
          </label>
          <div className="hz-line">
            {[
              ["kind", "분류", ["공지", "점검", "오프라인 자료"]],
              ["state", "처리 상태", ["안내", "진행", "완료"]],
            ].map(([k, name, items]) => (
              <Pick
                key={k}
                label={name}
                value={draft[k]}
                items={items.map((id) => ({ id, name: id }))}
                set={(v) => set({ ...draft, [k]: v })}
              />
            ))}
          </div>
          <label>
            {tr("게시물 내용")}
            <textarea
              rows={5}
              maxLength={10000}
              value={draft.text}
              onChange={(e) => set({ ...draft, text: e.target.value })}
            />
          </label>
          {conflict && (
            <>
              <small>서버 · {current?.text || "삭제됨"}</small>
              <button onClick={() => start({ ...draft, revision: current?.revision || "" })}>
                내 편집본으로 다시 검토
              </button>
            </>
          )}
          <div className="hz-line">
            <button
              disabled={conflict || busy || !draft.title.trim() || !draft.text.trim()}
              onClick={() => submit(draft)}
            >
              {tr("게시물 저장")}
            </button>
            <button disabled={busy} onClick={() => start(null)}>
              {tr("취소")}
            </button>
          </div>
        </section>
      )}
      <small role="status">{msg}</small>
      {data.items.map((v) => (
        <article key={v.id} className="hz-box">
          <b>
            {v.kind} · {v.title} · {v.state}
          </b>
          <small>
            {v.author} · {new Date(v.at * 1000).toLocaleString()}
          </small>
          <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{v.text}</div>
          {can && !draft && (
            <div className="hz-line">
              <button disabled={busy} onClick={() => start(v)}>
                {tr("글 수정")}
              </button>
              <button
                disabled={busy}
                onClick={async () => {
                  if (await askUser("게시물을 삭제할까요?")) submit(v, true);
                }}
              >
                {tr("글 삭제")}
              </button>
            </div>
          )}
        </article>
      ))}
    </>
  );
}
