import {ask as askUser} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import {Attachments} from "../../operations/inventory/Assets"
import {TextStudy} from "../research/Study"
import { ImagePreview } from "../ImagePreview";
import {useKnowledge, GraphPaths, nodeName} from "../../dock/insights/GraphPaths";
import {newKey} from "../../studio/core"
import { useState, useRef, useEffect } from "react";
import { analyzeBookmarkUrl } from "../../bookmarks/bookmarkUrls";
import { stored } from "../../../shared/core/storage";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { Picker, Multi, Remove } from "../../dock/appearance/Customize";
import { useRecords, appName, QueryState, useGo, Section, Servers, useRemote, remote } from "../../dock/center/Bridge";
import { useOps } from "../../dock/center/Desk";

export function usePages(h) {
  return useQuery({
    queryKey: ["dock-pages", h.owner],
    queryFn: () => api("hub/pages"),
    enabled: !!h.ready,
    staleTime: 60000,
  });
}
function usePage(id) {
  const h = useCenter();
  return useQuery({
    queryKey: ["dock-page", h.owner, id],
    queryFn: () => api("hub/pages/" + id),
    gcTime: 20000,
    staleTime: 15000,
  });
}
export function PagePreview({ id }) {
  const { data } = usePage(id);
  if (!data) return null;
  return (
    <>
      <strong>{data.title}</strong>
      {data.images[0] && (
        <img className="bridge-shot" alt="저장한 화면" src={"data:image/jpeg;base64," + data.images[0]} />
      )}
      <small>{data.text.slice(0, 90)}</small>
      <small>{new Date(data.at * 1000).toLocaleString(displayLocale())} 보관</small>
    </>
  );
}
export function SavedArticle() {
  const h = useCenter(),
    q = usePage(h.readingPage);
  const root=useRef(null)
  useEffect(()=>{
    const box=root.current?.closest(".hc-content")
    if(!box||!q.data||h.forge.masked)return
    const id=h.readingPage,t=h.desk.tray
    const last=t.article?.id===id?t.article:null
    if(last)box.scrollTop=last.top
    let timer
    const save=()=>t.read({id,title:q.data.title,top:box.scrollTop})
    const record=()=>{clearTimeout(timer);timer=setTimeout(save,180)}
    save();box.addEventListener("scroll",record)
    return ()=>{clearTimeout(timer);box.removeEventListener("scroll",record)}
  },[h.readingPage,q.data?.at,h.forge.masked])
  return (
    <>
      <button onClick={() => h.setPanel("북마크")}>북마크로 돌아가기</button>
      <QueryState query={q} />
      {q.data && (
        <article ref={root} className="bridge-article">
          <h2>{q.data.title}</h2>
          <small>
            {new Date(q.data.at * 1000).toLocaleString(displayLocale())} · {q.data.url}
          </small>
          {q.data.images.map((d, i) => (
            <img
              key={i}
              alt={q.data.captured ? "저장한 화면" : "보관 이미지"}
              src={"data:image/jpeg;base64," + d}
            />
          ))}
          <TextStudy key={h.readingPage} id={h.readingPage} source="article" title={q.data.title} text={q.data.text}/>
        </article>
      )}
    </>
  );
}
export function BookmarkAssist({ link }) {
  const h = useCenter(),
    qc = useQueryClient(),
    pages = usePages(h);
  const saved = pages.data?.find((r) => r.id === link.id);
  const [capture, set] = useState(null),
    [error, fail] = useState("");
  async function store(data) {
    if (saved && !await askUser("기존 보관본을 교체할까요?")) return;
    if (
      await h.perform(async () => {
        await write("pages/" + link.id, data);
        await pages.refetch();
        qc.removeQueries({ queryKey: ["dock-page", h.owner, link.id] });
      }, "보관했습니다.")
    )
      set(null);
  }
  async function upload(file) {
    fail("");
    set(null);
    if (!file) return;
    try {
      if (file.size > 2000000) throw Error("2 MB 이하의 캡처 파일을 사용하세요.");
      const data = JSON.parse(await file.text());
      if (
        data.format !== "dock.capture/1" ||
        new URL(data.url).hostname !== new URL(link.url).hostname ||
        typeof data.image !== "string" ||
        !/^(?:iVBORw0KGgo|\/9j\/)[A-Za-z0-9+/]+={0,2}$/.test(data.image) ||
        typeof data.text !== "string"
      )
        throw Error("같은 사이트에서 만든 독 캡처 파일을 선택하세요.");
      const bytes = Uint8Array.from(atob(data.image), ch => ch.charCodeAt(0));
      const type = bytes[0] === 137 ? "image/png" : "image/jpeg";
      set({ image: data.image, text: data.text, preview: new Blob([bytes], { type }) });
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <Section name={saved ? "보관본 보기 · 화면 갱신" : "페이지 보관 · 화면 미리보기"}>
      {saved && <button onClick={() => h.openPage(link.id)}>저장한 페이지 열기</button>}
      <button onClick={() => store({})}>공개 본문과 이미지 보관</button>
      <small>
        공개 페이지의 본문과 같은 사이트의 이미지 최대 3장을 가져옵니다. 로그인한 페이지는 브라우저 확장에서
        화면을 저장해 가져오세요.
      </small>
      <label>
        확장 프로그램 캡처 파일
        <input type="file" accept=".json" onChange={(e) => upload(e.target.files[0])} />
      </label>
      {error && <p role="alert">{error}</p>}
      {capture && (
        <>
          <ImagePreview className="bridge-shot" file={capture.preview} label="캡처 확인" />
          <small>{capture.text.slice(0, 170)}</small>
          <button onClick={() => store({ image: capture.image, text: capture.text })}>
            화면과 본문을 내 서버에 저장
          </button>
        </>
      )}
    </Section>
  );
}

export function Archives() {
  const h = useCenter(),
    q = usePages(h),
    qc = useQueryClient();
  return (
    <Section name={"페이지 보관함 · " + (q.data?.length || 0)}>
      <label>
        <input
          type="checkbox"
          checked={h.extra.captures !== false}
          onChange={(e) => h.saveExtra({ captures: e.target.checked })}
        />
        링크에 마우스를 올리면 저장한 화면 표시
      </label>
      <small>
        북마크 우클릭 → 서비스 상세 · 태그 → 페이지 보관에서 추가하세요. 연결한 스마트 위젯이 있으면 위젯을
        먼저 표시합니다.
      </small>
      <QueryState query={q} />
      {q.data?.map((r) => (
        <div className="hc-row" key={r.id}>
          <button onClick={() => h.openPage(r.id)}>{r.title}</button>
          <small>{new Date(r.at * 1000).toLocaleDateString(displayLocale())}</small>
          <Remove
            label={r.title}
            confirm
            onClick={() =>
              h.perform(async () => {
                await write("pages/" + r.id, undefined, "DELETE");
                await q.refetch();
                qc.removeQueries({ queryKey: ["dock-page", h.owner, r.id] });
              })
            }
          />
        </div>
      ))}
    </Section>
  );
}
export function Cleanup() {
  const h = useCenter(),
    ops = useOps(),
    [days, change] = useState(90);
  const stats = useQuery({ queryKey: ["observations", h.owner], queryFn: () => api("hub/observations") });
  const seen = new Set();
  const list = h.links
    .filter((l) => !l.managed)
    .map((l) => {
      const why = [];
      const info = analyzeBookmarkUrl(l.url);
      if (!info) why.push("주소 오류");
      else {
        if (seen.has(info.key)) why.push("중복 후보");
        seen.add(info.key);
      }
      if (ops.data?.states[l.id]?.state === "down") why.push("응답 없음");
      const at = stats.data?.visits[l.id];
      if (at && Date.now() / 1000 - at > 86400 * days) why.push(days + "일 이상 미사용");
      if (stats.data && !at) why.push("방문 기록 없음");
      return { l, why };
    })
    .filter((r) => r.why.length);
  return (
    <>
      <div className="hc-row">
        <strong>정리 후보 {list.length}{tr("개")}</strong>
        <label>
          미사용 기준(일)
          <input type="number" min={1} value={days} onChange={(e) => change(Math.max(1, +e.target.value))} />
        </label>
      </div>
      <small>주소와 방문 기록, 등록된 상태 검사 결과로 분류합니다. 삭제 전 후보를 직접 확인하세요.</small>
      {list.map(({ l, why }) => (
        <div className="hc-card" key={l.id}>
          <strong>{l.name}</strong>
          <small>
            {why.join(" · ")} · {l.url}
          </small>
          <div className="hc-row">
            <button
              onClick={() => {
                h.setPanel("");
                h.quickAdd({ kind: "bookmark", item: { ...l, name: l.title } });
              }}
            >
              수정 · 이동
            </button>
            <button
              onClick={() => {
                h.setPanel("");
                h.removeLink({ kind: "bookmark", item: { ...l, name: l.title } });
              }}
            >
              삭제 검토
            </button>
          </div>
        </div>
      ))}
    </>
  );
}

const ref = (r) => r.app + ":" + r.id;
export function Projects() {
  const h = useCenter(),
    projects = h.extra.projects || [],
    go = useGo();
  const [edit, set] = useState(null),
    [filter, search] = useState("");
  const docs = useRecords(filter, "", !!edit);
  const patch = (p) => set((old) => ({ ...old, ...p }));
  const controls = [
    ["links", "북마크", h.links],
    ["services", "서버", h.services],
    [
      "items",
      "앱 기록",
      docs.items
        .filter((r) => r.app !== "archive")
        .map((r) => ({ id: ref(r), name: appName(r.app) + " · " + r.title })),
    ],
  ];
  return (
    <>
      {projects.map((p, i) => (
        <details className="hc-card" key={p.name} open={h.projectEntry===p.name||undefined}>
          <summary>{p.name}</summary>
          <p>{p.description}</p>
          {h.links
            .filter((l) => p.links.includes(l.id))
            .map((l) => (
              <a className="hc-link" key={l.id} target="_blank" rel="noreferrer" href={l.url}>
                {l.title} ↗
              </a>
            ))}
          {h.services
            .filter((v) => p.services.includes(v.id))
            .map((s) => (
              <button key={s.id} onClick={() => h.setPanel("상태", s.id)}>
                {s.name} · {s.error ? "오류" : s.at ? "연결됨" : "미확인"}
              </button>
            ))}
          <Attachments place={"project:"+p.name}/>
          <ProjectItems items={p.items} go={go} />
          <div className="hc-row">
            <button onClick={() => set({ ...p, index: i })}>프로젝트 편집</button>
            <Remove
              label={p.name}
              confirm
              onClick={() => h.saveExtra({ projects: projects.filter((r) => r !== p) })}
            />
          </div>
        </details>
      ))}
      {!edit ? (
        <button
          onClick={() => set({ name: "", description: "", links: [], services: [], items: [], index: -1 })}
        >
          프로젝트 만들기
        </button>
      ) : (
        <>
          <label>
            프로젝트 이름
            <input value={edit.name} maxLength={80} onChange={(e) => patch({ name: e.target.value })} />
          </label>
          <label>
            설명
            <textarea value={edit.description} onChange={(e) => patch({ description: e.target.value })} />
          </label>
          {controls.map(([k, label, items]) => (
            <div key={k}>
              <h3>
                {label} · {edit[k].length}
              </h3>
              {k === "items" && (
                <input
                  placeholder="칸반, 위키, 일정 등 검색"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              )}
              <Multi
                items={items}
                value={edit[k]}
                set={(value) => patch({ [k]: value })}
                limit={k === "services" ? 50 : 64}
              />
            </div>
          ))}
          <div className="hc-row">
            <button onClick={() => set(null)}>{tr("취소")}</button>
            <button
              className="hc-main"
              disabled={
                !edit.name.trim() || projects.some((p, i) => i !== edit.index && p.name === edit.name.trim())
              }
              onClick={async () => {
                const { index, ...p } = edit;
                if (await h.saveExtra({ projects: [...projects.filter((_, i) => i !== index), p] }))
                  set(null);
              }}
            >
              프로젝트 저장
            </button>
          </div>
        </>
      )}
    </>
  );
}
function ProjectItems({ items, go }) {
  const q = useRecords();
  return (
    <>
      {items.map((id) => {
        const row = q.items.find((r) => ref(r) === id);
        const [app, key] = id.split(":");
        return (
          <button key={id} onClick={() => go(row || { app, id: key })}>
            {appName(app)} · {row?.title || "원본 확인"} ↗
          </button>
        );
      })}
    </>
  );
}
export function Graph() {
  const h=useCenter(), go=useGo(), pages=usePages(h)
  const {nodes,index,loading,incomplete}=useKnowledge(h,pages)
  const [filter,find]=useState(""),[limit,more]=useState(12),[selected,select]=useState("")
  const status=loading?<small>{tr("자료를 불러오는 중…")}</small>:incomplete?<small role="alert">일부 자료를 불러오지 못해 연결이 누락될 수 있습니다.</small>:null
  if (!nodes.length) return status||<small>위키나 북마크를 추가하세요.</small>;
  const matches=nodes.filter(n=>n.title?.toLowerCase().includes(filter.toLowerCase()))
  const center = matches.find((r) => r.key === selected) || matches[0]
  const search=<label>{tr("자료 찾기")}<input value={filter} onChange={e=>find(e.target.value)} placeholder="위키, 메모, 보관한 페이지, 회의, 도서"/></label>
  if(!center)return <>{search}<small>일치하는 자료가 없습니다.</small></>
  const adjacent = index.adjacent(center.key)
  const neighbors = Array.from(adjacent.keys(), key=>index.items.get(key))
  function focusNode(key){select(key);find("");more(12)}
  const points = neighbors.slice(0, 12).map((n, i) => ({
    ...n,
    x: 190 + 132 * Math.cos((i * Math.PI * 2) / Math.min(12, neighbors.length)),
    y: 132 + 104 * Math.sin((i * Math.PI * 2) / Math.min(12, neighbors.length)),
  }));
  function open(n) {
    if (n.app === "link") h.inspect(n.id);
    else if (n.app === "note") {
      h.setPanel("");
      h.board.showWidgets(true);
      h.board.setIntent({ action: "open", id: n.id });
    } else go(n);
  }
  return (
    <>
      <small>위키와 빠른 메모, 북마크 메모에 [[제목]], 링크 또는 같은 #태그를 넣어 연결하세요.</small>
      {status}
      {search}
      <Picker
        label="중심 항목"
        items={matches.map((n) => ({ id: n.key, name: nodeName(n) }))}
        value={center.key}
        onChange={key=>{select(key);more(12)}}
      />
      <GraphPaths index={index} center={center} focusNode={focusNode} />
      <details><summary>{tr("직접 연결 추가")}</summary>
        <form className="dk-body" onSubmit={async e=>{
          e.preventDefault();const form=e.currentTarget,v=Object.fromEntries(new FormData(form))
          if(await h.desk.put("edges",newKey(),{left:center.key,...v}))form.reset()
        }}>
         <label>관련 자료<select name="right" required><option value="">{tr("선택")}</option>{nodes.filter(n=>n.key!==center.key&&!adjacent.get(n.key)?.id).map(n=><option key={n.key} value={n.key}>{nodeName(n)}</option>)}</select></label>
         <label>관계 이름<input required name="label" maxLength={80} placeholder="참고 자료"/></label><button>자료 연결</button>
        </form>{h.desk.issue&&<small>{h.desk.issue}</small>}
      </details>
      {points.length ? (
        <svg className="knowledge-map" viewBox="0 0 380 264" aria-label="연결 관계">
          {points.map((p) => (
            <line key={p.key} x1="190" y1="132" x2={p.x} y2={p.y} />
          ))}
          {[...points, { ...center, x: 190, y: 132 }].map((p) => (
            <g key={p.key} role="button" tabIndex={0} aria-label={p.title} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();focusNode(p.key)}}} onClick={() => focusNode(p.key)} transform={"translate(" + p.x + " " + p.y + ")"}>
              <circle r={p.key === center.key ? 9 : 6} />
              <text textAnchor="middle" y={19}>
                {p.title.slice(0, 8)}
              </text>
            </g>
          ))}
        </svg>
      ) : (
        !loading && (
          <div className="hc-card">
            <strong>아직 연결된 항목이 없습니다</strong>
            <small>
              다른 문서나 메모에 <b>[[{center.title}]]</b>을 입력하면 여기에 연결선이 나타납니다.
            </small>
          </div>
        )
      )}
      <button onClick={() => open(center)}>{center.title} 열기 ↗</button>
      {!!neighbors.length && <small>{tr("연결")} {neighbors.length}{tr("개")}</small>}
      {neighbors.slice(0,limit).map(n=>{const edge=adjacent.get(n.key);return <div key={n.key} className="dk-row">
        <button onClick={()=>focusNode(n.key)}>{n.title} · {edge.label}</button>
        {edge.id&&<button onClick={()=>h.desk.put("edges",edge.id,null)}>{tr("연결 해제")}</button>}
      </div>})}
      {limit<neighbors.length&&<button onClick={()=>more(limit+12)}>연결 더 보기</button>}
    </>
  );
}
export function Continue() {
  const h = useCenter(),
    go = useGo();
  const q = useQuery({ queryKey: ["continue", h.owner], queryFn: () => api("hub/continue") });
  return (
    <>
      <QueryState query={q} />
      {q.data?.map((r) => (
        <button key={r.device} onClick={() => go(r)}>
          {appName(r.app)} · {r.title} · {new Date(r.at * 1000).toLocaleString(displayLocale())}
          {r.device === stored("dock:reader") ? " · 이 기기" : ""}
        </button>
      ))}
      {!q.data?.length && <small>로그인한 기기에서 앱을 열면 최근 위치가 표시됩니다.</small>}
    </>
  );
}

function Suggest({ server, tabs, url, apply }) {
  const q = useRemote(server.id, "models");
  const [result, set] = useState(null),
    [pending, wait] = useState(false),
    [error, fail] = useState("");
  const choices = tabs.flatMap((t) =>
    t.categories.map((g) => ({ id: g.id, tab: t.id, name: t.name + " / " + g.name })),
  );
  let host = "";
  try {
    host = new URL(url.includes("://") ? url : "https://" + url).hostname;
  } catch {
    host = "";
  }
  return (
    <>
      <small>도메인과 카테고리 이름만 {server.name}의 첫 모델에 전송합니다.</small>
      <button
        type="button"
        disabled={pending || !host || !q.data?.items.length}
        onClick={async () => {
          wait(true);
          fail("");
          set(null);
          try {
            const data = await remote(server.id, "ask", {
              item: q.data.items[0],
              question:
                '도메인을 분류하고 한국어로 JSON 하나만 반환하세요. {"title":"이름","category":0,"tags":["태그"]} category는 배열의 0부터 시작하는 번호입니다.',
              context: JSON.stringify({ host, categories: choices.map((c) => c.name) }),
            });
            const r = JSON.parse(data.text.match(/\{[\s\S]*\}/)[0]);
            const cat = choices[r.category];
            if (!cat || typeof r.title !== "string" || !r.title.trim()) throw Error();
            set({
              title: r.title.trim().slice(0, 120),
              cat,
              tags: Array.isArray(r.tags)
                ? r.tags
                    .filter((t) => typeof t === "string" && t.trim())
                    .slice(0, 5)
                    .map((t) => t.trim().slice(0, 30))
                : [],
            });
          } catch {
            fail("분류를 읽을 수 없습니다. 모델 설정을 확인하세요.");
          } finally {
            wait(false);
          }
        }}
      >
        {pending ? "분류 중…" : "AI 분류 요청"}
      </button>
      <QueryState query={q} />
      {error && <small>{error}</small>}
      {result && (
        <button type="button" onClick={() => apply(result)}>
          {result.title} · {result.cat.name} · {result.tags.join(", ")} {tr("적용")}
        </button>
      )}
    </>
  );
}
export function Suggestion({ tabs, url, apply }) {
  const h = useCenter();
  if (!h?.services.some((s) => ["ollama", "openwebui","openai","gemini","claude"].includes(s.provider))) return null;
  return (
    <Section name="AI로 제목과 분류 추천">
      <Servers kinds={["ollama", "openwebui","openai","gemini","claude"]}>
        {(s) => <Suggest key={url} server={s} tabs={tabs} url={url} apply={apply} />}
      </Servers>
    </Section>
  );
}

export function Region({id}){
 const h=useCenter(),q=usePage(id),r=q.data?.region
 if(!q.data)return null
 function save(region){h.perform(async()=>{await write("pages/"+id+"/region",region,"PUT");await q.refetch()})}
 return <details className="hz-box"><summary>관심 영역 변경 구독 · {r?(r.numbers?"숫자만":"본문 범위"):"전체"}</summary>
 <small>시작 문구 다음부터 끝 문구 직전까지 비교합니다. 각 문구는 한 번만 나와야 합니다. 비우면 문서 경계까지 포함합니다. 위의 변경 알림을 켜야 검사합니다.</small>
 {q.data.missing&&<small role="alert">최근 본문에서 기준 문구를 찾지 못했습니다.</small>}
 <pre style={{maxHeight:160,overflow:"auto",whiteSpace:"pre-wrap"}}>{q.data.text}</pre>
 <form key={JSON.stringify(r)} onSubmit={e=>{
 e.preventDefault();const data=new FormData(e.currentTarget)
 save({start:data.get("start"),stop:data.get("stop"),numbers:data.has("numbers")})
 }}>
 <label>시작 문구<input name="start" maxLength={200} defaultValue={r?.start}/></label>
 <label>끝 문구<input name="stop" maxLength={200} defaultValue={r?.stop}/></label>
 <label className="hz-line"><input type="checkbox" name="numbers" defaultChecked={!!r?.numbers}/>숫자 변경만 감지</label>
 <button>감시 영역 저장</button>
 {r&&<button type="button" onClick={()=>save({})}>전체로 복원</button>}
 </form>
 </details>
}

