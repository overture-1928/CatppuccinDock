import {ask as askUser} from "../../../shared/core/confirm";
import Summary from "../builder/Summary";
import { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "../../../shared/core/forms";
import { api } from "../../../shared/lib/api";
import { useCenter } from "../../dock/center/useHub";
import { track } from "../builder/Tasks";
import { remote, blob } from "../../dock/center/Bridge";
import { extraFields } from "../../../modules/sources/list";
import { links, groups, widgets } from "./logic";
import { operate, readTarget, waitReady } from "./runtime";
import "./style.css";

export function useSample(h, s, reviews = false) {
  return useQuery({
    queryKey: ["dock-sample", h.owner, s?.id, reviews],
    queryFn: () =>
      reviews
        ? remote(s.id, "explore", { item: "reviews" })
        : api("integrations/" + s.provider + "/" + encodeURIComponent(s.id) + "/refresh", { method: "POST" }),
    enabled: !!s && !!extraFields[s.provider] && !h.local.paused && !h.forge.masked,
    refetchInterval: 60000,
    staleTime: 30000,
    retry: false,
  });
}
export function Badge({ id }) {
  const h = useCenter(),
    b = h.linkup?.data?.bindings.find((b) => b.link === id);
  if (!b?.metric || !b.field || h.forge.masked) return null;
  return <LiveBadge h={h} binding={b} />;
}
function LiveBadge({ h, binding: b }) {
  const s = h.services.find((s) => s.id === b.metric),
    reviews = s?.provider === "github" && b.field === "reviews",
    q = useSample(h, s, reviews),
    v = (!reviews ? s?.metrics?.[b.field] : null) ?? q.data?.metrics?.[b.field];
  return s ? (
    <b className="lk-badge" title={s.name + " · " + b.field}>
      {typeof v === "number"
        ? v.toLocaleString(undefined, { maximumFractionDigits: 1 }) + b.unit
        : q.isError
          ? "!"
          : "—"}
    </b>
  ) : null;
}

function subject(el) {
  const a = el.closest?.("a[data-usage]"),
    cat = el.closest?.(".startpage-category[data-sort-id]"),
    w = el.closest?.('[data-tile^="widget-"],.dashboard-widget[id^="widget-"]');
  if (a) return { kind: "북마크", id: a.dataset.usage, url: a.href };
  if (cat) return { kind: "카테고리", id: cat.dataset.sortId };
  if (w) return { kind: "위젯", id: (w.dataset.tile || w.id).slice(7) };
}
function stop(e) {
  e.preventDefault();
  e.stopImmediatePropagation();
}
export function LinkLayer() {
  const h = useCenter(),
    [request, show] = useState(null),
    data = h.linkup.data,
    enabled = !!data && !h.editing && !h.forge.masked && !h.panel;
  useEffect(() => {
    if (!enabled || (!data.bindings.length && !data.menus.length && !data.profiles.length)) return;
    let timer,
      x,
      y,
      suppress = 0;
    const profile = (t) => t?.kind === "북마크" && data.profiles.find((v) => v.link === t.id);
    const binding = (t) => {
      if (t?.kind !== "북마크") return;
      const p = profile(t);
      return (
        data.bindings.find((b) => b.link === t.id) ||
        (p && { name: p.name, metric: p.primary || p.servers[0] })
      );
    };
    function menu(e) {
      const t = subject(e.target);
      if (!t || e.shiftKey) return;
      const menu = data.menus.find((v) => v.target === t.id && v.kind === t.kind);
      if (menu || profile(t) || (binding(t) && e.pointerType === "touch")) {
        stop(e);
        show({ ...t, menu, b: binding(t) });
      }
    }
    function cancel() {
      clearTimeout(timer);
    }
    function start(e) {
      cancel();
      const t = subject(e.target),
        b = binding(t);
      if (!b || e.button !== 0 || !e.isPrimary || document.querySelector("dialog[open]")) return;
      x = e.clientX;
      y = e.clientY;
      timer = setTimeout(() => {
        suppress = Date.now() + 650;
        show({ ...t, b });
      }, 550);
    }
    function click(e) {
      const t = subject(e.target),
        b = binding(t);
      if (!b || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.defaultPrevented)
        return;
      if (suppress > Date.now()) {
        stop(e);
        return;
      }
      if (!b.auto) return;
      stop(e);
      show({ ...t, b, launch: true });
    }
    function drop(e) {
      const t = subject(e.target),
        b = binding(t);
      if (!b?.drop || !e.dataTransfer.types.includes("Files")) return;
      stop(e);
      e.dataTransfer.dropEffect = "copy";
      if (e.type === "drop")
        show({ ...t, b, file: e.dataTransfer.files[0], many: e.dataTransfer.files.length !== 1 });
    }
    const list = {
      pointerdown: start,
      pointerup: cancel,
      pointercancel: cancel,
      dragstart: cancel,
      pointermove: (e) => {
        if (Math.hypot(e.clientX - x, e.clientY - y) > 8) cancel();
      },
      contextmenu: menu,
      click,
      dragover: drop,
      drop,
    };
    for (const [k, v] of Object.entries(list)) document.addEventListener(k, v, true);
    return () => {
      cancel();
      for (const [k, v] of Object.entries(list)) document.removeEventListener(k, v, true);
    };
  }, [enabled, data]);
  return enabled && request ? <Panel h={h} req={request} close={() => show(null)} /> : null;
}
function Panel({ h, req, close }) {
  const ref = useRef(),
    cache = useQueryClient(),
    [msg, say] = useState(""),
    [busy, lock] = useState(false),
    [log, display] = useState(""),
    [info, set] = useState(null),
    [commands, menu] = useState(req.menu?.actions),
    [done, finish] = useState(false);
  const { kind, id, b, url, file } = req,
    source = h.services.find((s) => s.id === (file ? b?.drop : b?.server)),
    entity =
      kind === "북마크"
        ? links(h).find((r) => r.id === id)
        : kind === "카테고리"
          ? groups(h).find((g) => g.id === id)
          : widgets(h).find((w) => w.id === id),
    name = entity?.name || entity?.title || entity?.widget_type || req.menu?.name || b?.name,
    aborted = useRef();
  async function run(fn) {
    lock(true);
    say("조회 중…");
    try {
      const note = await fn();
      say(note || "");
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  async function load(action) {
    if (!source || !b?.target) throw Error("실행 서버와 제어 대상을 설정하세요.");
    const t = await readTarget(source, b.target);
    aborted.current.signal.throwIfAborted();
    set(t);
    if (action === "logs") {
      display((await remote(source.id, "logs", t.params)).content);
      return;
    }
    if (!action) return;
    if (
      action !== "launch" &&
      !await askUser(
        t.row.name + " · " + { restart: "재시작", stop: "종료", start: "시작" }[action] + "할까요?",
      )
    )
      return "취소했습니다.";
    if (action !== "launch" || t.row.state !== "running") {
      say("실행 요청 중…");
      await operate(source, t, action === "launch" ? "start" : action);
    }
    if (
      action === "launch" &&
      t.row.state === "running" &&
      !h.monitors.some((m) => m.links.includes(id)) &&
      !/unhealthy|health: starting/i.test(t.row.status || "")
    ) {
      location.assign(url);
      return;
    }
    say("상태 확인 중 · 닫으면 대기를 중지합니다.");
    const monitor = h.monitors.some((m) => m.links.includes(id)) ? id : "";
    await waitReady(source, t.row.id, action === "stop", aborted.current.signal, monitor);
    if (action === "launch") location.assign(url);
    else set(await readTarget(source, t.row.id));
    return "완료했습니다.";
  }
  useEffect(() => {
    const c = new AbortController();
    aborted.current = c;
    ref.current.showModal();
    const timer = setTimeout(() => {
      if (!commands && !file && source && b.target) run(() => load(req.launch ? "launch" : null));
    }, 0);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, []);
  function jump(panel, section) {
    close();
    h.forge.setJump({ panel, section, link: id });
    h.setPanel(panel);
  }
  async function command(k) {
    if (k === "미니 제어판") {
      menu(null);
      if (source && b.target) await load();
      return;
    }
    if (k === "열기") {
      window.open(url, "_blank", "noopener,noreferrer");
      close();
      return;
    }
    if (k.includes("복사")) {
      await navigator.clipboard.writeText(
        k === "이름 복사" ? name : k === "주소 복사" ? url : entity.links.map((l) => l.url).join("\n"),
      );
      return "복사했습니다.";
    }
    if (k === "서비스 경로") return jump("운영", "서비스 경로 지도");
    if (k === "검색") {
      close();
      h.openSearch({ query: name });
      return;
    }
    if (k === "위젯 탭") {
      close();
      h.switchSurface("widgets");
      return;
    }
    if (k === "새로고침") {
      await cache.invalidateQueries({ queryKey: ["reading", h.owner] });
      return "새로고침했습니다.";
    }
    if (k === "상태 확인") {
      close();
      h.setPanel("상태", entity.integration_id || b?.metric);
      return;
    }
  }
  async function upload() {
    const auth = await remote(source.id, "explore", { question: "capabilities" });
    if (!auth.controls || auth.provider !== source.provider || auth.name !== source.name)
      throw Error("관리자 제어 허용과 연결 이름을 확인하세요.");
    const controller = new AbortController();
    const finishTrack = track(
      file.name + " · " + (source.provider === "stirlingpdf" ? "변환" : "전송"),
      controller,
    );
    try {
      const payload = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result.split(",")[1]);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const data = {
        payload,
        item: file.name,
        confirm: source.name,
        revision: auth.revision,
        bucket: source.provider === "minio" ? b.bucket : "",
      };
      controller.signal.throwIfAborted();
      if (source.provider === "stirlingpdf") {
        const out = await blob(source.id, "dropfile", data, controller.signal),
          a = document.createElement("a");
        a.href = URL.createObjectURL(out);
        a.download = file.name + ".png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      } else
        await api("hub/remote/" + encodeURIComponent(source.id), {
          method: "POST",
          signal: controller.signal,
          body: JSON.stringify({ action: source.provider === "immich" ? "dropfile" : "upload", ...data }),
        });
    } finally {
      finishTrack();
    }
    finish(true);
    return "전송했습니다.";
  }
  return (
    <Dialog ref={ref} blocked={false} onClose={close} className="editor-dialog lk-panel">
      <header className="card-heading">
        <div>
          <small>
            {kind} · {source?.name || "빠른 작업"}
          </small>
          <h3>{name}</h3>
        </div>
        <button onClick={close} aria-label="닫기">
          ×
        </button>
      </header>
      {kind === "북마크" && <Summary h={h} id={id} close={close} />}
      {commands ? (
        <div className="lk-commands">
          {commands.map((k) => (
            <button disabled={busy} key={k} onClick={() => run(() => command(k))}>
              {k}
            </button>
          ))}
        </div>
      ) : file ? (
        <>
          <p>
            {file.name} · {Math.ceil(file.size / 1024)} KiB
          </p>
          <p>
            {req.many || file.size > 1048576
              ? "1 MiB 이하 파일 하나를 선택하세요."
              : source?.provider === "stirlingpdf"
                ? "첫 페이지를 PNG로 변환합니다."
                : source?.provider === "minio"
                  ? b.bucket + " 버킷의 같은 이름 파일이 교체될 수 있습니다."
                  : "선택한 서버에 업로드합니다."}
          </p>
          <button
            disabled={busy || done || !source || req.many || file.size > 1048576}
            onClick={() => run(upload)}
          >
            {source?.name}에 전송
          </button>
        </>
      ) : (
        <>
          <p>{info ? info.row.name + " · " + info.row.state : h.statuses[id]?.state || "상태 확인 전"}</p>
          <div className="wf-row">
            {source && b.target && (
              <>
                <button disabled={busy} onClick={() => run(() => load())}>
                  상태 갱신
                </button>
                {info && (
                  <>
                    {source.provider !== "proxmox" && (
                      <button disabled={busy} onClick={() => run(() => load("logs"))}>
                        로그
                      </button>
                    )}
                    {info.controls &&
                      (info.row.state === "running"
                        ? [
                            ["restart", "재시작"],
                            ["stop", "종료"],
                          ]
                        : [["start", "시작"]]
                      ).map(([k, label]) => (
                        <button key={k} disabled={busy} onClick={() => run(() => load(k))}>
                          {label}
                        </button>
                      ))}
                  </>
                )}
              </>
            )}
            <button onClick={() => jump("북마크", "북마크 실행과 제어")}>동작 설정</button>
            <a href={url} target="_blank" rel="noreferrer">
              직접 열기 ↗
            </a>
          </div>
          {log && <pre>{log}</pre>}
        </>
      )}
      <p role="status">{msg}</p>
    </Dialog>
  );
}
