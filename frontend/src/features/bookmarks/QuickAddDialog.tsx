import { QuickImport } from "./LinkImport";
import {tr} from "../../shared/lib/locale.js"
import {destination} from "./sites/sites"
import {Suggestion} from "../workspace/knowledge/Knowledge"
import {PropertyPreview,useProperties} from "../apps/collections/Personal"
import {useCenter} from "../dock/center/useHub"
import { getVersion } from "valtio/vanilla";
import { analyzeBookmarkUrl, normalizedUrl, bookmarkUrlIndex, bookmarkMatches } from "./bookmarkUrls";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { ArrowLeft, BookmarkPlus, FolderPlus, PanelTop, Plus, RefreshCw, X } from "lucide-react";
import { z } from "zod";
import { Dialog, useChange, useFormState } from "../../shared/core/forms";
import { request } from "../../shared/core/api";
import { bookmark, type Bookmark, type DockItem, type StartPage } from "../../shared/core/portal";
import { api } from "../../shared/lib/api.js";
import ThemeSelect from "../../shared/ui/ThemeSelect";
import { BookmarkAnnotations, useBookmarkAnnotations } from "./BookmarkAnnotations";
import { annotationOf } from "./bookmarkAnnotations";
import IconPicker from "./IconPicker";
import { bookmarkColor } from "./bookmarkColors";
import IconColorPicker from "./IconColorPicker";

const modes = {
  bookmark: { label: "북마크", icon: BookmarkPlus },
  category: { label: "카테고리", icon: FolderPlus },
  tab: { label: "탭", icon: PanelTop },
};
type Kind = keyof typeof modes;
type Tab = StartPage["tabs"][number];
export type QuickAddTarget = { kind: Kind; categoryId?: string; citation?: string; url?: string; title?: string; item?: never } | DockItem;
// Only new bookmarks can be resumed. Keep the draft in Home's memory, never in
// browser storage or the URL, and never keep a copy of an edited record.
export type QuickDraft = {
  title:string; url:string; inputUrl:string; icon:string; color:string; tabId:string; categoryId:string;
  tags:string[]; note:string; tagInput:string; multiple:boolean; lines:string;
};
type Props = {
  draft?: QuickDraft;
  keepDraft: (draft?:QuickDraft)=>void;
  linked?: boolean;
  showAnnotations?: boolean;
  target: QuickAddTarget;
  tabs: Tab[];
  activeTab: Tab;
  onSaved: (
    created: DockItem,
    nested: boolean,
    updated?: boolean,
    undoId?: string,
    aliases?: Bookmark[],
  ) => void;
  onLocate: (id: string) => void;
  onImported: (result: {added:number; first_id:string|null; undo_id:string|null}) => Promise<void>;
  onClose: () => void;
};
const createdId = z.object({ id: z.string().min(1) });
const nextPosition = (rows: { position: number }[]) =>
  Math.min(
    10000,
    rows.reduce((next, row) => Math.max(next, row.position + 1), 0),
  );

export default function QuickAddDialog({ draft, keepDraft, linked, showAnnotations, target, tabs, activeTab, onSaved, onLocate, onImported, onClose }: Props) {
  const hub=useCenter();
  const dialog = useRef<HTMLDialogElement>(null);
  const firstInput = useRef<HTMLInputElement>(null);
  const original = target.item ? target : undefined;
  const source = original?.kind === "bookmark" ? original.item : undefined;
  const annotations = useBookmarkAnnotations(source?.id, hub.extra, hub.ready, !target.item ? target.citation : "");
  const ui = useFormState(() => ({
    multiple: false,
    draft: "",
    kind: target.kind,
    parents: [] as Kind[],
    tabId:
      (!target.item && target.categoryId && tabs.find(t=>t.categories.some(c=>c.id===target.categoryId))?.id) ||
      (source && tabs.find((t) => t.categories.some((g) => g.id === source.category_id))?.id) || activeTab.id,
    categoryId:
      source?.category_id || (!target.item && target.categoryId) || activeTab.categories[0]?.id || "",
    names: { bookmark: "", tab: "", category: "", [target.kind]: original?.item.name ?? (!target.item ? target.title : "") ?? "" },
    url: source?.url ?? ((!target.item && target.url) || ""),
    icon: source?.icon ?? "world",
    color: source?.icon_color ?? "auto",
    busy: false,
    iconBusy: false,
    previewing: false,
    inputUrl: "",
    undoUrl: "",
    showAll: false,
    error: "",
    notice: "",
  }));
  const runtime = useRef({
    timer: undefined as number | undefined,
    request: undefined as AbortController | undefined,
    resuming: false,
    guessedName: "",
    guessedIcon: "world",
    pickedIcon: false,
  }).current;
  const { kind } = ui;
  const tab = tabs.find((t) => t.id === ui.tabId)!;
  const category = tab.categories.find((c) => c.id === ui.categoryId);
  const iconIndex = category?.links.findIndex(link=>link.id===source?.id) ?? -1;
  const nested = ui.parents.length > 0;
  const editing = original && !nested;
  const inspecting=!!(hub.editing&&editing&&kind!=="tab");
  useProperties(dialog,inspecting);
  useChange([annotations.validation, annotations.state.conflict], (validation, conflict) => {
    if (!validation && !conflict) ui.error = "";
  });
  const version = getVersion(tabs);
  const urlIndex = useMemo(() => bookmarkUrlIndex(tabs), [tabs, version]);
  const info = useMemo(() => analyzeBookmarkUrl(ui.url), [ui.url]);
  const matches: {link: Bookmark; tab: string; category: string; exact: boolean}[] =
    bookmarkMatches(urlIndex, info, source?.id);
  const automatic = !original && info && !info.restricted && !matches.length;
  const blocked = ui.busy || ui.iconBusy;
  const canResume = !original && !hub.shield && !hub.forge.masked;
  const hasText = !!(ui.url.trim() || ui.names.bookmark.trim() || ui.inputUrl || ui.draft.trim()
    || annotations.state.input.trim() || annotations.tags.length || annotations.state.note.trim());
  const fields = useRef<HTMLDivElement>(null);
  function dismiss() {
    if (blocked) return;
    if (canResume && hasText && (kind==="bookmark" || ui.parents.includes("bookmark"))) {
      keepDraft({
        title:ui.names.bookmark, url:ui.url, icon:ui.icon, color:ui.color, inputUrl:ui.inputUrl,
        tabId:ui.tabId, categoryId:ui.categoryId, tags:[...annotations.tags], tagInput:annotations.state.input,
        note:annotations.state.note, lines:ui.draft,
        multiple:ui.multiple || (!!ui.draft.trim() && !ui.url.trim() && !ui.names.bookmark.trim()),
      });
    }
    onClose();
  }
  function restore() {
    if(!draft || blocked || !canResume)return;
    const targetTab=tabs.find(t=>t.id===draft.tabId) ?? activeTab;
    const destination=targetTab.categories.find(c=>c.id===draft.categoryId);
    ui.tabId=targetTab.id;
    ui.categoryId=destination?.id ?? "";
    ui.names.bookmark=draft.title;
    ui.inputUrl=draft.inputUrl;
    const template=fields.current?.querySelector<HTMLDetailsElement>("details.dk-body");
    if(template && draft.inputUrl)template.open=true;
    ui.notice="";
    runtime.resuming=ui.url!==draft.url;
    ui.url=draft.url;
    ui.icon=draft.icon;
    runtime.pickedIcon=true;
    ui.color=draft.color;
    ui.draft=draft.lines;
    ui.multiple=draft.multiple;
    Object.assign(annotations.state,{tags:[...draft.tags],note:draft.note,input:draft.tagInput,
      open:!!(draft.tags.length || draft.note || draft.tagInput)});
    if(!destination)ui.notice=tr("저장할 카테고리를 다시 선택해 주세요.");
    keepDraft();
    firstInput.current?.focus({preventScroll:true});
  }
  const label = modes[kind].label;
  const title = editing ? label + " 수정" : label + " 빠른 추가";

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useLayoutEffect(() => {
    dialog.current!.scrollTop = 0;
    if(fields.current)fields.current.scrollTop=0;
    if (ui.multiple) return;
    if (showAnnotations && source && kind === "bookmark") {
      annotations.state.open = true;
      const frame = requestAnimationFrame(() => {
        const input = dialog.current?.querySelector<HTMLInputElement>("#quick-tags");
        input?.focus({preventScroll:true});
        input?.scrollIntoView({block:"center"});
      });
      return () => cancelAnimationFrame(frame);
    }
    firstInput.current?.focus({ preventScroll: true });
  }, [kind,ui.multiple]);
  useEffect(
    () => () => {
      clearTimeout(runtime.timer);
      runtime.request?.abort();
    },
    [runtime],
  );

  function selectTab(id: string) {
    ui.tabId = id;
    ui.categoryId = tabs.find((t) => t.id === id)?.categories[0]?.id || "";
  }
  function switchMode(next: Kind, child = false) {
    if (blocked || next === kind) return;
    if (child) ui.parents.push(kind);
    ui.error = "";
    ui.kind = next;
  }
  function back() {
    ui.error = "";
    ui.kind = ui.parents.pop()!;
  }
  function changeUrl(next: string, undo = "") {
    annotations.state.suggested = [];
    ui.showAll = false;
    ui.undoUrl = undo;
    ui.url = next;
  }
  function reuse(link: Bookmark) {
    clearTimeout(runtime.timer);
    runtime.request?.abort();
    ui.previewing = false;
    ui.names.bookmark = link.name;
    ui.icon = link.icon;
    runtime.pickedIcon=true;
    ui.color = link.icon_color ?? "auto";
    ui.notice = "이름과 아이콘을 가져왔습니다. 저장할 위치를 확인하세요.";
  }
  async function preview() {
    clearTimeout(runtime.timer);
    runtime.request?.abort();
    if (!info || info.restricted) return;
    const controller = new AbortController();
    const previous = { name: ui.names.bookmark, icon: ui.icon };
    runtime.request = controller;
    ui.previewing = true;
    ui.notice = "";
    try {
      const result = await api("bookmark-tools/preview", {
        method: "POST",
        body: JSON.stringify({ url: info.href }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (
        (editing && ui.names.bookmark === previous.name) ||
        !ui.names.bookmark ||
        ui.names.bookmark === runtime.guessedName
      )
        ui.names.bookmark = result.name;
      if (!runtime.pickedIcon && ((editing && ui.icon === previous.icon) || ui.icon === runtime.guessedIcon)) ui.icon = result.icon;
      runtime.guessedName = result.name;
      runtime.guessedIcon = result.icon;
      ui.notice = result.notice;
    } catch {
      if (!controller.signal.aborted)
        ui.notice = "자동으로 불러오지 못했어요. 이름과 아이콘을 직접 지정할 수 있습니다.";
    } finally {
      if (!controller.signal.aborted) ui.previewing = false;
    }
  }
  useEffect(() => {
    if (automatic && !target.item && target.url) void preview();
  }, []);
  useChange([ui.error], value=>{
    if(value)fields.current?.querySelector<HTMLElement>(".form-error")?.scrollIntoView({block:"nearest"});
  });
  useChange([ui.url], () => {
    clearTimeout(runtime.timer);
    runtime.request?.abort();
    ui.previewing = false;
    if (runtime.resuming) { runtime.resuming=false; return; }
    ui.notice = "";
    if (automatic) runtime.timer = window.setTimeout(preview, 650);
  });

  async function save() {
    if (blocked || (kind === "bookmark" && !category)) return;
    const annotation = kind === "bookmark" ? annotations.change : undefined;
    if (kind === "bookmark" && (annotations.invalid || annotations.state.conflict)) {
      annotations.state.open = true;
      ui.error = annotations.validation || "태그·메모에서 다른 화면의 변경 내용을 확인하세요.";
      return;
    }
    const name = ui.names[kind].trim();
    if (!name) {
      ui.error = label + " 이름을 입력해 주세요.";
      return;
    }
    if(kind==="bookmark"&&!editing&&ui.inputUrl&&(!ui.inputUrl.includes("{value}")||!destination(ui.inputUrl,"1"))){
      ui.error="입력 주소에는 경로나 검색어에 {value}를 넣어 주세요.";
      return;
    }
    ui.busy = true;
    ui.error = "";
    clearTimeout(runtime.timer);
    runtime.request?.abort();
    ui.previewing = false;
    const post = (data: object) => ({ method: "POST", body: JSON.stringify(data) });
    const put = (path: string, id: string, data: object) =>
      api(path + "/" + encodeURIComponent(id), { method: "PUT", body: JSON.stringify(data) });
    try {
      if (editing && original.kind === "tab") {
        const { id, banner, background_id, position } = original.item;
        await put("tabs", id, { name, banner, background_id, position });
        onSaved({ kind: "tab", item: { ...original.item, name } }, false, true);
      } else if (editing && original.kind === "category") {
        const group = original.item;
        const data = {
          name,
          tab_id: tab.id,
          position: group.tab_id === tab.id ? group.position : nextPosition(tab.categories),
        };
        await put("categories", group.id, data);
        onSaved({ kind: "category", item: { ...group, ...data } }, false, true);
      } else if (editing && source && category) {
        const data = {
          name,
          category_id: category.id,
          url: source.managed ? source.url : normalizedUrl(ui.url),
          icon: ui.icon,
          icon_color: ui.color,
          position: category.id === source.category_id ? source.position : nextPosition(category.links),
        };
        const result = await put("bookmarks", source.id, { ...data, annotation });
        if (annotation) void hub.refreshSettings();
        onSaved(
          { kind: "bookmark", item: { ...source, ...data } },
          false,
          true,
          result.undo_id,
          result.aliases,
        );
      } else if (kind === "tab") {
        const data = { name, position: nextPosition(tabs) };
        const { id } = await request("tabs", createdId, post(data));
        onSaved({ kind, item: { ...data, id, banner: "none", background_id: null, categories: [] } }, nested);
        selectTab(id);
      } else if (kind === "category") {
        const data = { name, tab_id: tab.id, position: nextPosition(tab.categories) };
        const { id } = await request("categories", createdId, post(data));
        onSaved({ kind, item: { ...data, id, links: [] } }, nested);
        ui.categoryId = id;
      } else {
        if (!category) return;
        const item = await request(
          "bookmarks",
          bookmark,
          post({
            category_id: category.id,
            name,
            url: normalizedUrl(ui.url),
            input_url:ui.inputUrl||undefined,
            annotation,
            icon: ui.icon,
            icon_color: ui.color,
            position: nextPosition(category.links),
          }),
        );
        if (annotation) void hub.refreshSettings();
        if(ui.inputUrl)void hub.desk.refresh();
        onSaved({ kind, item }, false);
      }
      if (nested) {
        ui.names[kind] = "";
        back();
      } else onClose();
    } catch (error) {
      ui.error = (error as Error).message;
      if (source && (error as {issue?: string}).issue === "annotation-conflict") {
        const latest = await hub.refreshSettings();
        if (latest.isSuccess) {
          annotations.state.conflict = annotationOf(latest.data.settings.extra, source.id);
          annotations.state.open = true;
        }
      }
    } finally {
      ui.busy = false;
    }
  }

  return (
    <Dialog
      ref={dialog}
      blocked={blocked}
      aria-label={ui.multiple ? tr("여러 링크 추가") : title}
      className="quick-add-dialog editor-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (nested) back();
        else dismiss();
      }}
    >
      {ui.multiple ? <QuickImport initial={ui.draft} change={(value:string)=>{ui.draft=value;}}
        initialCategory={ui.categoryId} busy={ui.busy} wait={(value:boolean)=>{ui.busy=value;}}
        close={dismiss} back={()=>{ui.multiple=false;}} done={onImported}/> :
      <form
        className="settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="card-heading">
          <h2>{nested ? "새 " + label + " 만들기" : editing ? title : "빠른 추가"}</h2>
          <button
            type="button"
            aria-label={editing ? "수정 닫기" : "빠른 추가 닫기"}
            disabled={blocked}
            className="icon-button"
            onClick={dismiss}
          >
            <X size={18} />
          </button>
        </div>
        <div className="quick-fields" ref={fields}>
        {inspecting&&original&&<PropertyPreview ui={ui} original={original} category={category}/>}
        {linked && editing && (
          <small>별칭과 주소가 연결됩니다. 이름과 아이콘은 사이트 바로가기에서 따로 관리할 수 있습니다.</small>
        )}
        {!nested && !editing && (
          <div className="quick-add-modes" role="group" aria-label="추가할 항목">
            {(Object.keys(modes) as Kind[]).map((key) => {
              const Icon = modes[key].icon;
              return (
                <button
                  type="button"
                  key={key}
                  disabled={blocked}
                  aria-pressed={kind === key}
                  onClick={() =>
                    switchMode(
                      key,
                      (kind === "bookmark" && hasText) ||
                        (kind === "category" && key === "tab" && !!ui.names.category),
                    )
                  }
                >
                  <Icon size={15} />
                  {modes[key].label}
                </button>
              );
            })}
          </div>
        )}
        {kind === "bookmark" && (
          <>
            {canResume && draft && !hasText && <div className="quick-draft">
              <span>{tr("작성 중인 북마크가 있습니다.")}</span>
              <div className="quick-draft-actions">
                <button type="button" disabled={blocked} onClick={restore}>{tr("이어서 작성")}</button>
                <button type="button" disabled={blocked} onClick={()=>keepDraft()}>{tr("초안 삭제")}</button>
              </div>
            </div>}
            <div className="quick-add-destination">
              <div>
                <div className="quick-url-heading">
                  <label htmlFor="quick-bookmark-url">북마크 URL</label>
                  {!original && <button type="button" disabled={blocked} onClick={()=>{ui.multiple=true;}}>
                    <Plus size={13}/>{tr("여러 링크 추가")}</button>}
                </div>
                <div className="quick-add-url">
                  <input
                    id="quick-bookmark-url"
                    ref={editing ? undefined : firstInput}
                    value={ui.url}
                    required
                    maxLength={2048}
                    placeholder="https://example.com"
                    autoComplete="url"
                    readOnly={source?.managed}
                    disabled={ui.busy}
                    onPaste={e=>{
                      const value=e.clipboardData.getData("text/plain").trim();
                      if (original || blocked || value.length>1100000 || !(/\r?\n/.test(value) || /^(?:[-+*] |\d+[.)] )?\[.*\]\(/.test(value))) return;
                      e.preventDefault();
                      ui.draft=value;
                      ui.multiple=true;
                    }}
                    onChange={(e) => changeUrl(e.target.value)}
                  />
                  <button
                    type="button"
                    title="제목·아이콘 다시 불러오기"
                    aria-label="제목·아이콘 다시 불러오기"
                    disabled={ui.previewing || !info || info.restricted || blocked}
                    className="icon-button"
                    onClick={preview}
                  >
                    <RefreshCw size={15} className={ui.previewing ? "widget-spinning" : ""} />
                  </button>
                </div>
              </div>
            </div>
            {info?.restricted && (
              <small className="settings-description">인증 정보가 포함될 수 있어 미리보기를 생략합니다. 이름과 아이콘을 직접 지정하세요.</small>
            )}
            {!source?.managed && info && (!!info.removed.length || ui.undoUrl) && (
              <div className="quick-url-hint" role="status">
                {ui.undoUrl ? <>
                  <span>추적 매개변수를 뺐습니다.</span>
                  <button type="button" disabled={blocked} onClick={() => changeUrl(ui.undoUrl)}>원래 주소로</button>
                </> : <>
                  <span>추적 매개변수 {info.removed.length}{tr("개 ·")} {Array.from(new Set(info.removed)).join(", ")}</span>
                  <button type="button" disabled={blocked} onClick={() => changeUrl(info.cleaned, ui.url)}>추적값 제거</button>
                </>}
              </div>
            )}
            {matches.length > 0 && (
              <section className="quick-matches" aria-label="기존 북마크">
                <strong role="status">이미 저장된 위치 {matches.length}{tr("곳")}</strong>
                {matches.slice(0, ui.showAll ? undefined : 1).map(({ link, tab, category, exact }) => (
                  <div key={link.id}>
                    <span>{tab} › {category} › <b>{link.name}</b></span>
                    <small>{exact ? "같은 주소" : "추적값만 다름"}</small>
                    <button type="button" disabled={blocked} onClick={() => reuse(link)}>이름·아이콘 사용</button>
                    {!editing && <button type="button" disabled={blocked} onClick={() => {onClose(); onLocate(link.id);}}>작성 취소 후 위치 보기</button>}
                  </div>
                ))}
                {matches.length > 1 && <button type="button" aria-expanded={ui.showAll} onClick={() => {ui.showAll = !ui.showAll;}}>
                  {ui.showAll ? "위치 접기" : "다른 위치 " + (matches.length - 1) + "곳 보기"}
                </button>}
              </section>
            )}
            {!source&&!info?.restricted&&<Suggestion tabs={tabs} url={ui.url} apply={(r:{title:string;cat:{id:string;tab:string};tags:string[]})=>{
              ui.names.bookmark=r.title;ui.tabId=r.cat.tab;ui.categoryId=r.cat.id;annotations.suggest(r.tags);ui.notice="추천 태그 · "+r.tags.join(", ")
            }}/>}
            {source?.managed && (
              <p className="settings-description">공유 링크의 주소는 관리자만 변경할 수 있습니다.</p>
            )}
            {ui.notice && (
              <p role="status" className="settings-description">
                {ui.notice}
              </p>
            )}
          </>
        )}
        <label key={kind}>
          {label} {tr("이름")}
          <input
            ref={kind === "bookmark" && !editing ? undefined : firstInput}
            value={ui.names[kind]}
            required
            autoComplete="off"
            maxLength={kind === "bookmark" ? 120 : 80}
            placeholder={
              kind === "tab" ? "예) 홈 서버" : kind === "category" ? "예) 모니터링" : "표시할 이름"
            }
            disabled={ui.busy}
            onChange={(e) => {
              ui.names[kind] = e.target.value;
            }}
          />
        </label>
        {kind !== "tab" && (
          <div className="quick-add-destination">
            <div>
              {editing ? "탭" : "추가할 탭"}
              <div className="quick-add-select">
                <ThemeSelect
                  value={ui.tabId}
                  label={editing ? "저장할 탭" : "빠른 추가 탭"}
                  options={tabs.map((t) => ({ value: t.id, label: t.name }))}
                  disabled={blocked}
                  onValueChange={selectTab}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label="새 탭 만들기"
                  title="새 탭 만들기"
                  disabled={blocked}
                  onClick={() => switchMode("tab", true)}
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
            {kind === "bookmark" && (
              <div>
                {editing ? "카테고리" : "추가할 카테고리"}
                {tab.categories.length ? (
                  <div className="quick-add-select">
                    <ThemeSelect
                      value={ui.categoryId}
                      label={editing ? "저장할 카테고리" : "빠른 추가 카테고리"}
                      required
                      disabled={blocked}
                      options={tab.categories.map((c) => ({ value: c.id, label: c.name }))}
                      onValueChange={(id) => {
                        ui.categoryId = id;
                      }}
                    />
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={tr("새 카테고리 만들기")}
                      title={tr("새 카테고리 만들기")}
                      disabled={blocked}
                      onClick={() => switchMode("category", true)}
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                ) : (
                  <button
                    className="quick-create"
                    type="button"
                    disabled={blocked}
                    onClick={() => switchMode("category", true)}
                  >
                    <FolderPlus size={15} />{tr("새 카테고리 만들기")}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {kind==="bookmark"&&!editing&&hub.desk?.prefs&&<details className="dk-body"><summary>열 때 값을 입력하는 주소</summary><label>입력 주소<input type="text" placeholder="https://example.org/issues/{value}" maxLength={2048} value={ui.inputUrl} onChange={e=>{ui.inputUrl=e.target.value.trim()}}/></label><small>기본 주소와 함께 저장합니다. 클릭하면 입력값으로 {"{value}"}를 바꿔 최종 주소를 보여줍니다.</small></details>}
        {kind === "bookmark" && hub.ready && (
          <BookmarkAnnotations model={annotations} disabled={blocked} />
        )}
        {kind === "bookmark" && (
          <IconPicker
            value={ui.icon}
            onValueChange={(value: string) => {
              runtime.pickedIcon=true;
              ui.icon = value;
            }}
            searchTerm={ui.names.bookmark}
            color={bookmarkColor({ icon_color: ui.color }, iconIndex < 0 ? category?.links.length : iconIndex)}
            disabled={ui.busy}
            onBusy={(busy: boolean) => {
              ui.iconBusy = busy;
            }}
          />
        )}
        {kind === "bookmark" && !ui.icon.startsWith("upload:") && (
          <IconColorPicker
            value={ui.color}
            onValueChange={(color) => {
              ui.color = color;
            }}
          />
        )}
        {editing && original.kind === "category" && original.item.tab_id !== tab.id && (
          <p className="settings-description">
            이 카테고리의 북마크 {original.item.links.length}개도 함께 이동합니다.
          </p>
        )}
        {ui.error && (
          <p role="alert" className="form-error">
            {ui.error}
          </p>
        )}
        </div>
        <div className="quick-add-actions">
          {!editing && !nested && kind==="bookmark" && category && <small className="quick-destination-name" title={tab.name+" / "+category.name}>
            {tab.name} / {category.name}
          </small>}
          {editing && (
            <button type="button" className="secondary-button" disabled={blocked} onClick={onClose}>
              {tr("취소")}
            </button>
          )}
          {nested && (
            <button type="button" disabled={blocked} className="secondary-button" onClick={back}>
              <ArrowLeft size={14} />
              {tr("돌아가기")}
            </button>
          )}
          <button
            type="submit"
            className="primary-button"
            disabled={blocked || (kind === "bookmark" && !category)}
          >
            {ui.busy ? tr("저장 중…") : editing ? "변경 저장" : label + " 저장"}
          </button>
        </div>
      </form>}
    </Dialog>
  );
}
