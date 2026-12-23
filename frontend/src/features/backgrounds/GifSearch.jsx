import {tr} from "../../shared/lib/locale.js";
import { useEffect, useRef, Fragment } from "react";
import { useFormState, useChange, classes } from "../../shared/core/forms";
import { Search, Download, ExternalLink } from "lucide-react";
import ThemeSelect from "../../shared/ui/ThemeSelect";
import { api } from "../../shared/lib/api.js";
export default function GifSearch(input) {
  const props = {
    allowImport: true,
    ...input,
  };
  const ui = useFormState(() => ({
    provider: "all",
    query: "pixel art",
    results: [],
    page: 0,
    more: false,
    unavailable: [],
    searching: false,
    importing: "",
    searched: false,
    error: "",
    providers: [
      {
        value: "all",
        label: "통합 검색",
      },
      {
        value: "gifdb",
        label: "GIFDB",
      },
      {
        value: "alphacoders",
        label: "Alpha Coders",
      },
      {
        value: "motionbgs",
        label: "MotionBgs",
      },
      {
        value: "commons",
        label: "Wikimedia Commons",
      },
      {
        value: "openverse",
        label: "Openverse",
      },
    ],
  }));
  const runtime = useRef({
    timer: undefined,
    generation: 0,
    searchController: undefined,
    importController: undefined,
    composing: false,
  }).current;
  const derived = {
    get webSearch() {
      return `https://giphy.com/search/${encodeURIComponent(ui.query.trim())}`;
    },
  };
  const itemKey = (item) => `${item.source.provider}:${item.id}`;
  const themes = [
    {
      label: "픽셀 아트",
      q: "pixel art",
    },
    {
      label: "도시 야경",
      q: "city",
    },
    {
      label: "자연 풍경",
      q: "nature",
    },
    {
      label: "숲",
      q: "forest",
    },
    {
      label: "바다",
      q: "ocean",
    },
    {
      label: "비 오는 풍경",
      q: "rain",
    },
    {
      label: "애니 풍경",
      q: "anime landscape",
    },
    {
      label: "노을",
      q: "sunset",
    },
  ];
  function reset() {
    clearTimeout(runtime.timer);
    runtime.generation++;
    runtime.searchController?.abort();
    ui.results = [];
    ui.page = 0;
    ui.more = false;
    ui.searched = false;
    ui.searching = false;
    ui.error = "";
  }
  function schedule() {
    reset();
    if (ui.query.trim() && !runtime.composing) runtime.timer = setTimeout(() => search(), 650);
  }
  function enter(event) {
    if (event.nativeEvent.isComposing || runtime.composing || event.keyCode === 229) return;
    event.preventDefault();
    search();
  }
  async function search(append = false) {
    clearTimeout(runtime.timer);
    if (props.disabled || ui.importing || !ui.query.trim() || runtime.composing) return;
    runtime.searchController?.abort();
    runtime.searchController = new AbortController();
    const current = ++runtime.generation,
      nextPage = append ? ui.page + 1 : 1;
    ui.searching = true;
    ui.error = "";
    if (!append) {
      ui.results = [];
      ui.more = false;
    }
    try {
      const params = new URLSearchParams({
        provider: ui.provider,
        q: ui.query.trim(),
        page: String(nextPage),
      });
      const result = await api(`backgrounds/search?${params}`, {
        signal: runtime.searchController.signal,
      });
      if (current !== runtime.generation) return;
      ui.results = append
        ? [...new Map([...ui.results, ...result.items].map((item) => [itemKey(item), item])).values()]
        : result.items;
      ui.unavailable = result.unavailable || [];
      ui.page = nextPage;
      ui.more = result.has_more;
      ui.searched = true;
    } catch (cause) {
      if (current === runtime.generation && cause.name !== "AbortError") ui.error = cause.message;
    } finally {
      if (current === runtime.generation) ui.searching = false;
    }
  }
  async function choose(item) {
    if (props.disabled || ui.importing || !props.allowImport) return;
    clearTimeout(runtime.timer);
    runtime.searchController?.abort();
    runtime.generation++;
    ui.searching = false;
    ui.importing = itemKey(item);
    props.onBusy?.(true);
    ui.error = "";
    runtime.importController = new AbortController();
    try {
      const image = await api("backgrounds/import", {
        method: "POST",
        body: JSON.stringify({
          provider: item.source.provider,
          item_id: item.id,
        }),
        signal: runtime.importController.signal,
      });
      props.onSelect?.(image);
    } catch (cause) {
      if (cause.name !== "AbortError") ui.error = cause.message;
    } finally {
      ui.importing = "";
      props.onBusy?.(false);
      props.onSettled?.();
    }
  }
  useChange([ui.query, ui.provider], schedule);
  useEffect(() => {
    void (async () => {
      try {
        const result = await api("backgrounds/providers");
        if (Array.isArray(result.items)) ui.providers = result.items;
      } catch {
        /* Keep sources that do not require keys. */
      }
      search();
    })();
    return () => {
      clearTimeout(runtime.timer);
      runtime.generation++;
      runtime.searchController?.abort();
      runtime.importController?.abort();
      props.onBusy?.(false);
    };
  }, []);
  return (
    <section aria-label="GIF 검색" className="gif-search">
      <label>
        GIF 제공처
        <ThemeSelect
          value={ui.provider}
          onValueChange={(next) => {
            ui.provider = next;
          }}
          label="GIF 제공처"
          options={ui.providers}
          disabled={props.disabled || !!ui.importing}
        />
      </label>
      <label>
        GIF 검색
        <div className="gif-search-input">
          <input
            value={ui.query ?? ""}
            type="search"
            aria-label="GIF 검색어"
            placeholder="ocean, forest, rain…"
            maxLength={80}
            disabled={props.disabled || !!ui.importing}
            onChange={(event) => {
              ui.query = event.currentTarget.value;
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              enter(event);
            }}
            onCompositionStart={() => {
              runtime.composing = true;
            }}
            onCompositionEnd={() => {
              runtime.composing = false;
              schedule();
            }}
          />
          <button
            type="button"
            aria-label="GIF 검색 실행"
            disabled={props.disabled || !!ui.importing || !ui.query.trim()}
            className="secondary-button"
            onClick={() => {
              search();
            }}
          >
            <Search size={16} />
          </button>
        </div>
      </label>
      <div aria-label="GIF 주제" className="gif-themes">
        {themes.map((theme) => (
          <button
            key={theme.q}
            type="button"
            disabled={props.disabled || !!ui.importing}
            className={classes({
              active: ui.query === theme.q,
            })}
            onClick={() => {
              ui.query = theme.q;
            }}
          >
            {theme.label}
          </button>
        ))}
      </div>
      {ui.provider === "motionbgs" ? (
        <p className="settings-description">
          MotionBgs는 주제별 GIF 목록을 검색합니다. 도시·자연·숲·비 등의 주제로 찾아보세요.
        </p>
      ) : null}
      {ui.provider === "pixabay" ? (
        <p className="settings-description">영상의 처음 20초를 GIF로 변환해 저장합니다.</p>
      ) : null}
      <a href={derived.webSearch} target="_blank" rel="noopener noreferrer" className="secondary-button">
        {"GIPHY에서 더 찾기 "}
        <ExternalLink size={13} />
      </a>
      <p className="settings-description">
        원본은 최대 100MB까지 가져오며, 큰 GIF는 자동으로 크기를 줄여 서버에 보관합니다. 저장 후에는 원본 사이트에
        접속하지 않고 표시합니다.
      </p>
      {ui.searching ? (
        <p role="status" className="settings-description">
          GIF 검색 중…
        </p>
      ) : null}
      {ui.importing ? (
        <p role="status" className="settings-description">
          <Download size={14} />
          {" GIF를 다운로드·최적화하는 중…"}
        </p>
      ) : null}
      {ui.error ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.unavailable.length && !ui.searching ? (
        <p className="settings-description">
          {ui.unavailable.join(" · ")}
          {" 응답이 늦어 나머지 제공처의 결과를 표시합니다."}
        </p>
      ) : null}
      {ui.results.length ? (
        <div className="gif-search-grid">
          {ui.results.map((item) => (
            <article key={itemKey(item)} className="gif-result">
              <button
                type="button"
                aria-label={`${item.title || "제목 없음"} GIF 선택`}
                disabled={props.disabled || !!ui.importing || !props.allowImport}
                onClick={() => {
                  choose(item);
                }}
              >
                {!item.preview_failed ? (
                  <img
                    src={item.preview_url}
                    alt={item.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => {
                      item.preview_failed = true;
                    }}
                  />
                ) : (
                  <span className="gif-preview-empty">미리보기 없음</span>
                )}
                <strong>{ui.importing === itemKey(item) ? "저장 중…" : item.title || "제목 없음"}</strong>
              </button>
              <small>
                {ui.providers.find((provider) => provider.value === item.source.provider)?.label}
                {item.source.author ? (
                  <Fragment>
                    {" · "}
                    {item.source.author}
                  </Fragment>
                ) : null}
                {item.media_type === "video" ? <Fragment>{" · 영상 → GIF"}</Fragment> : null}
              </small>
              <a href={item.source.page_url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                {item.source.license || "출처 보기"} <ExternalLink size={11} />
              </a>
            </article>
          ))}
        </div>
      ) : ui.searched && !ui.searching && !ui.error ? (
        <p className="settings-description">검색 결과가 없습니다. 다른 검색어나 제공처를 선택하세요.</p>
      ) : !ui.searching && !ui.error ? (
        <p className="settings-description">검색어를 입력하면 GIF를 찾아볼 수 있어요. 영어 검색어도 사용해 보세요.</p>
      ) : null}
      {ui.more ? (
        <button
          type="button"
          disabled={props.disabled || ui.searching || !!ui.importing}
          className="secondary-button"
          onClick={() => {
            search(true);
          }}
        >
          {tr("더 보기")}
        </button>
      ) : null}
    </section>
  );
}
