import {InnerPane} from "../editor/Surface"
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { searchTabs } from "../../search/tabSearch";
import { tr } from "../../../shared/lib/locale";
import { ArrowLeft, Maximize2, PanelsTopLeft, Link2, Search, X } from "lucide-react";
import { api } from "../../../shared/lib/api";
import { useCenter } from "../center/useHub";
import { usePages } from "../../workspace/knowledge/Knowledge";
import BookmarkIcon from "../../../shared/ui/BookmarkIcon";
import { backgroundUrl } from "../../../shared/lib/backgrounds";
import { bookmarkColor } from "../../bookmarks/bookmarkColors";
import "./plus.css";

export function OverviewButton() {
  const h = useCenter();
  return (
    <button
      className="search-launch"
      aria-label="전체 탭 펼쳐보기"
      title="전체 탭 펼쳐보기"
      onClick={() => h.plus.show({ type: "overview" })}
    >
      <PanelsTopLeft size={16} />
    </button>
  );
}

function Shot({ link }) {
  const h = useCenter();
  const q = useQuery({
    queryKey: ["dock-page", h.owner, link.id],
    queryFn: () => api("hub/pages/" + link.id),
    staleTime: 60000,
  });
  const img = q.data?.images?.[0];
  return (
    <figure>
      {img ? (
        <img src={"data:image/jpeg;base64," + img} alt="" />
      ) : (
        <small>{q.data?.text?.slice(0, 36)}</small>
      )}
      <figcaption>{link.name}</figcaption>
    </figure>
  );
}
function Shots({ group, rect }) {
  const h = useCenter(),
    q = usePages(h);
  const links = group.links.filter((l) => q.data?.some((x) => x.id === l.id)).slice(0, 3);
  if (!links.length) return null;
  return createPortal(
    <div
      className="pd-shots"
      style={{
        top: rect.top > 155 ? rect.top - 145 : rect.bottom + 6,
        left: Math.max(8, Math.min(rect.left, innerWidth - 450)),
      }}
    >
      {links.map((l) => (
        <Shot link={l} key={l.id} />
      ))}
    </div>,
    document.body,
  );
}
export function CategoryName({ group }) {
  const h = useCenter(),
    [rect, set] = useState(null),
    timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <span
      title={group.name}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") {
          const box = e.currentTarget.getBoundingClientRect();
          timer.current = setTimeout(() => set(box), 450);
        }
      }}
      onPointerLeave={() => {
        clearTimeout(timer.current);
        set(null);
      }}
      onDoubleClick={() => h.plus.show({ type: "group", id: group.id })}
    >
      {group.name}
      {rect && <Shots group={group} rect={rect} />}
    </span>
  );
}
export function ZoomButton({ group }) {
  const h = useCenter();
  return (
    <button
      type="button"
      className="pd-zoom"
      aria-label={group.name + " 카테고리 확대"}
      title="카테고리 확대"
      onClick={() => h.plus.show({ type: "group", id: group.id })}
    >
      <Maximize2 size={12} />
    </button>
  );
}
export function RightPane({ save }) {
  const h = useCenter(),
    { pane: p, show } = h.plus,
    [error, set] = useState(""),
    [busy, wait] = useState(false);
  const ref = useRef(null);
  const [query, search] = useState("");
  const input = useRef(null);
  const cards = useRef(null);
  const tabs = h.page.tabs,
    target = tabs.find((t) => t.id === p?.tab),
    group = tabs.flatMap((t) => t.categories).find((g) => g.id === p?.id);
  const link = h.raw.tabs.flatMap((t) => t.categories.flatMap((c) => c.links)).find((l) => l.id === p?.link);
  useLayoutEffect(() => {
    if (!p) return;
    search("");
    const from = document.activeElement;
    const focus = !matchMedia("(pointer: coarse)").matches && input.current ? input.current : ref.current;
    focus?.focus({ preventScroll: true });
    const key = (e) => {
      if (e.key === "Escape" && !e.isComposing && e.keyCode !== 229 && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        if (input.current?.value) {
          search("");
          input.current.focus();
          return;
        }
        show(null);
      }
    };
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      from?.focus?.({ preventScroll: true });
    };
  }, [p, show]);
  const overview = p?.type === "overview";
  const results = useMemo(() => overview ? searchTabs(tabs,query) : [], [overview, tabs, query]);
  if (!p) return null;
  function navigate(e) {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.altKey || e.metaKey || e.ctrlKey) return;
    const buttons = [...cards.current.querySelectorAll(".pd-mini")];
    if (e.target === input.current) {
      if (e.key === "Enter" && query.trim()) { e.preventDefault(); buttons[0]?.click(); }
      if (e.key === "ArrowDown") { e.preventDefault(); buttons[0]?.focus(); }
      return;
    }
    const current = buttons.indexOf(e.target);
    if (current < 0) return;
    const columns = buttons.filter(b => b.offsetTop === buttons[0].offsetTop).length;
    const next = {ArrowUp:current-columns, ArrowDown:current+columns, ArrowLeft:current-1,
      ArrowRight:current+1, Home:0, End:buttons.length-1}[e.key];
    if (!Number.isInteger(next)) return;
    e.preventDefault();
    if (next < 0) input.current?.focus();
    else buttons[Math.min(next,buttons.length-1)]?.focus();
  }
  async function move(c) {
    if (busy || !link || link.category_id === c.id) return;
    wait(true);
    const { name, url, icon, icon_color } = link;
    const data = {
      name,
      url,
      icon,
      icon_color,
      category_id: c.id,
      position: Math.max(-1, ...c.links.map((l) => l.position)) + 1,
    };
    try {
      const r = await api("bookmarks/" + link.id, { method: "PUT", body: JSON.stringify(data) });
      show(null);
      save(
        { kind: "bookmark", item: { ...link, ...data } },
        false,
        true,
        r.undo_id,
        r.aliases?.map((a) => a.id),
      );
    } catch (e) {
      set(e.message);
      wait(false);
    }
  }
  return (
    <section className="pd-pane" aria-label="독 내부 보기" data-search-tabs={overview} onKeyDown={overview ? navigate : undefined}>
      <header>
        <button ref={ref} aria-label="북마크로 돌아가기" onClick={() => show(null)}>
          <ArrowLeft size={17} />
        </button>
        <h2>{p.type==="branch"?"북마크 폴더":p.type==="web"?"웹 패널":target ? target.name + " · " + link?.name + " 이동" : group?.name || tr("전체 탭")}</h2>
        {overview && <small className="pd-tab-count" role="status">{results.length} / {tabs.length}</small>}
        {overview && <div className="pd-tab-search">
          <Search size={15}/>
          <input type="search" ref={input} value={query} maxLength={128} aria-label={tr("전체 탭 검색")}
            placeholder={tr("탭, 카테고리, 북마크 검색")} onChange={e=>search(e.target.value)}/>
          {query && <button aria-label={tr("검색어 지우기")} type="button"
            onClick={()=>{search(""); input.current.focus();}}><X size={14}/></button>}
        </div>}
      </header>
      {error && <p role="alert">{error}</p>}
      {["branch","web"].includes(p.type)?<InnerPane pane={p}/>:<div className="pd-overview" ref={cards}>
        {overview && !results.length && <p role="status">{tr("검색 결과가 없습니다.")}</p>}
        {target ? (
          target.categories.length ? (
            target.categories.map((c) => (
              <button key={c.id} disabled={busy || c.id === link?.category_id} onClick={() => move(c)}>
                {c.name}
                <small>{c.links.length}개 · 여기로 이동</small>
              </button>
            ))
          ) : (
            <p>이 탭에 카테고리를 먼저 추가하세요.</p>
          )
        ) : group ? (
          group.links.map((l) => (
            <a key={l.id} href={l.url} {...h.linkActions(l.id, l.url)} rel="noreferrer" target="_blank">
              {l.name}
              <small>{new URL(l.url, location.href).hostname}</small>
            </a>
          ))
        ) : (
          results.map(({tab:t,index:i,hint,category}) => (
            <button
              className="pd-mini"
              style={{ "--preview": "var(--" + ["green", "peach", "red", "blue", "mauve"][i % 5] + ")" }}
              key={t.id}
              aria-pressed={h.activeTab === t.id}
              onClick={() => {
                show(null);
                h.selectTab(i);
              }}
            >
              <div className="pd-mini-top">
                <b>{t.name}</b>
                {i < 9 && <kbd>{i + 1}</kbd>}
              </div>
              <div className="pd-preview" aria-hidden="true">
                <div
                  style={{ backgroundImage: t.background_id ? "url(" + backgroundUrl(t) + ")" : undefined }}
                >
                  <b>{t.name}</b>
                </div>
                <div>
                  {(category ? [category,...t.categories.filter(c=>c.id!==category.id)] : t.categories).slice(0, 3).map((c) => (
                    <div key={c.id}>
                      <em>{c.name}</em>
                      <div>
                        {c.links.slice(0, 5).map((l, j) => (
                          <BookmarkIcon
                            key={l.id}
                            className="bookmark-icon"
                            name={l.icon}
                            style={{ color: bookmarkColor(l, j) }}
                          />
                        ))}
                        {c.links.length > 5 && <small>+{c.links.length - 5}</small>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <small>{hint || <>{tr("카테고리")} {t.categories.length} · {tr("북마크")} {t.categories.reduce((n, c) => n + c.links.length, 0)}</>}</small>
            </button>
          ))
        )}
      </div>}
    </section>
  );
}

export function Wires({ revision }) {
  const h = useCenter(),
    ref = useRef();
  useLayoutEffect(() => {
    const svg = ref.current,
      root = svg.closest(".startpage-main");
    function paint() {
      const rect = svg.getBoundingClientRect();
      const paths = [];
      for (const [link, id] of Object.entries(h.settings.smart || {})) {
        const a = root.querySelector('[data-bookmark-id="' + CSS.escape(link) + '"]'),
          b = root.querySelector('[data-tile="widget-' + CSS.escape(id) + '"]');
        if (!a || !b || !a.offsetWidth || !b.offsetWidth) continue;
        const start = a.getBoundingClientRect(),
          end = b.getBoundingClientRect();
        const x = start.left - rect.left + start.width / 2,
          y = start.top - rect.top,
          X = end.left - rect.left + end.width / 2,
          Y = end.bottom - rect.top;
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute(
          "d",
          "M " + x + " " + y + " C " + x + " " + (y - 40) + " " + X + " " + (Y + 40) + " " + X + " " + Y,
        );
        paths.push(path);
      }
      svg.replaceChildren(...paths);
    }
    const observer = new ResizeObserver(paint);
    observer.observe(root);
    const mutation = new MutationObserver((changes) => {
      if (changes.some((v) => v.target !== svg)) paint();
    });
    mutation.observe(root, {
      childList: true,
      attributes: true,
      subtree: true,
      attributeFilter: ["style", "class", "hidden", "inert"],
    });
    root.addEventListener("scroll", paint, true);
    paint();
    return () => {
      observer.disconnect();
      mutation.disconnect();
      root.removeEventListener("scroll", paint, true);
    };
  }, [h.settings.smart, revision]);
  return <svg className="pd-wires" ref={ref} aria-hidden="true" />;
}
export function WireButton() {
  const h = useCenter();
  return (
    <button className="statusbar-widget" aria-pressed={!!h.plus.wires} onClick={() => h.plus.wire((v) => !v)}>
      <Link2 size={14} />
      연결선
    </button>
  );
}
export function Accent() {
  const h = useCenter(),
    mode = h.plus.prefs.theme,
    cover = h.music?.cover;
  const weather = useQuery({
    queryKey: ["plus-weather", h.owner],
    queryFn: () => api("weather"),
    enabled: mode === "날씨",
    refetchInterval: 600000,
  });
  const hour = Number(h.clockTime.slice(0, 2));
  useEffect(() => {
    const root = document.querySelector(".startpage");
    if (!root || !mode || mode === "기본") return;
    const tint = (c) => root.style.setProperty("--reactive-tone", c);
    let alive = true;
    const temp = weather.data?.temperature;
    if (mode === "날씨" && temp != null) {
      const c = weather.data.scale === "F" ? ((temp - 32) * 5) / 9 : temp;
      tint(c < 5 ? "var(--blue)" : c < 22 ? "var(--teal)" : c < 30 ? "var(--peach)" : "var(--red)");
    }
    if (mode === "시간")
      tint(
        hour < 6
          ? "var(--mauve)"
          : hour < 11
            ? "var(--yellow)"
            : hour < 17
              ? "var(--green)"
              : hour < 20
                ? "var(--peach)"
                : "var(--lavender)",
      );
    if (mode === "앨범" && cover) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
      img.onload = () => {
        if (!alive) return;
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.drawImage(img, 0, 0, 1, 1);
        const rgb = ctx.getImageData(0, 0, 1, 1).data.slice(0, 3);
        tint("color-mix(in srgb,rgb(" + rgb.join(",") + ") 50%,var(--text))");
      };
      img.src = "https://i.ytimg.com/vi/" + encodeURIComponent(cover) + "/mqdefault.jpg";
    }
    return () => {
      alive = false;
      root.style.removeProperty("--reactive-tone");
    };
  }, [cover, hour, mode, weather.data]);
  return null;
}
