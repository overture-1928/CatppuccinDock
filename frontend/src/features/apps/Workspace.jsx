import {ask as askUser} from "../../shared/core/confirm";
import {tr} from "../../shared/lib/locale.js";
import { useCompanion } from "../dock/companion/context";
import { useLayoutEffect, useState, useEffect, useRef, lazy, Suspense } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Undo2, Download, Upload, CloudCheck, HardDrive, X, CloudOff, LoaderCircle, RefreshCw } from "lucide-react";
import { api } from "../../shared/lib/api.js";
import { downloadText } from "../bookmarks/collections.js";
import { dayAt } from "../../shared/lib/planner.js";
import { useReadingPosition } from "../dock/center/Bridge";
import { useCenter } from "../dock/center/useHub"
import { Sparkles,History } from "lucide-react"
import {GitPullRequest} from "lucide-react"
function AppActions({app}){const h=useCenter(),c=useCompanion();if(!h?.ready)return null;return <>{c.show&&<button title="빠른 작업" aria-label={app.name+" 빠른 작업"} onClick={()=>c.show({tab:"빠른 작업",name:app.name,id:app.id})}>⋯</button>}{app.group===4&&<button title={tr("코드 리뷰 대기열")} aria-label={tr("코드 리뷰 대기열")} onClick={()=>{h.forge.setJump({panel:"자료",section:"코드 리뷰 대기열"});h.setPanel("자료")}}><GitPullRequest/></button>}<button title={tr("AI 비서")} aria-label="앱 AI 비서" onClick={()=>h.askAI({app:app.id,question:app.name+"에서 할 일을 정리해 줘",scopes:app.local?[]:["apps"]})}><Sparkles/></button>{!app.local&&<button title="버전 기록" aria-label="앱 버전 기록" onClick={()=>{h.viewVersion("app/"+app.id);h.setPanel("배치")}}><History/></button>}</>}
import { Context, Form, uid } from "./kit";
import { appFile, MAX_FILE_BYTES, readImport } from "./records/importRecords";
import { ImportReview } from "./records/ImportReview";
import { captureDraft, restoreDraft } from "./records/draftStore";
import { useDrafts } from "./records/drafts";
import { DraftRecovery } from "./records/DraftRecovery";
import "../../shared/styles/management.css";
import "./workspace.css";
import "./mini.css";

import { MusicSlot } from "../music/PlayerHost";
const MiniApps = lazy(() => import("./MiniApps"));
const pages = [
  () => import("./Plans"),
  () => import("./Study"),
  () => import("./Life"),
  () => import("./Management"),
  () => import("./Lab"),
  () => import("./Studio"),
].map((load) => lazy(load));
function exportFile(app, records) {
  downloadText(
    appFile(app.id, records),
    "application/json",
    "dock-" + app.id + ".json",
  );
}
export default function Workspace(props) {
  if (props.app.id === "music") {
    return <MusicSlot compact={!!props.compact} suspended={!!props.suspended}
      fitVideo={props.fitVideo} expand={props.expand} />;
  }
  return (
    <div
      className="ws"
      data-compact={!!props.compact}
      style={{ "--tint": props.app.color }}
      data-tool={props.app.id}
    >
      <Suspense fallback={<p>{tr("불러오는 중…")}</p>}>
        <Content key={JSON.stringify([props.owner, props.app.id])} {...props} />
      </Suspense>
    </div>
  );
}

function Content({ app, owner, portal, monitoring, schedule, embedded = false, compact = false, expand, dateOverride }) {
  const {resume}=useCompanion();
  const anchor=useRef(null);
  const memory=!compact&&resume?resume:null;
  const stateKey=owner+":"+app.id;
  const [last]=useState(()=>memory?.get(stateKey)||{});
  useLayoutEffect(()=>{
    if(memory)memory.set(stateKey,last);
  },[memory,stateKey,last]);
  const key = ["workspace", owner, app.id];
  const path = "workspace/" + app.id;
  const client = useQueryClient();
  const data = useQuery({
    queryKey: key,
    enabled: !app.local,
    staleTime: app.id === "calendar" ? 5000 : 0,
    queryFn: ({ signal }) => api(path, { signal }),
  });
  useLayoutEffect(()=>{
    if(!memory||!anchor.current)return;
    const root=anchor.current.closest(".startpage-main");
    if(!root)return;
    const read=e=>{
      if(e.target===root)last.top=root.scrollTop;
      else if(e.target instanceof HTMLElement&&anchor.current?.contains(e.target)){
        const id=e.target.classList[0];
        if(id){last.scroll??={};last.scroll[id]=[e.target.scrollTop,e.target.scrollLeft]}
      }
    };
    const frame=requestAnimationFrame(()=>{
      root.scrollTop=last.top||0;
      for(const el of anchor.current?.querySelectorAll("[class]")||[]){
        const pos=last.scroll?.[el.classList[0]];
        if(Array.isArray(pos)){el.scrollTop=pos[0];el.scrollLeft=pos[1]}
      }
      root.addEventListener("scroll",read,{passive:true,capture:true});
    });
    return ()=>{cancelAnimationFrame(frame);root.removeEventListener("scroll",read,true);memory.save();};
  },[last,memory,data.isPending]);
  const [busy, wait] = useState(false);
  const [form, displayForm] = useState(null);
  const editors = useRef(new Map());
  const drafts = useDrafts();
  function finishForm(snapshot, pin = false) {
    const next = snapshot && captureDraft(app.id, form, snapshot);
    try {
      drafts.update(form, pin ? { ...next, pinned: true } : next);
      if (pin) notify("이 탭에 보관했습니다. 새로고침해도 남고 로그아웃하면 지워집니다.");
      displayForm(null);
    } catch (error) {
      if (pin) return notify(error.message, true);
      if (next?.pinned) {
        // Escape and backdrop dismissals must also work when storage is full.
        try { drafts.update(form, { ...next, pinned: false }); }
        catch (failure) { notify(failure.message, true); displayForm(null); return; }
        notify("탭에 보관하지 못했습니다. 새로고침하기 전에 초안을 저장하세요.", true);
      } else notify(error.message, true);
      displayForm(null);
    }
  }
  function resumeDraft(item) {
    const restored = restoreDraft(item, editors.current.get(item.label), data.data);
    if (!restored) {
      notify("지금은 이 편집창을 열 수 없어요. 진행 중인 측정이나 앱 변경 사항을 확인하세요.", true);
      return false;
    }
    set(null);
    displayForm(restored);
    return true;
  }
  const lock = useRef(false);
  const [message, set] = useState(null);
  const [undo, setUndo] = useState(null);
  const failed = message?.failure;
  const notice=useRef(null);
  useLayoutEffect(()=>{
    if(compact && message?.bad)notice.current?.scrollIntoView({block:"nearest"});
  },[compact,message]);
  const file = useRef(null);
  const [incoming, preview] = useState(null);
  const reading=useReadingPosition(app.id,data.data?.records||[],compact||app.local);
  const zone = String(portal.clock.timezone || "Asia/Seoul");
  const [today, day] = useState(() => dayAt(new Date(), zone));
  useEffect(() => {
    const timer = setInterval(() => day(dayAt(new Date(), zone)), 30000);
    return () => clearInterval(timer);
  }, [zone]);
  function notify(text, bad = false) {
    set(text ? {text,bad} : null);
  }
  useEffect(() => {
    if (!message || message.bad) return;
    const t = setTimeout(() => set(null), 3200);
    return () => clearTimeout(t);
  }, [message]);
  if (!app.local && data.isPending) return (
    <div className="ws-load" role="status"><LoaderCircle size={20} />{tr("기록을 불러오는 중…")}</div>
  );
  if (data.isError && !data.data) return (
    <div className="ws-load" role="alert">
      <CloudOff size={24}/>
      <strong>{tr("기록을 불러오지 못했습니다.")}</strong>
      <span>{data.error.message}</span>
      <button disabled={data.isFetching} onClick={() => data.refetch()}><RefreshCw />{tr("다시 시도")}</button>
    </div>
  );
  async function refreshRecords() {
    const result = await data.refetch();
    // Don't erase a more recent action or its error while the read is pending.
    set(current => current!==message ? current : result.isError ?
      { ...message, text: result.error.message, failure: {...failed, retry:false} } :
      { ...message, text: tr("최신 기록을 불러왔습니다. 저장하지 못한 내용은 파일로 받을 수 있습니다."), failure:{...failed, refreshed:true, retry:false} });
  }
  const rows = data.data?.records || [];
  async function save(records, revert = false, source = data.data, review) {
    if (lock.current) return false;
    lock.current = true;
    wait(true);
    set(null);
    try {
      const next = await api(path, {
        method: "PUT",
        body: JSON.stringify({ records, revision: source.revision }),
      });
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, next);
      client.invalidateQueries({ queryKey: ["reading", owner, "personal", "apps"] });
      client.invalidateQueries({ queryKey: ["inbox", owner] });
      setUndo(revert ? null : { records: source.records, revision: next.revision });
      notify(revert ? "이전 상태로 복원했습니다." : "저장했습니다.");
      return true;
    } catch (e) {
      if (review && e.status === 409) {
        try {
          await client.cancelQueries({ queryKey: key });
          const latest = await api(path);
          client.setQueryData(key, latest);
          review(latest);
          return false;
        } catch (error) {
          notify("최신 내용을 가져오지 못했습니다. 입력을 유지한 채 저장을 다시 시도하세요. " + error.message, true);
          return false;
        }
      }
      // A retry must use exactly the payload and revision of the failed write.
      // An open editor keeps its own draft and conflict resolution flow.
      const retry = !review && !form && !incoming && (!e.status || e.status >= 500 || e.status === 408);
      set({text:e.message, bad:true, failure:{records, revert, source, retry}});
      return false;
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  function put(row, source = data.data, review) {
    const existing = source.records;
    const records = existing.some(r => r.id === row.id)
      ? existing.map(r => r.id === row.id ? row : r)
      : [row, ...existing];
    return save(records, false, source, review);
  }
  function patch(row, change) {
    return put({ ...row, ...change });
  }
  async function remove(row) {
    const recurring = app.id === "calendar" && row.repeat !== "한 번";
    if (await askUser("‘" + row.title + (recurring ? "’ 반복 일정 전체를 삭제할까요?" : "’ 항목을 삭제할까요?")))
      return save(rows.filter((r) => r.id !== row.id));
  }
  async function upload(e) {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      if (f.size > MAX_FILE_BYTES) throw Error("4 MiB 이하의 앱 JSON 파일을 선택하세요.");
      const records = readImport(await f.text(), app.id);
      set(null);
      preview({ records, name: f.name, revision: data.data.revision });
    } catch (error) {
      notify(error.message || "파일을 읽지 못했습니다.", true);
    }
  }
  const links = portal.tabs.flatMap((t) => t.categories.flatMap((g) => g.links));
  const Page = pages[app.group];
  return (
    <Context.Provider
      value={{
        reading, last, dateOverride, editors,
        reload: data.refetch,
        openForm: (editor) => {
          set(null);
          displayForm({ ...editor, source: data.data, editorId: uid() });
        },
        app,
        owner,
        rows,
        busy,
        put,
        save,
        remove,
        patch,
        notify,
        message,
        links,
        today:dateOverride||today,
        actualDay:today,
        zone,
        monitoring,
        schedule,
        embedded,
        compact,
        expand,
      }}
    >
      {!app.local && data.isRefetchError && (
        <div className="ws-stale" role="status">
          <CloudOff size={17}/>
          <span>
            <strong>{tr("최신 기록을 확인하지 못했습니다.")}</strong>
            <small>{tr("마지막으로 불러온 기록을 표시합니다.")}</small>
          </span>
          <button type="button" disabled={busy || data.isFetching} onClick={()=>data.refetch()}>
            <RefreshCw/>{tr(data.isFetching?"불러오는 중…":"다시 시도")}
          </button>
        </div>
      )}
      {!compact && (
        <div className="ws-meta" data-persistent={app.local || busy || !!undo}>
          <AppActions app={app}/>{app.local ? (
            <small className="ws-local-note">
              <HardDrive /><span>{tr("이 기기에서 처리")}<span>{tr("화면을 떠나면 초기화")}</span></span>
            </small>
          ) : (
            <>
              <small>
                {data.isRefetchError ? <CloudOff/> : <CloudCheck/>}
                {busy ? "저장 중…" : rows.length + (data.isRefetchError ? "개" : "개 · 계정에 저장")}
              </small>
              {undo && undo.revision === data.data.revision && (
                <button
                  disabled={busy}
                  title={tr("실행 취소")}
                  aria-label={tr("실행 취소")}
                  onClick={() => save(undo.records, true)}
                >
                  <Undo2 />
                </button>
              )}
              <button
                className="ws-file"
                aria-label="데이터 내보내기"
                title="이 앱의 JSON 저장 (암호화 안 됨)"
                onClick={() => exportFile(app, rows)}
              >
                <Download />
              </button>
              <button
                className="ws-file"
                disabled={busy}
                aria-label="데이터 가져오기"
                title="이 앱의 JSON 복원"
                onClick={() => file.current.click()}
              >
                <Upload />
              </button>
              <input hidden type="file" ref={file} accept=".json" onChange={upload} />
            </>
          )}
        </div>
      )}
      {message && (!compact || message.bad) && !form && !incoming && (
        <div ref={notice} className="ws-notice" data-failed={!!failed} role={message.bad ? "alert" : "status"}>
          <span>{message.text}</span>
          {failed && (
            <div className="ws-actions">
              {failed.retry && failed.source.revision===data.data?.revision &&
                <button className="primary" disabled={busy || data.isFetching}
                  onClick={()=>save(failed.records,failed.revert,failed.source)}>
                  <RefreshCw />{tr("저장 재시도")}
                </button>}
              {!failed.refreshed && <button disabled={busy || data.isFetching} onClick={refreshRecords}>
                {tr(data.isFetching ? "불러오는 중…" : "최신 기록 불러오기")}
              </button>}
              <button onClick={() => exportFile(app, failed.records)} title={tr("암호화되지 않은 JSON 파일")}>
                <Download />{tr("입력 파일 저장")}
              </button>
            </div>
          )}
          <button aria-label={tr("알림 닫기")} onClick={() => set(null)}>
            <X />
          </button>
        </div>
      )}
      {!compact && reading.row && !["wiki","feeds","calendar"].includes(app.id) && <details className="reading-pin" open>
        <summary>{reading.row.title||app.name} · 선택한 기록</summary>
        <div className="bridge-copy">{Object.entries(reading.row).filter(([k,v])=>!["id","title"].includes(k)&&typeof v==="string"&&v).map(([,v])=>v).join("\n")}</div>
        <button onClick={()=>reading.selectRecord("")}>{tr("선택 해제")}</button>
      </details>}
      {incoming && <ImportReview key={data.data.revision} file={incoming} source={data.data}
        busy={busy} app={app} save={save} error={message?.bad && message.text} close={()=>preview(null)}/>}
      {!compact && !app.local && <DraftRecovery app={app.id} busy={busy} resume={resumeDraft} notify={notify} />}
      {form && <Form {...form} close={finishForm} />}
      <fieldset ref={anchor} className="ws-main" aria-busy={data.isFetching} disabled={busy}>
        {dateOverride&&<small className="cx-date">{dateOverride} · 캘린더 연결</small>}
        {compact && !["images", "logs", "data", "diff"].includes(app.id) ? (
          <MiniApps />
        ) : (
          <Page id={app.id} />
        )}
      </fieldset>
      {compact && !message?.bad && undo && undo.revision === data.data?.revision && (
        <button
          className="mini-undo"
          disabled={busy}
          title={tr("실행 취소")}
          aria-label={tr("실행 취소")}
          onClick={() => save(undo.records, true)}
        >
          <Undo2 size={13} />{tr("실행 취소")}
        </button>
      )}
    </Context.Provider>
  );
}
