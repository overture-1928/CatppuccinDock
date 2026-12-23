import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import {Photos} from "../../workspace/media/Photos"
import {Folder} from "../../bookmarks/sites/Folder"
import {TextStudy} from "../../workspace/research/Study"
import {Paper,Split} from "../../workspace/media/Scan"
import {Notifications} from "../../dock/insights/Resume"
import {usePositions,mark} from "../../music/audio/listening"
import { useEffect, useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { Section, remote, QueryState } from "../../dock/center/Bridge";
import { FileTools } from "../../operations/services/Remote";
import { Sync } from "../../operations/services/Fleet";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { Basket } from "../Desk";
import { format, newKey } from "../core";
import { files } from "../lab/vault";

const picture = /\.(jpeg|jpg|webp|png|gif)$/i;
function useURL(file, type) {
  const [url, set] = useState("");
  useEffect(() => {
    if (!file) return;
    const value = URL.createObjectURL(
      file.slice(0, file.size, type || file.type || "application/octet-stream"),
    );
    set(value);
    return () => URL.revokeObjectURL(value);
  }, [file, type]);
  return url;
}
function Thumb({ item, open }) {
  const url = useURL(item.file);
  return (
    <button className="fg-record" onClick={open}>
      <img loading="lazy" alt={item.name} src={url || undefined} />
      <small>{item.name}</small>
    </button>
  );
}
function Viewer({ item, back, put }) {
  const h = useCenter(),
    qc = useQueryClient(),
    [name, rename] = useState(item.name),
    [album, move] = useState(item.album),
    [page, go] = useState(h.desk.tray.focus?.id===item.id?h.desk.tray.focus.page:1),
    [chapters, load] = useState(item.chapters||[]),
    [text, set] = useState(item.text || ""),
    [query, search] = useState("");
  const saved=usePositions(h),prior=saved.data?.find(v=>v.kind==="book"&&v.id===item.id)
  const recordChapter = h.plus.ready && !h.plus.prefs.paused_media?.includes("book")
  useEffect(()=>{
   if(chapters.length&&recordChapter)mark({id:item.id,title:item.name,kind:"book"},page,chapters.length).catch(()=>{})
  },[chapters.length,page,item.id,item.name,recordChapter])
  const pdf = /\.pdf$/i.test(item.name),
    book = /\.epub$/i.test(item.name);
  const url = useURL(item.file, pdf ? "application/pdf" : undefined);
  async function read(mode) {
    return h.desk.tray.track(item.name+" · "+mode,async()=>{
    const result = await api("hub/forge/read/" + mode + "?page=" + page, {
      method: "POST",
      body: item.file,
      headers: { "Content-Type": "application/octet-stream" },
    });
    if (mode === "epub"||mode==="pages") {
      const pages=result.chapters.map((s,i)=>s||item.scans?.[i+1]?.text||"")
      load(pages);
      go(Math.min(pages.length,mode==="epub"?prior?.position||page:page));
      await put({...item,chapters:pages,truncated:!!result.truncated})
    } else {
      set(result.text);
      const pages=chapters.map((s,i)=>i+1===page?result.text:s)
      load(pages)
      await put({ ...item, chapters:pages,scans:{...item.scans,[page]:result},text: result.text });
    }
    },{file:item.id})
  }
  return (
    <div className="fg">
      <div className="hc-row">
        <button onClick={back}>← 목록</button>
        <strong>{item.name}</strong>
        {url && (
          <a href={url} download={item.name}>
            내려받기
          </a>
        )}
      </div>
      <div className="hc-row">
        <input aria-label="파일 이름" value={name} onChange={(e) => rename(e.target.value)} />
        <input aria-label="앨범 이름" value={album} onChange={(e) => move(e.target.value)} />
        <button
          disabled={!name.trim() || !album.trim()}
          onClick={() => put({ ...item, name, album, text })}
        >
          {tr("변경 저장")}
        </button>
        <button onClick={async () => await askUser("이 브라우저의 사본을 삭제할까요?") && put(item, true)}>{tr("삭제")}</button>
      </div>
      {picture.test(item.name) && url && (
        <img
          src={url}
          alt={item.name}
          style={{ maxWidth: "100%", maxHeight: "48vh", objectFit: "contain" }}
        />
      )}
      {pdf && url && <iframe title="PDF 문서" src={url + "#page=" + page} />}
      {pdf&&<button onClick={()=>h.perform(()=>read("pages"),"")}>PDF 본문과 분할 후보 읽기</button>}
      {item.truncated&&<small>처음 80만 자까지만 표시합니다.</small>}
      {book && <button onClick={() => h.perform(() => read("epub"), "")}>{prior?prior.position+"장 이어 읽기":"EPUB 본문 열기"}</button>}
      {chapters.length > 0 && (
        <>
          <div className="hc-row">
            <button disabled={page <= 1} onClick={() => go(page - 1)}>
              {tr("이전")}
            </button>
            {page} / {chapters.length}
            <button disabled={page >= chapters.length} onClick={() => go(page + 1)}>
              {tr("다음")}
            </button>
            <input placeholder="책 전체에서 찾기" value={query} onChange={(e) => search(e.target.value)} />
            {query &&
              chapters.map(
                (s, i) =>
                  s.includes(query) && (
                    <button key={i} onClick={() => go(i + 1)}>
                      {i + 1}장
                    </button>
                  ),
              )}
          </div>
          {!!chapters[page-1]&&<TextStudy key={page} id={item.id} title={item.name} source="file" page={page} text={chapters[page-1]}/>}
          {pdf&&<Split key={Object.keys(item.scans||{}).length} item={item} chapters={chapters} put={put}/>}
        </>
      )}
      {/\.(md|txt|log|json|csv)$/i.test(item.name) && (
        <button onClick={() => h.perform(async () => {const text=await item.file.slice(0,250000).text();set(text);await put({...item,text})}, "")}>
          텍스트 보기
        </button>
      )}
      {(pdf || picture.test(item.name)) && (
        <div className="hc-row">
          {pdf && (
            <label>
              페이지
              <input type="number" min={1} max={2000} value={page} onChange={(e) => go(+e.target.value)} />
            </label>
          )}
          <button onClick={() => h.perform(() => read("ocr"), "문자인식을 완료했습니다.")}>
            한글 · 영문 OCR
          </button>
          <small>독 서버에서 선택한 파일을 처리합니다. 결과는 이 기기에 저장합니다.</small>
        </div>
      )}
      {item.scans?.[page]&&<Paper key={page} scan={item.scans[page]} query={h.desk.tray.focus?.id===item.id?h.desk.tray.focus.query:""}/>}
      {!!text&&!chapters.length&&<TextStudy id={item.id} source="file" page={page} title={item.name} text={pdf?item.scans?.[page]?.text||"":text}/>}
      {text && (
        <>
          <textarea aria-label="문서 본문" value={text} onChange={(e) => set(e.target.value)} />
          <button
            onClick={() =>
              h.perform(async () => {
                await write("ai/documents", { title: item.name.slice(0, 160), text });
                qc.invalidateQueries({ queryKey: ["assistant", h.owner] });
              }, "계정의 AI 자료에 저장했습니다.")
            }
          >
            AI 자료에도 본문 저장
          </button>
        </>
      )}
    </div>
  );
}
function Library() {
  const h = useCenter(),
    { queue, update } = h.forge.media,
    [id, pick] = useState(""),
    [term, filter] = useState(""),
    [album, choose] = useState(""),
    [photos, toggle] = useState(false);
  const account = useQuery({ queryKey: ["account-files", h.owner], queryFn: () => api("hub/forge/files") });
  const q = useQuery({ queryKey: ["documents", h.owner], queryFn: () => files(h.owner), networkMode: "always" });
  const list = q.data || [],
    items = list
      .filter(
        (r) =>
          (!album || r.album === album) &&
          (!photos || picture.test(r.name)) &&
          [r.name, r.text, r.source].join(" ").toLowerCase().includes(term.toLowerCase()),
      )
      .sort((a, b) => b.at - a.at);
  useEffect(()=>{
    // A just-imported file can still be missing from the cached list during the IndexedDB read.
    if (!h.desk.book || q.isFetching || q.isPending) return;
    if (q.data?.some(v => v.id === h.desk.book.id)) pick(h.desk.book.id);
    else h.perform(async () => { throw q.error || Error("이 기기에서 해당 전자책 파일을 찾을 수 없습니다."); });
    h.desk.setBook(null);
  }, [h.desk.book, q.data, q.isFetching, q.isPending, q.error]);
  const item = list.find((i) => i.id === id);
  async function put(r, del = false) {
    await files(h.owner, del ? "delete" : "put", r);
    await q.refetch();
    if (del) pick("");
  }
  return (
    <div className="fg">
      {queue.length > 0 && (
        <section>
          <div className="hc-row">
            <b>전송 대기열</b>
            <button onClick={() => update((old) => old.filter((r) => r.status !== "완료"))}>
              완료 항목 비우기
            </button>
          </div>
          {queue.map((r) => (
            <div className="hc-row" key={r.id}>
              {r.name}
              <small>{r.error || r.status} {r.detail}</small>
              {r.status === "오류" && (
                <button
                  onClick={() =>
                    update((old) => old.map((v) => (v === r ? { ...v, status: "대기", error: "" } : v)))
                  }
                >
                  재시도
                </button>
              )}
              {!["전송 중", "완료"].includes(r.status) && (
                <button onClick={() => update((old) => old.filter((v) => v !== r))}>{tr("제거")}</button>
              )}
            </div>
          ))}
        </section>
      )}
      <details>
        <summary>계정 보관함 · {account.data?.length || 0}{tr("개")}</summary>
        <small>
          다른 기기로 옮길 원본을 선택해 업로드하세요. 파일당 24 MiB, 계정당 최대 120개와 64 MiB를
          지원합니다.
        </small>
        <QueryState query={account} />
        {account.data?.map((v) => (
          <div className="hc-row" key={v.id}>
            <strong>{v.name}</strong>
            <small>
              {v.album} · {Math.ceil(v.size / 1024)} KB
            </small>
            <button
              onClick={() =>
                update((old) => [
                  ...old,
                  {
                    id: newKey(),
                    remote: v.id,
                    name: v.name,
                    album: v.album,
                    status: "대기",
                    source: "계정",
                  },
                ])
              }
            >
              이 기기로 가져오기
            </button>
            <button
              onClick={async () =>
                await askUser("계정에서 이 파일을 삭제할까요?") &&
                h.perform(async () => {
                  await write("forge/files/" + v.id, undefined, "DELETE");
                  await account.refetch();
                })
              }
            >
              계정 사본 삭제
            </button>
          </div>
        ))}
      </details>
      <QueryState query={q} />
      {item ? (
        <Viewer key={id} item={item} back={() => pick("")} put={put} />
      ) : (
        <>
          <small>
            이 브라우저의 계정별 보관함입니다. 아래 파일 탐색에서 WebDAV 또는 S3 자료를 가져올 수 있습니다.
          </small>
          <label>
            기기 파일 추가 · 파일당 24 MiB
            <input
              type="file"
              multiple
              onChange={(e) => {
                const items = [...e.target.files]
                  .slice(0, 60)
                  .map((file) => ({ file, id: newKey(), name: file.name, status: "대기", album }));
                update((old) => [...old, ...items]);
                e.target.value = "";
              }}
            />
          </label>
          <Folder account={account}/>
          <Photos pictures={list.filter(v=>picture.test(v.name))} open={pick} Thumb={Thumb} query={q}/>
          <div className="hc-row">
            <input
              placeholder="파일 또는 OCR 본문 검색"
              value={term}
              onChange={(e) => filter(e.target.value)}
            />
            <select aria-label="앨범 필터" value={album} onChange={(e) => choose(e.target.value)}>
              <option value="">모든 앨범</option>
              {[...new Set(list.map((r) => r.album))].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
            <button aria-pressed={photos} onClick={() => toggle(!photos)}>
              사진만 보기
            </button>
            <small>{items.length}{tr("개")}</small>
          </div>
          {photos ? (
            <div className="fg-media">
              {items.map((r) => (
                <Thumb key={r.id} item={r} open={() => pick(r.id)} />
              ))}
            </div>
          ) : (
            <div className="fg-scroll">
              {items.map((r) => (
                <div className="hc-row" key={r.id}>
                  <button onClick={() => pick(r.id)}>{r.name}</button>
                  <button
                    disabled={r.file.size > 24 * 1024 ** 2 || r.name.length > 80 || r.album.length > 80}
                    onClick={() =>
                      update((old) => [
                        ...old,
                        {
                          id: newKey(),
                          name: r.name,
                          album: r.album,
                          file: r.file,
                          upload: true,
                          status: "대기",
                        },
                      ])
                    }
                  >
                    계정으로 보내기
                  </button>
                  <small>
                    {r.album} · {r.source} · {Math.ceil(r.file.size / 1024)} KB
                  </small>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
import {Annotations} from "../../workspace/media/Clips"
function Media() {
  const h = useCenter(),
    f = h.forge,
    list = f.desk.stations,
    [title, edit] = useState(""),
    [url, set] = useState(""),
    [podcast, check] = useState(false),
    [episodes, load] = useState([]);
  const positions=usePositions(h)
  const valid = () => {
    try {
      const u = new URL(url);
      return u.protocol === "https:" && !u.username && !u.password;
    } catch {
      return false;
    }
  };
  return (
    <div className="fg">
      {f.media.track?.podcast&&<Annotations key={f.media.track.url} item={{kind:"podcast",id:f.media.track.url,title:f.media.track.name}} player={f.media.audio}/>}
      <small>재생하면 브라우저가 해당 오디오 주소에 연결됩니다. 하단바에서 제어할 수 있습니다.</small>
      <div className="hc-row">
        <input
          placeholder="방송 이름"
          maxLength={80}
          value={title}
          onChange={(e) => edit(e.target.value)}
        />
        <input placeholder="HTTPS 오디오 또는 RSS 주소" value={url} onChange={(e) => set(e.target.value)} />
        <button aria-pressed={podcast} onClick={() => check(!podcast)}>
          팟캐스트 RSS
        </button>
        <button
          disabled={!title || !valid()}
          onClick={() => f.save({ stations: [...list, { title, url, podcast }] })}
        >
          {tr("등록")}
        </button>
      </div>
      {list.map((s, i) => (
        <div key={i} className="hc-row">
          <strong>{s.title}</strong>
          <button
            onClick={() =>
              s.podcast
                ? h.perform(
                    async () => load(await write("forge/podcast", { url: s.url })),
                    "목록을 확인했습니다.",
                  )
                : f.media.play({ name: s.title, url: s.url })
            }
          >
            {s.podcast ? "에피소드" : "재생"}
          </button>
          {s.podcast&&<Notifications station={s}/>}
          <button onClick={() => f.save({ stations: list.filter((v) => v !== s) })}>{tr("삭제")}</button>
        </div>
      ))}
      {episodes.map((v, i) => (
        <button key={i} onClick={() => f.media.play({...v,podcast:true})}>
          {v.name} {positions.data?.some(p=>p.id===v.url)&&" · 이어 듣기"}
        </button>
      ))}
    </div>
  );
}
function Mail() {
  const h = useCenter(),
    s = h.services.filter((v) => v.provider === "imap"),
    [rows, set] = useState([]),
    [q, filter] = useState(""),
    [errors, show] = useState([]);
  return (
    <div className="fg">
      <small>
        설정에서 IMAP 연결을 등록하세요. 연결별 최근 25건의 제목, 보낸 사람과 날짜를 읽음 처리 없이
        조회합니다.
      </small>
      <div className="hc-row">
        <button
          disabled={!s.length}
          onClick={() =>
            h.perform(async () => {
              const items = [],
                bad = [];
              for (const v of s)
                try {
                  const data = await remote(v.id, "mail");
                  items.push(...data.items.map((r) => ({ ...r, mail: v.name })));
                } catch (e) {
                  bad.push(v.name + " · " + e.message);
                }
              show(bad);
              set(items.sort((a, b) => b.at - a.at));
            }, "")
          }
        >
          받은편지함 조회
        </button>
        <input placeholder="제목, 보낸 사람 검색" value={q} onChange={(e) => filter(e.target.value)} />
      </div>
      {errors.map((m, i) => (
        <small key={i}>{m}</small>
      ))}
      {rows
        .filter((r) => JSON.stringify(r).toLowerCase().includes(q.toLowerCase()))
        .map((r, i) => (
          <section key={i}>
            <b>{r.title}</b>
            <p>
              {r.mail} · {r.sender} · {format(r.at)}
            </p>
            <button onClick={() => h.today.add(r.title.slice(0, 160), h.date)}>{tr("할 일 추가")}</button>
          </section>
        ))}
    </div>
  );
}
function Writer({ room, index, refresh }) {
  const h = useCenter(),
    v = room.entries[index],
    [editing, set] = useState(null),
    [error, fail] = useState(""),
    [sending, busy] = useState(false),
    [composing, ime] = useState(false);
  const latest = useRef("");
  const save = async (body) => {
    busy(true);
    try {
      await write("forge/live/" + room.owner + "/" + room.key, { ...body, index, title: v.title }, "PUT");
      await refresh();
      set(latest.current === body.text ? null : { base: body.text, text: latest.current });
    } catch (e) {
      fail(e.message);
    } finally {
      busy(false);
    }
  };
  useEffect(() => {
    if (!editing || sending || composing || error) return;
    const t = setTimeout(() => save(editing), 500);
    return () => clearTimeout(t);
  }, [editing, sending, composing, error]);
  const writable = room.role !== "view";
  return (
    <div className="fg">
      <div className="hc-row">
        <strong>{v.title}</strong>
        <small>
          {!writable ? "읽기 전용" : sending ? "저장 중" : editing ? "수정 중" : "공유됨"} ·{" "}
          {h.live ? "연결됨" : "동기화"}
        </small>
      </div>
      <textarea
        aria-label={tr("실시간 공동 편집")}
        rows={7}
        readOnly={!writable}
        maxLength={2000}
        value={editing?.text ?? v.detail}
        onCompositionStart={() => ime(true)}
        onCompositionEnd={() => ime(false)}
        onChange={(e) => {
          latest.current = e.target.value;
          set({ base: editing?.base ?? v.detail, text: e.target.value });
        }}
      />
      {editing && (
        <button disabled={sending} onClick={() => save(editing)}>
          지금 저장
        </button>
      )}
      {error && (
        <>
          <small role="alert">{error}</small>
          <pre>{v.detail}</pre>
          <button
            onClick={() => {
              set({ ...editing, base: v.detail });
              fail("");
            }}
          >
            현재 입력으로 병합 저장
          </button>
          <button
            onClick={() => {
              set(null);
              fail("");
            }}
          >
            공유본 사용
          </button>
        </>
      )}
    </div>
  );
}
function Live() {
  const h = useCenter(),
    [id, pick] = useState("");
  const q = useQuery({
    queryKey: ["rooms", h.owner],
    queryFn: () => api("hub/rooms"),
    refetchInterval: 1200,
    retry: false,
  });
  const rows = (q.data || [])
    .flatMap((r) => r.entries.map((v, i) => ({ room: r, index: i, v, key: r.owner + r.key + i })))
    .filter((i) => ["메모", "보드"].includes(i.v.kind));
  const current = rows.find((r) => r.key === id) || rows[0];
  return (
    <div className="fg">
      <small>
        세션 → 공유 작업 공간의 메모와 보드를 자동 저장합니다. 다른 위치의 수정은 합치고 겹친 문장은 직접
        검토합니다.
      </small>
      <QueryState query={q} />
      {current ? (
        <>
          <select aria-label="공동 문서" value={current.key} onChange={(e) => pick(e.target.value)}>
            {rows.map((r) => (
              <option key={r.key} value={r.key}>
                {r.room.title} · {r.v.title}
              </option>
            ))}
          </select>
          <Writer
            key={current.key + current.v.title}
            room={current.room}
            index={current.index}
            refresh={q.refetch}
          />
        </>
      ) : (
        <button onClick={() => h.setPanel("세션")}>공유 공간 만들기</button>
      )}
    </div>
  );
}
export function Cloud() {
  const h = useCenter();
  if (!h.forge.desk)
    return (
      <QueryState
        query={{ isError: !!h.forge.deskError, error: h.forge.deskError, isFetching: !h.forge.deskError }}
      />
    );
  return (
    <>
      <Basket />
      <Section name="파일 · 사진 앨범 · 전자책 · OCR" open={h.forge.media.queue.length > 0}>
        <Library />
      </Section>
      <FileTools />
      <Section name="라디오와 팟캐스트" open={!!h.forge.media.track}>
        <Media />
      </Section>
      <Section name="통합 받은편지함 · IMAP">
        <Mail />
      </Section>
      <Section name="실시간 공동 편집">
        <Live />
      </Section>
      <Sync />
      <Section name="브라우저 새 탭">
        <p>
          압축을 풀고 Chromium 확장 관리에서 개발자 모드로 폴더를 로드한 뒤 첫 새 탭에서 독 주소를
          입력하세요.
        </p>
        <a className="hc-link" href={appUrl("api/hub/extension?newtab=true")} download>
          새 탭 확장 내려받기
        </a>
      </Section>
    </>
  );
}
