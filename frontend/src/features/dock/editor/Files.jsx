import {DateField} from "../../../shared/ui/DateField";
import { useState } from "react";
import { useRemote, QueryState, Servers, remote, blob } from "../center/Bridge";
import { uid } from "../../apps/kit";
import { Book } from "../../apps/collections/Records";
import { day } from "../../apps/collections/lifeTools";

export default function Files({ title, h }) {
  const mail = title === "개인 이메일 클라이언트";
  return (
    <Servers kinds={mail ? ["imap"] : ["webdav", "minio"]}>
      {(s) => (mail ? <Mail s={s} h={h} /> : <Explorer s={s} h={h} />)}
    </Servers>
  );
}
function save(file, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = name.replace(/[\\/]/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function Confirm({ value, change }) {
  return (
    <label>
      관리자 동작 허용 후 연결 이름 입력
      <input aria-label="동작 확인 이름" value={value} onChange={(e) => change(e.target.value)} />
    </label>
  );
}
function Mail({ s, h }) {
  const [id, pick] = useState(""),
    [filter, select] = useState(""),
    [text, change] = useState(""),
    [confirm, ask] = useState(""),
    [reply, set] = useState("");
  const inbox = useRemote(s.id, "inbox"),
    msg = useRemote(id ? s.id : "", "inbox", { item: id });
  const item = inbox.data?.items.find((v) => v.id === id),
    content = msg.data;
  function update(action, params) {
    return h.perform(
      async () => {
        await remote(s.id, action, { item: id, revision: content.revision, confirm, ...params });
        if (action === "reply") set("");
        ask("");
        await inbox.refetch();
      },
      action === "reply" ? "답장을 보냈습니다." : "분류를 변경했습니다.",
    );
  }
  return (
    <div className="wa-stack">
      <QueryState query={inbox} />
      <div className="wf-row">
        {["", "중요", "처리 완료", "읽음"].map((k) => (
          <button
            key={k}
            aria-pressed={filter === k}
            onClick={() => {
              pick("");
              select(k);
            }}
          >
            {k || "최근 40개"}
          </button>
        ))}
        <button onClick={() => inbox.refetch()}>새로고침</button>
      </div>
      {!id ? (
        <>
          <input placeholder="제목 · 발신자" value={text} onChange={(e) => change(e.target.value)} />
          {inbox.data?.items
            .filter(
              (v) =>
                (!filter || v.flags.includes(filter)) &&
                (v.name + " " + v.sender).toLowerCase().includes(text.toLowerCase()),
            )
            .map((v) => (
              <button
                key={v.id}
                onClick={() => {
                  pick(v.id);
                  set("");
                  ask("");
                }}
              >
                <b>{v.name}</b>
                <small>
                  {v.sender} · {v.date}
                </small>
              </button>
            ))}
        </>
      ) : (
        <>
          <button onClick={() => pick("")}>받은편지함으로</button>
          <QueryState query={msg} />
          {content && (
            <>
              <strong>{content.title}</strong>
              <small>{item?.sender}</small>
              <pre>{content.text}</pre>
              {content.files.map((name, at) => (
                <button
                  key={at}
                  onClick={() =>
                    h.perform(async () => save(await blob(s.id, "mailfile", { item: id, at }), name), "")
                  }
                >
                  첨부파일 · {name}
                </button>
              ))}
              <Book h={h} name="personal">
                {(b) => <Shipment book={b} msg={content} />}
              </Book>
              <Confirm value={confirm} change={ask} />
              <div className="wf-row">
                {["중요", "처리 완료", "읽음"].map((question) => (
                  <button
                    key={question}
                    aria-pressed={!!item?.flags.includes(question)}
                    disabled={confirm !== s.name || h.busy}
                    onClick={() => update("classify", { question, flag: !item?.flags.includes(question) })}
                  >
                    {question}
                  </button>
                ))}
              </div>
              <label>
                답장 · {content.to}
                <textarea
                  aria-label="답장 본문"
                  rows={5}
                  value={reply}
                  onChange={(e) => set(e.target.value)}
                  maxLength={10000}
                />
              </label>
              <small>등록된 메일 서버의 SMTP TLS 465와 동일 계정을 사용합니다.</small>
              <button
                disabled={!reply.trim() || !content.to || confirm !== s.name || h.busy}
                onClick={() => update("reply", { question: content.to, context: reply })}
              >
                위 주소로 답장 보내기
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
function Shipment({ book, msg }) {
  const [code, set] = useState(
    () =>
      msg.text.match(/(?:운송장|송장|tracking)(?: 번호|번호| number)?\s*[:#-]?\s*([A-Z0-9-]{6,40})/i)?.[1] ||
      "",
  );
  const [eta, date] = useState(() => msg.text.match(/\b20\d\d-\d\d-\d\d\b/)?.[0] || day());
  return (
    <details>
      <summary>배송 정보 가져오기</summary>
      <label>
        송장 번호
        <input value={code} onChange={(e) => set(e.target.value)} />
      </label>
      <label>
        도착 예정일 확인
        <DateField type="date" value={eta} onChange={(e) => date(e.target.value)} />
      </label>
      <button
        disabled={!eta || !code || book.data.parcels.some((x) => x.code === code)}
        onClick={() =>
          book.save({
            parcels: [
              ...book.data.parcels,
              {
                id: uid(),
                name: msg.title.slice(0, 80) || "주문",
                code,
                eta,
                state: "주문",
                steps: [day() + " · 메일에서 추가"],
              },
            ],
          })
        }
      >
        배송 통합 관리에 추가
      </button>
    </details>
  );
}
function Explorer({ h, s }) {
  const [pos, go] = useState({ item: "", bucket: "", cursor: "" }),
    [dir, set] = useState(""),
    [file, pick] = useState(null),
    [confirm, ask] = useState(""),
    [filter, search] = useState("");
  const q = useRemote(s.id, "files", pos);
  function open(item = "", bucket = pos.bucket, cursor = "") {
    go({ item, bucket, cursor });
    search("");
    set("");
    pick(null);
    ask("");
  }
  function upload(folder) {
    h.perform(async () => {
      if (!folder && file.size > 1048576) throw Error("1 MiB 이하만 올릴 수 있습니다.");
      const payload = folder
        ? ""
        : await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result.split(",")[1]);
            r.onerror = reject;
            r.readAsDataURL(file);
          });
      await remote(s.id, folder ? "mkdir" : "upload", {
        confirm,
        revision: q.data.revision,
        payload,
        bucket: pos.bucket,
        item: pos.item + (folder ? dir : file.name),
      });
      set("");
      pick(null);
      ask("");
      await q.refetch();
    }, "저장했습니다.");
  }
  return (
    <div className="wa-stack">
      <div className="wf-row">
        <button onClick={() => open("", "")}>최상위</button>
        {pos.bucket && <button onClick={() => open()}>{pos.bucket}</button>}
        {pos.item
          .split("/")
          .filter(Boolean)
          .map((p, i, a) => (
            <button key={i} onClick={() => open(a.slice(0, i + 1).join("/") + "/")}>
              {p}
            </button>
          ))}
      </div>
      <QueryState query={q} />
      <input placeholder="현재 목록에서 찾기" value={filter} onChange={(e) => search(e.target.value)} />
      {q.data && (s.provider === "webdav" || pos.bucket) && (
        <details>
          <summary>새 폴더 · 파일 올리기</summary>
          <Confirm value={confirm} change={ask} />
          <input value={dir} aria-label="새 폴더 이름" onChange={(e) => set(e.target.value)} />
          <button
            disabled={!dir || dir.includes("/") || confirm !== s.name || h.busy}
            onClick={() => upload(true)}
          >
            폴더 만들기
          </button>
          <input
            key={pos.item}
            type="file"
            aria-label="올릴 파일"
            onChange={(e) => pick(e.target.files[0])}
          />
          <button disabled={!file || confirm !== s.name || h.busy} onClick={() => upload(false)}>
            새 파일 올리기 · 1 MiB
          </button>
        </details>
      )}
      {q.data?.rows
        .filter((r) => r.name.toLowerCase().includes(filter.toLowerCase()))
        .map((r, i) => (
          <div key={i} className="wa-pair">
            {r.folder ? (
              <button onClick={() => open(r.key || "", r.bucket || pos.bucket)}>▸ {r.name}</button>
            ) : (
              <>
                <span>
                  {r.name} · {Math.ceil(r.size / 1024)} KB
                </span>
                <button
                  disabled={r.size > 8388608}
                  onClick={() =>
                    h.perform(
                      async () =>
                        save(await blob(s.id, "preview", { item: r.key, bucket: pos.bucket }), r.name),
                      "",
                    )
                  }
                >
                  내려받기 · 최대 8 MiB
                </button>
              </>
            )}
          </div>
        ))}
      {q.data?.cursor && <button onClick={() => open(pos.item, pos.bucket, q.data.cursor)}>다음 목록</button>}
      {q.data?.truncated && <small>처음 1,000개를 표시합니다.</small>}
    </div>
  );
}
