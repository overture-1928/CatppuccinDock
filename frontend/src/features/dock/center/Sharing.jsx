import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import {BoardPicker} from "../../workspace/teams/Bulletin"
import {Sources,blankChoice,travel,Info,hasChoice} from "../../widgets/templates/Collection"
import {PublicBoard,Wall} from "../../operations/release/Publish"
import {QR} from "../tools/Life"
import { useRef, useState } from "react";
import { useCenter, write } from "./useHub";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { Multi } from "../appearance/Customize";
import { PinnedWidget } from "../layout/HomeLayout";
import { Boundary } from "../../widgets/Dashboard";
import { timeLabel } from "../../workspace/knowledge/Library";

export function Publish() {
  const h = useCenter(),
    [wall,setWall]=useState(false),
    [links, select] = useState([]),
    [widgets, choose] = useState([]),
    [url, set] = useState(""),
    ref = useRef(null);
  const list = h.raw.tabs.flatMap((t) => t.categories.flatMap((g) => g.links.filter((l) => !l.managed)));
  const selected = list.filter((l) => links.includes(l.id)).map(({ name, url }) => ({ name, url }));
  return (
    <details>
      <summary>{tr("읽기 전용 대시보드 공유")}</summary>
      <small>
        선택한 개인 링크와 아래 보이는 위젯 내용의 복사본을 만듭니다. 주소를 아는 사람은 누구나 볼 수
        있습니다. 새 주소를 만들면 이전 공유는 해제됩니다.
      </small>
      <label><input type="checkbox" checked={wall} onChange={e=>{setWall(e.target.checked);select([])}}/>벽걸이 방문자 화면 · 선택한 카드만 표시</label>
      {wall?<small>공유 주소에서 방문자 전용 기기로 설정하면 로그아웃한 뒤 카드만 자동 순환합니다. 이 주소는 기존의 읽기 전용 공유를 교체합니다.</small>:<><h3>개인 북마크</h3>
      <Multi items={list} value={links} set={select} limit={50} /></>}
      <h3>{tr("위젯")}</h3>
      <Multi items={h.widgets} value={widgets} set={choose} limit={24} />
      <h3>공유 내용 확인</h3>
      {selected.map((l) => (
        <small key={l.name + l.url}>
          {l.name} · {l.url}
        </small>
      ))}
      <div ref={ref}>
        {h.widgets
          .filter((w) => widgets.includes(w.id))
          .map((item) => (
            <div className="service-view" key={item.id}>
              <strong>{item.name}</strong>
              <div>
                <Boundary>
                  <PinnedWidget
                    entry={{ item, spec: h.board.catalog.data[item.widget_type], name: item.name }}
                    zone={h.page.clock.timezone}
                    owner={h.owner}
                    full
                    open={null}
                    editing
                    setOpen={() => {}}
                  />
                </Boundary>
              </div>
            </div>
          ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget.elements;
          const cards = Array.from(ref.current.children).map((el) => ({
            name: el.firstChild.innerText,
            text: el.lastChild.innerText.trim().slice(0, 2500),
          }));
          h.perform(async () => {
            if (cards.some((c) => !c.text)) throw Error("위젯 내용이 표시된 후 다시 시도하세요.");
            const result = await write("shares", {
              title: f.title.value,
              days: +f.days.value,
              links: selected,
              widgets: cards,wall,
            });
            set(appUrl() + "#share=" + result.token);
          }, "공유 주소를 만들었습니다.");
        }}
      >
        <div className="hc-pair">
          <label>
            공유 제목
            <input name="title" defaultValue="공유 대시보드" required maxLength={80} />
          </label>
          <label>
            공유 기간(일)
            <input type="number" min={1} max={30} defaultValue={1} required name="days" />
          </label>
        </div>
        <div className="hc-row">
          <button disabled={!selected.length && !widgets.length} className="hc-main">
            공유 주소 만들기
          </button>
          <button
            type="button"
            onClick={() =>
              h.perform(async () => {
                await write("shares", undefined, "DELETE");
                set("");
              }, "공유를 해제했습니다.")
            }
          >
            {tr("공유 해제")}
          </button>
        </div>
      </form>
      {url && (
        <label>
          공유 주소
          <input readOnly value={url} onFocus={(e) => e.target.select()} />
          <button onClick={() => navigator.clipboard.writeText(url)}>주소 복사</button><QR url={url}/>
        </label>
      )}
    </details>
  );
}

export function LocalCopy() {
  const h = useCenter();
  const [board,pickBoard]=useState("")
  const [choice,change]=useState(h.local.value.take||blankChoice),[info,show]=useState(null)
  const [partial,limit]=useState(false),[selected,choose]=useState([]),[withCalendar,include]=useState(false)
  const links=h.links.filter(l=>!l.managed),notes=h.widgets.filter(w=>w.widget_type==="personal.note")
  const path = "dock:vault:" + new URL(appUrl()).pathname;
  const [saved, set] = useState(() => !!localStorage.getItem(path));
  return (
    <details>
      <summary>{tr("오프라인 북마크와 메모")}</summary>
      <small>
        이 기기에 개인 북마크와 빠른 메모를 암호화해 보관합니다. 한 주소에 한 계정만 저장합니다. 기존 사본을
        바꾸기 전에 미전송 메모와 일정을 동기화하세요. 코드 서버 프록시에서는 연결을 끊기 전에 오프라인 창을 열어
        두세요.
      </small>
      <label><input type="checkbox" checked={partial} onChange={e=>limit(e.target.checked)}/>북마크와 메모 직접 선택</label>
      {partial&&<Multi items={[...links,...notes]} value={selected} set={choose} limit={500}/>}
      <label><input type="checkbox" checked={withCalendar} onChange={e=>include(e.target.checked)}/>캘린더 일정도 암호화해 보관</label>
      <BoardPicker value={board} set={pickBoard}/>
      <details className="hz-box"><summary>프로젝트와 앱 읽기 사본</summary>
      <small>첨부 파일은 제외합니다. 사본을 연 뒤 용량과 갱신 시각을 보거나 항목별로 삭제할 수 있습니다.</small>
      <Sources value={choice} set={v=>{change(v);show(null)}}/>
      <button disabled={h.busy||!hasChoice(choice)} onClick={()=>h.perform(async()=>show(await write("collection/inspect",choice)),"")}>선택 용량 확인</button>
      {info&&<Info data={info}/>}
      </details>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = e.currentTarget;
          if (saved && !await askUser("기존 오프라인 사본과 미전송 편집을 교체할까요?")) return;
          h.perform(async () => {
            const pass=f.elements.pass.value
            const bulletin=board?{...await api("hub/bulletin/"+board),room:board}:null
            const copies=await travel(choice)
            const data = await api("dashboard/layout");
            const calendar=withCalendar?(await api("workspace/calendar")).records.map(v=>({entry:v,original:{...v}})):null
            const notes = data.widgets
              .filter((w) => w.widget_type === "personal.note"&&(!partial||selected.includes(w.id)))
              .map((w) => ({ id: w.id, title: w.title, text: w.config.text, original: w.config.text }));
            const links = h.raw.tabs.flatMap((t) =>
              t.categories.flatMap((g) =>
                g.links
                  .filter((l) => !l.managed&&(!partial||selected.includes(l.id)))
                  .map((l) => ({ name: l.name, url: l.url, group: t.name + " / " + g.name })),
              ),
            );
            const enc = new TextEncoder(),
              salt = crypto.getRandomValues(new Uint8Array(16)),
              iv = crypto.getRandomValues(new Uint8Array(12));
            const key = await crypto.subtle.importKey(
              "raw",
              enc.encode(pass),
              "PBKDF2",
              false,
              ["deriveKey"],
            );
            const aes = await crypto.subtle.deriveKey(
              { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
              key,
              { name: "AES-GCM", length: 256 },
              false,
              ["encrypt"],
            );
            const buffer = await crypto.subtle.encrypt(
              { name: "AES-GCM", iv },
              aes,
              enc.encode(JSON.stringify({ owner: h.owner, links, notes,calendar,copies,bulletin,selected:partial?selected:null })),
            );
            let binary = "";
            for (const n of new Uint8Array(buffer)) binary += String.fromCharCode(n);
            try {localStorage.setItem(path, JSON.stringify({ salt: [...salt], iv: [...iv], data: btoa(binary) }))} catch {throw Error("기기의 저장 공간이 부족합니다. 선택한 자료 수를 줄여 주세요.")}
            f.reset();
            set(true);
          }, "오프라인 사본을 저장했습니다.");
        }}
      >
        <label>
          사본 비밀번호 · 12자 이상
          <input type="password" name="pass" autoComplete="new-password" required minLength={12} />
        </label>
        <button>암호화 사본 저장</button>
      </form>
      {saved && (
        <div className="hc-row">
          <a className="hc-link" href={appUrl("offline.html")} target="_blank" rel="noopener noreferrer">
            오프라인 창 열기 ↗
          </a>
          <button
            onClick={async () => {
              if (await askUser("브라우저의 사본을 지울까요?")) {
                localStorage.removeItem(path);
                set(false);
              }
            }}
          >
            이 기기에서 삭제
          </button>
        </div>
      )}
    </details>
  );
}

export function Shared({ data }) {
 if(data.live)return <PublicBoard data={data}/>
 if(data.wall)return <Wall data={data}/>
 return <Snapshot data={data}/>
}
function Snapshot({data}){
  const [focus,zoom]=useState(0)
  const [guest,toggle]=useState(false)
  return (
    <main className="shared-page">
      <small>CatppuccinDock · 읽기 전용 · {timeLabel(data.at)}</small>
      <h1>{data.title}</h1>
      <button className="secondary-button" onClick={()=>toggle(!guest)}>{guest?"전체 보기":"게스트 모드"}</button>
      {guest&&data.widgets.length>0&&<button className="secondary-button" onClick={()=>zoom((focus+1)%data.widgets.length)}>다음 카드</button>}
      <section>
        {data.links.map((l, i) => (
          <a key={i} href={l.url} target="_blank" rel="noopener noreferrer">
            {l.name} ↗
          </a>
        ))}
      </section>
      <div>
        {data.widgets.map((w, i) => (
          <article key={i} hidden={guest&&i!==Math.max(0,focus)} style={guest?{gridColumn:"1/-1",fontSize:"1.4em"}:undefined}>
            <strong>{w.name}</strong>
            <p>{w.text}</p>
          </article>
        ))}
      </div>
    </main>
  );
}
