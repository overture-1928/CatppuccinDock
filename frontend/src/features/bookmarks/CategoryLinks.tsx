import {tr} from "../../shared/lib/locale.js"
import { PageSelector } from "../../shared/core/PageSelector";
import { HiddenLinks } from "./BookmarkActions";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { revealContent } from "../../shared/hooks/disclosureMotion";
import { SortableList, useChange } from "../../shared/core/forms";
import type { StartPage } from "../../shared/core/portal";
import type { Reorder } from "../../shared/hooks/useSortable";

type Tab = StartPage["tabs"][number];
type Group = Tab["categories"][number];
export type BookmarkLocation = { categoryId: string; id?: string; focusHandle?: boolean };

export function BookmarkGrid({
  onDropLink,
  tab,
  folded,
  disabled,
  onReorder,
  destination,
  anchor,
  onAnchor,
  location,
  children,
}: {
  onDropLink: (id: string, url: string) => void;
  tab: Tab;
  folded: ReadonlySet<string>;
  disabled: boolean;
  onReorder: Reorder;
  destination?: string;
  anchor?: string;
  onAnchor: (categoryId: string) => void;
  location?: BookmarkLocation;
  children: (group: Group, index: number, expanded: boolean, toggle: () => void) => ReactNode;
}) {
  const browser = useRef<HTMLDivElement>(null);
  const [small] = useState(() => matchMedia("(max-width: 760px)"));
  const [short] = useState(() => matchMedia("(max-width: 760px) and (max-height: 725px)"));
  const [size, setSize] = useState(short.matches ? 2 : small.matches ? 3 : 4);
  const [active, setActive] = useState(location?.categoryId ?? destination ?? anchor);
  useChange([active], () => {
    if (active) onAnchor(active);
  });
  const [focused, setExpanded] = useState(location?.id ? location.categoryId : undefined);
  const index = Math.max(
    0,
    tab.categories.findIndex((group) => group.id === active),
  );
  // Removing an open category must never leave the remaining groups hidden.
  const expanded =
    focused && tab.categories[index]?.id === focused && !folded.has(focused) ? focused : undefined;
  const page = Math.floor(index / size);
  useLayoutEffect(() => {
    const resize = () => setSize(short.matches ? 2 : small.matches ? 3 : 4);
    small.addEventListener("change", resize);
    short.addEventListener("change", resize);
    return () => {
      small.removeEventListener("change", resize);
      short.removeEventListener("change", resize);
    };
  }, [small, short]);

  // A save may target a different page. Keep the links folded even then.
  useChange([destination], () => {
    if (!destination || destination === focused) return;
    setActive(destination);
    setExpanded(undefined);
  });

  useChange([location], () => {
    if (!location) return;
    setActive(location.categoryId);
    setExpanded(location.id ? location.categoryId : undefined);
    if (!location.id) {
      requestAnimationFrame(() =>
        browser.current
          ?.querySelector<HTMLButtonElement>(
            `[data-sort-id="${CSS.escape(location.categoryId)}"] .bookmark-category-heading .home-grip`,
          )
          ?.focus(),
      );
    }
  });
  useChange([folded], () => {
    if (focused && folded.has(focused)) setExpanded(undefined);
  });
  useChange([expanded, page, folded], () => revealContent(browser.current, expanded ? 1 : -1));
  return (
    <div
      ref={browser}
      id={"bookmarks-" + tab.id}
      className="bookmark-browser"
      onKeyDown={(event) => {
        if (!expanded || event.key !== "Escape") return;
        event.preventDefault();
        event.currentTarget.querySelector<HTMLButtonElement>('.category-more[aria-expanded="true"]')?.focus();
        setExpanded(undefined);
      }}
    >
      <SortableList
        order={{ kind: "categories", parentId: tab.id, disabled }}
        onReorder={onReorder}
        className="startpage-categories"
        data-expanded={!!expanded}
      >
        {tab.categories.map((group, i) => {
          const open = expanded === group.id;
          const hidden = expanded ? !open : Math.floor(i / size) !== page;
          return (
            <section
              key={group.id}
              data-sort-id={group.id}
              className="startpage-category"
              hidden={hidden}
              onDragOver={(e) => {
                if (
                  !disabled ||
                  !e.dataTransfer.types.some((type) => type === "text/uri-list" || type === "text/plain")
                )
                  return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
                e.currentTarget.dataset.drop = "true";
              }}
              onDragLeave={(e) => {
                if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
                  delete e.currentTarget.dataset.drop;
              }}
              onDrop={(e) => {
                delete e.currentTarget.dataset.drop;
                if (!disabled) return;
                const raw = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
                if (!raw) return;
                e.preventDefault();
                const url = raw
                  .split(/\r?\n/)
                  .find((v) => /^https?:\/\//i.test(v.trim()))
                  ?.trim();
                if (url) onDropLink(group.id, url);
              }}
            >
              {children(group, i, open, () => {
                setActive(group.id);
                setExpanded(open ? undefined : group.id);
              })}
            </section>
          );
        })}
      </SortableList>
      {!expanded && (
        <PageSelector
          name={tr("카테고리 페이지")} context="카테고리"
          page={page}
          total={Math.ceil(tab.categories.length / size)}
          preview={(p) => ({
            start: p * size, count: tab.categories.length,
            labels: tab.categories.slice(p * size, (p + 1) * size).map(group => group.name),
          })}
          jump={(p) => setActive(tab.categories[p * size].id)}
        />
      )}
    </div>
  );
}

export function CategoryLinks({
  name,
  zoom,
  heading,
  folded,
  total,
  location,
  onFold,
  empty,
  expanded,
  toggle,
  children,
}: {
  name: string;
  zoom?: ReactNode;
  heading: ReactNode;
  folded: boolean;
  total: number;
  location?: BookmarkLocation;
  onFold?: () => void;
  empty: ReactNode;
  expanded: boolean;
  toggle: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const [preview, show] = useState<HTMLButtonElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => clearTimeout(timer.current);
  const leave = () => {
    cancel();
    timer.current = window.setTimeout(() => show(null), 170);
  };
  useEffect(() => {
    const close = () => {
      cancel();
      show(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("scroll", close);
    window.addEventListener("keydown", escape);
    return () => {
      cancel();
      window.removeEventListener("scroll", close);
      window.removeEventListener("keydown", escape);
    };
  }, []);

  const located = useRef<BookmarkLocation | undefined>(undefined);
  const [hidden, setHidden] = useState(0);
  useChange([expanded, folded, hidden], () => {
    cancel();
    show(null);
  });
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState({ starts: [0], names: [] as string[] });
  useChange([page], () => {
    if (expanded) revealContent(host.current);
  });

  // Measure actual flex rows in the space assigned by the grid. Hidden items
  // stay in the sort order, but cannot receive focus or intercept clicks.
  useLayoutEffect(() => {
    if (folded) return;
    const wrapper = host.current!;
    const list = wrapper.firstElementChild as HTMLElement;
    let frame = 0;
    function measure() {
      const height = wrapper.clientHeight;
      if (!height) return;
      const items = Array.from(list.children) as HTMLElement[];
      // The pager itself takes up space. Drop it when all rows fit without it.
      const fullHeight = wrapper.parentElement!.clientHeight - wrapper.offsetTop;
      const fits = expanded && list.offsetHeight <= fullHeight;
      const starts = [0];
      let top = 0;
      for (const [i, item] of items.entries()) {
        if (!fits && item.offsetTop > top && item.offsetTop + item.offsetHeight > top + height) {
          starts.push(i);
          top = item.offsetTop;
        }
      }
      let current = expanded ? Math.min(page, starts.length - 1) : 0;
      // Resolve against the measured rows, including the space used by the pager.
      // A folder occupies one slot even when it contains several matching links.
      if (expanded && location?.id && located.current !== location) {
        const key = CSS.escape(location.id);
        const hit = list.querySelector<HTMLElement>(
          `[data-bookmark-id="${key}"],[data-folder-links~="${key}"]`,
        );
        const index = hit ? items.findIndex((item) => item.contains(hit)) : -1;
        if (hit && index >= 0) {
          current = starts.filter((start) => start <= index).length - 1;
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            if (hit.closest("[inert], [hidden]")) return;
            located.current = location;
            const target = hit.matches("a,button")
              ? hit
              : hit.querySelector<HTMLElement>(location.focusHandle ? ".home-grip" : ".dock-edit-name,a");
            target?.focus({ preventScroll: true });
            hit.scrollIntoView({ block: "nearest", inline: "nearest" });
          });
        }
      }
      const start = starts[current];
      const end = starts[current + 1] ?? items.length;
      list.style.top = -(items[start]?.offsetTop ?? 0) + "px";
      items.forEach((item, i) => item.toggleAttribute("inert", i < start || i >= end));
      setPage(current);
      if (expanded) {
        const names = items.map(item => item.dataset.pageLabel || item.textContent?.trim() || "");
        setPages(old => old.starts.length === starts.length && starts.every((v,i) => old.starts[i] === v)
          && old.names.length === names.length && names.every((v,i) => old.names[i] === v)
          ? old : {starts, names});
      }
      setHidden(items.length - end);
    }
    const observer = new ResizeObserver(measure);
    function watch() {
      observer.disconnect();
      observer.observe(wrapper);
      observer.observe(list);
      for (const item of list.children) observer.observe(item);
      measure();
    }
    // A changing status badge inside a link doesn't change page membership.
    const mutations = new MutationObserver(records => {
      if (records.some(record => record.target === list || record.type === "attributes")) watch();
    });
    mutations.observe(list, expanded
      ? { childList: true, subtree: true, attributeFilter: ["data-page-label"] }
      : { childList: true });
    watch();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
    };
  }, [expanded, page, folded, location]);

  return (
    <>
      <div className="bookmark-category-heading">
        <h2>
          {onFold ? (
            <button
              type="button"
              className="category-toggle"
              aria-label={name + (folded ? " 카테고리 펼치기" : " 카테고리 접기")}
              aria-controls={id}
              aria-expanded={!folded}
              onClick={onFold}
            >
              <ChevronDown size={13} />
              {heading}
              {folded && <small>{total}{tr("개")}</small>}
            </button>
          ) : (
            heading
          )}
        </h2>
        {zoom}
        {!folded && (expanded || hidden > 0) && (
          <button
            type="button"
            className="category-more"
            aria-controls={id}
            aria-expanded={expanded}
            aria-label={name + " " + (expanded ? tr("접기") : tr("더보기") + " +" + hidden)}
            onPointerEnter={(e) => {
              if (!onFold || expanded || e.pointerType !== "mouse") return;
              cancel();
              const button = e.currentTarget;
              timer.current = window.setTimeout(() => show(button), 350);
            }}
            onPointerLeave={leave}
            onClick={() => {
              cancel();
              show(null);
              toggle();
            }}
          >
            {expanded ? (
              <>
                {tr("접기")} <ChevronUp size={13} />
              </>
            ) : (
              <>
                <span className="category-more-label">{tr("더보기")}</span> <span>+{hidden}</span>
                <ChevronDown size={13} />
              </>
            )}
          </button>
        )}
      </div>
      <div id={id} ref={host} className="category-preview" hidden={folded} inert={folded}>
        {children}
        {empty}
      </div>
      {preview && !expanded && !folded && !!hidden && onFold && host.current && (
        <HiddenLinks anchor={preview} container={host.current} enter={cancel} leave={leave} />
      )}
      {expanded && <PageSelector name={tr("북마크 페이지")} context="북마크"
        page={page} total={pages.starts.length} jump={setPage}
        preview={p => ({
          start: pages.starts[p], count: pages.names.length,
          labels: pages.names.slice(pages.starts[p], pages.starts[p + 1]),
        })} />}
    </>
  );
}
