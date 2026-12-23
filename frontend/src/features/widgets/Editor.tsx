import {NoteField, type NoteDraft} from "./NoteField";
import { useCatalogNavigation } from "./useCatalogNavigation";
import { PageSelector } from "../../shared/core/PageSelector";
import { serviceGroup, serviceGroups, serviceKeywords, serviceRank } from "../integrations/serviceDirectory.js";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import {tr} from "../../shared/lib/locale.js";
import { ChangeImpact } from '../integrations/ChangeImpact'
import {recommend} from "../dock/tools/recommend";
import {fields} from "../../modules/custom/model";
import { apps, type Tool } from "../apps/catalog";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ChevronRight, CirclePlus, PanelsTopLeft, Search, Trash2, X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import type { Definition, Instance } from "./contracts";
import { SummaryOptions } from "./WidgetDetail";
import { initialOptions, Option } from "./Options";
import { resolve, widgetIcon } from "./registry";
import { services } from "../integrations/providers";
import { ConnectionForm } from "../integrations/ConnectionForm";
import { customizable } from "../../modules/custom/templates";
import { appUrl } from "../../shared/lib/navigation.js";

export type Picker = { copy?: Instance; noteText?: string; seed?: Instance; bookmark?: boolean; tool?: Tool; module?: string; connection?: string; type?: string };

export function widgetGroups(catalog: Record<string, Definition>, filter = "") {
  // Group before searching so a match on one metric still opens its service.
  const groups = new Map<string, [string, Definition][]>();
  for (const [key, def] of Object.entries(catalog)) {
    if (!resolve(key, def) || (filter && def.module !== filter)) continue;
    const id = !filter && def.connections ? def.module : key;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push([key, def]);
  }
  return [...groups.values()].sort(([[a, x]], [[b, y]]) =>
    Number(!!resolve(b, y)?.designer) - Number(!!resolve(a, x)?.designer));
}

export function Editor({ item, privateMode, catalog, save, saving, error, close, remove, picker, back, widgets, noteDraft, keepDraft, placement }: {
  privateMode?:boolean;
  placement?:{reuse:(id:string,bookmark:boolean)=>void;tiles:string[];change:(bookmark:boolean)=>void; loaded:boolean; retry? : ()=>void};
  noteDraft?:NoteDraft; keepDraft?:(draft?:NoteDraft)=>void;
  item: Instance | null; catalog: Record<string, Definition>; picker: Picker; widgets: Instance[];
  saving: boolean; error?: string; back?: () => void;
  save: (widget: Instance, usedDraft?:boolean) => void; close: () => void; remove: (item: Instance) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saveError = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error && !saving) saveError.current?.scrollIntoView({ block: "nearest" });
  }, [error, saving]);
  const [seed, setSeed] = useState<Instance | undefined>(picker.seed);
  const [draftTitle, setDraftTitle] = useState(item?.title ?? "");
  const [enabled,setEnabled] = useState(item?.enabled ?? true);
  const [sourceId,setSourceId] = useState(item?.source_id ?? "");
  const [type, setType] = useState(item?.widget_type || picker.type || "");
  const [quickNote]=useState(picker.type==="personal.note"&&!picker.bookmark&&!picker.noteText&&!item);
  const [resumed,setResumed]=useState(false);
  const writing = !item && type === "personal.note";
  const [filter, setFilter] = useState(picker.module || "");
  const [searches, setSearches] = useState({main:"", detail:""});
  const query = filter ? searches.detail : searches.main;
  const [pageIndex,setPageIndex] = useState(0);
  function setQuery(value:string) {
    setSearches({...searches, [filter ? "detail" : "main"]:value});
    if (!filter) setPageIndex(0);
  }
  const [category, setCategory] = useState("");
  const [scope, setScope] = useState("all");
  const wantsServer = !!picker.connection && filter===picker.module;
  const [adding, setAdding] = useState<string>();
  const spec = catalog[type];
  const [connectionId, setConnectionId] = useState(() => {
    const choices = Object.keys(spec?.connections ?? {});
    return item?.integration_id || picker.connection || (!item && choices.length === 1 ? choices[0] : "");
  });
  const [config, setConfig] = useState(() => initialOptions(spec?.options.properties ?? {}, item?.config ?? (writing && picker.noteText ? {text:picker.noteText} : picker.tool ?
    {target_app:picker.tool.id, summary_fields:["status"]} : {})));
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (writing) dialog.current?.querySelector("textarea")?.focus();
  }, [writing]);
  const renderer = resolve(type,spec);
  const Custom = resolve("custom.canvas", catalog["custom.canvas"])?.designer;
  const Designer = seed ? resolve(seed.widget_type, catalog[seed.widget_type])?.designer ?? Custom : renderer?.designer;
  const defaultTitle = renderer?.compact ? spec.module_name + " 종합" : "";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitDisabled) return;

    save({
      id: item?.id ?? null, widget_type: type, schema_version: spec.schema_version,
      title: draftTitle.trim() || defaultTitle, enabled: writing || enabled,
      integration_id: connectionId || null, source_id: sourceId || null,
      config, layout: item?.layout || { x: 0, y: 0, w: renderer?.summary ? 4 : spec.size[0], h: renderer?.summary ? 3 : spec.size[1] },
    }, writing && resumed);
  }
  function dismiss() {
    if (writing && !picker.noteText && (quickNote || !picker.bookmark) && (draftTitle.trim() || String(config.text??"").trim())) {
      keepDraft?.({title:draftTitle, text:String(config.text??""),color:config.color});
    }
    close();
  }
  const groups = widgetGroups(catalog, filter);
  const start = type || groups.find(([[key]])=>key.endsWith(".overview"))?.[0][0] || groups[0]?.[0][0];
  function design() {
    const def=catalog[start];
    const ids=Object.keys(def.connections ?? {});
    const title = draftTitle.trim() || (type ? def.name : def.module_name+" 종합");
    const options = type ? config : initialOptions(def.options.properties);
    setSeed({
      id:null,widget_type:start,schema_version:def.schema_version,enabled:true,
      title:item ? (title+" 복사본").slice(0,80): title,
      integration_id:ids.includes(connectionId)?connectionId: !wantsServer && ids.length===1?ids[0]:null,
      source_id:sourceId||null,config:options,
      layout:{x:0,y:0,w:6,h:4},
    });
    dialog.current?.scrollTo(0,0);
  }
  const source=catalog[start]
  const serverIds=Object.keys(source?.connections??{})
  const suggested=serverIds.includes(connectionId)?connectionId:!wantsServer && serverIds.length===1?serverIds[0]:""
  const recommendButton=Custom&&!item&&suggested&&source?.connections&&fields[source.module]?.length>0&&<button type="button" className="secondary-button" onClick={()=>setSeed(recommend(source.module,suggested,catalog,source.connections![suggested]))}>
    {source.module==="prometheus"?"CPU · 메모리 · 디스크 추천 구성 (node_exporter)":source.module_name+" 종합 위젯 추천 구성"}</button>
  const designButton=Custom && start && customizable(start,catalog) &&
    <button type="button" disabled={saving} className="canvas-start" aria-label={tr("커스텀 위젯 만들기")} onClick={design}>
      <PanelsTopLeft size={17}/><span><strong>{tr("커스텀 위젯 만들기")}</strong>
      <small>{item ? "원본을 유지하고 새 카드로 구성" : "항목을 고르고 다른 위젯과 조합"}</small></span>
      <ChevronRight size={15}/>
    </button>;
  const selectedModule = Object.values(catalog).find(def => def.module === filter);
  const matches = textMatcher(query);
  const scopes = [["all","전체"],["saved","내 연결"],["local","기본 위젯"]];
  const reusable = !privateMode && placement ? widgets.filter(w=>w.id && w.enabled && resolve(w.widget_type,catalog[w.widget_type])) : [];
  if(reusable.length)scopes.push(["existing","사용 중"]);
  const existing = !filter && scope==="existing" && !!reusable.length;
  function describe(widget:Instance) {
    const def=catalog[widget.widget_type];
    const tool=widget.widget_type==="personal.app" && apps.find(app=>app.id===widget.config.target_app);
    const server=def?.connections?.[widget.integration_id??""];
    const name=widget.title || (tool && tool.name) || def?.name || widget.widget_type;
    const hint=[server||def?.module_name, (tool && tool.name)||def?.name].filter(part=>part && part!==name).join(" · ");
    return {name,hint};
  }
  const currentWidgets=existing ? reusable.filter(widget=>{
    const def=catalog[widget.widget_type];
    if(category && (!def.connections || serviceGroup(def.module).name!==category))return false;
    const {name,hint}=describe(widget);
    return matches([name,hint,def.module_name,def.name,serviceKeywords(def.module)].join(" "));
  }) : [];
  const categories = new Set(groups.flatMap(([[,def]]) => def.connections ? [serviceGroup(def.module).name] : []));
  const connected = (def:Definition) => !!Object.keys(def.connections ?? {}).length;
  const priority = (def:Definition) => !def.connections ? 0 : connected(def) ? 1 : 2;
  const options = existing ? [] : groups.filter(group => {
    const def = group[0][1];
    if (!filter && (scope==="local" && def.connections || scope==="saved" && !connected(def) ||
      category && (!def.connections || serviceGroup(def.module).name!==category))) return false;
    return matches([def.module_name, serviceKeywords(def.module), ...Object.values(def.connections??{}),
      ...group.flatMap(([key,d])=>[d.name,resolve(key,d)?.description])].join(" "));
  });
  if (!filter) options.sort(([[,a]],[[,b]]) => priority(a)-priority(b) || serviceRank(a.module)-serviceRank(b.module));
  const perPage=24;
  const pageCount=filter ? 1 : Math.max(1,Math.ceil(options.length/perPage));
  const page=Math.min(pageIndex,pageCount-1);
  const visible=filter ? options : options.slice(page*perPage,(page+1)*perPage);
  const provider = spec && services[spec.module] ? spec.module : undefined;
  const inUse=!privateMode && !item && suggested && !seed && !adding && !!(spec?.connections || selectedModule?.connections)
    ? widgets.filter(widget=>widget.id && widget.integration_id===suggested && widget.enabled) : [];
  function reuseRow(widget:Instance) {
    if(!widget.id || !placement)return null;
    const id=widget.id, {name,hint}=describe(widget);
    const placed=placement.tiles.includes("widget-"+id);
    return <div key={id} role="group" aria-label={name}>
      <strong>{name}{hint && <small>{hint}</small>}</strong>
      <button type="button" disabled={saving} onClick={()=>placement.reuse(id,false)}>{tr("위젯에서 보기")}</button>
      <button type="button" disabled={saving||!placement.loaded} onClick={()=>placement.reuse(id,true)}>
        {tr(placed?"북마크 열기":"북마크에 배치")}
      </button>
    </div>;
  }
  const catalogOpen=!spec&&!seed;
  const {search,results,remember,navigate}=useCatalogNavigation(catalogOpen,filter,query,category,scope,page);
  const toDirectory=back ?? (()=>{setFilter("");setQuery("");setConnectionId("");});
  const matchMain=textMatcher(searches.main);
  function matchMetric(group:[string,Definition][]) {
    if(!searches.main.trim() || !group.length || matchMain(group[0][1].module_name))return;
    // Prefer a direct metric name over an overview that also lists that metric.
    return group.find(([,d])=>matchMain(d.module_name+" "+d.name))
      ?? group.find(([id,d])=>matchMain([d.module_name,d.name,resolve(id,d)?.description].join(" ")));
  }
  const highlighted=filter ? matchMetric(groups.flat())?.[0] : undefined;
  const canPlace=placement && !item && !writing && !adding && (spec || filter || seed);
  const waitingForGrid=picker.bookmark && placement && !placement.loaded && !item;
  const title = picker.copy ? "위젯 복제" : item ? "위젯 설정" : picker.bookmark && !quickNote ? "북마크에 추가" : writing ? "메모 작성" : "위젯 추가";
  const submitDisabled = saving || waitingForGrid || (spec && Object.entries(spec.options.properties).some(([key, field]) =>
    field.type === "string" && field.minLength && !String(config[key] ?? "").trim())) ||
    (spec?.connections && !Object.hasOwn(spec.connections, connectionId)) ||
    (spec?.sources && !Object.keys(spec.sources).length);
  return <Dialog ref={dialog} blocked={saving} className={"editor-dialog widget-editor" + (Designer ? " canvas-editor" : !spec ? " catalog-dialog" : type==="personal.note" ? " note-editor" : "")}
    aria-label={tr(title)} onCancel={dismiss}
    onKeyDown={event=>{if(catalogOpen && (event.target as Element).closest("dialog")===event.currentTarget)
      navigate(event,()=>setQuery(""),toDirectory);}}>
    <div className="card-heading">
      <div><small>{seed ? (catalog[seed.widget_type]?.module_name||"연결 확인")+" · 새 카드" : picker.bookmark ? tr("북마크")+" · " + tr(spec?.module_name || "서비스 연동") : tr(spec?.module_name ?? "내 대시보드")}</small>
        <h2>{(seed?.widget_type || type) === "hub.view" ? "내 앱과 검색 결과" : seed ? "커스텀 위젯 만들기" : Designer && item ? "커스텀 위젯 편집" : adding ? services[adding].name + " 연결" : tr(writing ? title : spec?.name ?? (selectedModule?.module_name || title))}</h2></div>
      <button type="button" className="icon-button" aria-label={tr("닫기")} disabled={saving} onClick={dismiss}><X size={18}/></button>
    </div>
    {canPlace && <div className="widget-destination">
      <label>
        <input type="checkbox" checked={!!picker.bookmark} disabled={saving} onChange={e=>placement.change(e.target.checked)}/>
        <span>{tr("북마크에도 표시")}</span>
      </label>
      <small>{tr(picker.bookmark?"위젯 탭과 북마크 오른쪽에 추가됩니다.":"위젯 탭에만 추가됩니다.")}</small>
      {waitingForGrid && (placement.retry?
        <button className="secondary-button" onClick={placement.retry}>{tr("배치 다시 불러오기")}</button>:
        <small role="status">{tr("배치를 불러오는 중…")}</small>)}
    </div>}
    {!!inUse.length && placement && <details key={suggested} className="catalog-existing">
      <summary>{tr("이 서버로 만든 위젯")} · {inUse.length}</summary>
      {inUse.map(reuseRow)}
      {!placement.loaded && placement.retry && <button type="button" onClick={placement.retry}>{tr("배치 다시 불러오기")}</button>}
    </details>}
    {!spec && !seed && error && <p role="alert" className="form-error">{error}</p>}
    {seed && Designer ? <Designer seed={seed} item={null} widgets={widgets} catalog={catalog} bookmark={!!picker.bookmark}
        saving={saving||!!waitingForGrid} error={error} save={save} back={()=>setSeed(undefined)}/>
    : !spec ? <>
      {(!filter || groups.length>8) && <div className="catalog-controls">
        <div className="catalog-search"><Search size={17}/>
          <input ref={search} type="search" autoComplete="off" aria-label={tr("위젯 검색")} placeholder={tr("서비스, 서버 또는 위젯 검색")} value={query} onChange={event => setQuery(event.target.value)}/>
          {query && <button type="button" aria-label={tr("검색어 지우기")} onClick={()=>{setQuery("");search.current?.focus();}}><X size={16}/></button>}
        </div>
        {!filter && <select aria-label={tr("위젯 분야")} value={category}
          onChange={event => {setPageIndex(0);setCategory(event.target.value);if(scope==="local")setScope("all");}}>
          <option value="">{tr("모든 분야")}</option>
          {[...serviceGroups.map(group=>group.name),"기타"].filter(name=>categories.has(name)).map(name=>
            <option key={name} value={name}>{tr(name)}</option>)}
        </select>}
      </div>}
      {!filter && <div className="catalog-scopes" role="group" aria-label={tr("위젯 필터")}>
        {scopes.map(([id,label])=><button key={id} aria-pressed={id===scope}
          onClick={()=>{setPageIndex(0);setScope(id);if(id==="local"||id==="existing")setCategory("");}}>{tr(label)}</button>)}
        <span role="status">{existing?currentWidgets.length:options.length}{tr("개")}</span>
      </div>}
      {filter && <div className="inline-actions catalog-back">
        <button className="secondary-button" onClick={toDirectory}>
          <ArrowLeft size={15}/>전체 목록 보기
        </button>
        {selectedModule?.connections && !services[filter] &&
          <a className="secondary-button" href={appUrl("admin/?section=" + filter)}>{tr("연결 관리")}</a>}
      </div>}
      {filter && selectedModule?.connections && (serverIds.length>1 || wantsServer) &&
        <label className="catalog-server">{tr("사용할 서버")}
          <select value={suggested} onChange={e=>setConnectionId(e.target.value)}>
            <option value="">{tr("선택하세요")}</option>
            {serverIds.map(id=><option key={id} value={id}>{source.connections?.[id]}</option>)}
          </select>
          {wantsServer && !suggested && <small role="status">{tr("요청한 연결을 사용할 수 없습니다. 다른 서버를 선택하세요.")}</small>}
        </label>}
      <div className="widget-catalog" ref={results} data-detail={!!filter}>
        {existing && placement && <>
          {!placement.loaded && placement.retry && <button type="button" className="secondary-button" onClick={placement.retry}>{tr("배치 다시 불러오기")}</button>}
          {!!currentWidgets.length && <div className="catalog-existing">{currentWidgets.map(reuseRow)}</div>}
        </>}
        {visible.map(group => {
          const [key, def] = group[0];
          const service = !filter && def.connections;
          const description = !service && resolve(key, def)?.description;
          const Icon = widgetIcon(key, def, group.length > 1);
          const servers = Object.keys(def.connections ?? {}).length;
          const metric=service && matchMetric(group)?.[1].name;
          return <button key={key} data-choice={key} data-match={key===highlighted}
            className={resolve(key,def)?.designer ? "canvas-choice" : ""} aria-label={description ? def.name : undefined} onClick={() => {
            remember(key);
            if (group.length > 1) {
              setFilter(def.module);
              return;
            }
            setDraftTitle("");
            setEnabled(true);
            setSourceId("");
            setConfig(initialOptions(def.options.properties));
            setType(key);
            const choices = Object.keys(def.connections ?? {});
            setConnectionId(choices.includes(connectionId) ? connectionId : !wantsServer && choices.length === 1 ? choices[0] : "");
          }}>
            <Icon size={19}/>
            {service ? <span className="service-choice">
              <strong>{def.module_name}</strong>
              <small>{servers ? "서버 " + servers + "개" : "연결 추가"} · {metric || (group.length > 1 ? "위젯 " + group.length + "개" : def.name)}</small>
            </span> : description ? <span className="service-choice"><strong>{def.name}</strong><small>{description}</small></span>
              : <span>{!filter && <small>{def.module_name}</small>}{def.name}</span>}
            <ChevronRight size={16}/>
          </button>;
        })}
        {!options.length && !currentWidgets.length && <div className="catalog-empty">
          {tr(scope==="saved"&&!query&&!category?"등록된 서버가 없습니다.":"일치하는 위젯이 없습니다.")}
          <button className="secondary-button" onClick={()=>{setCategory("");setScope("all");setQuery("");}}>{tr("필터 초기화")}</button>
        </div>}
      </div>
      {filter && selectedModule?.connections && designButton}{filter && recommendButton}
      <PageSelector name={tr("위젯 페이지")} page={page} total={pageCount} jump={setPageIndex}
        preview={p=>({start:p*perPage,count:options.length,
          labels:options.slice(p*perPage,(p+1)*perPage).map(([[,def]])=>def.connections ? def.module_name : def.name)})}/>
    </> : Designer ? <Designer item={item} widgets={widgets} catalog={catalog} bookmark={!!picker.bookmark}
        saving={saving||!!waitingForGrid} error={error} save={save} remove={item?.id && !picker.bookmark ? () => remove(item) : undefined}
        back={item ? close : picker.type ? back ?? close : () => setType("")}/>
    : <>
      {adding && <ConnectionForm provider={adding} inline cancel={() => setAdding(undefined)}
        done={server => { setConnectionId(server.id); setAdding(undefined); }}/>}
      <form className="settings-form" style={adding ? {display:"none"} : undefined} onSubmit={submit} aria-busy={saving}>
        <fieldset className="widget-draft" disabled={saving}>
        {type!=="personal.note" && designButton}
        {picker.bookmark && !canPlace && !quickNote && <small>{item ? "위젯 탭에도 같은 설정이 반영됩니다." : "위젯 탭에 저장하고 북마크 오른쪽에 배치합니다."}</small>}
        <label>{tr(writing ? "메모 제목 (선택)" : "위젯 제목")}<input name="title" value={draftTitle} onChange={e=>setDraftTitle(e.target.value)} placeholder={type==="personal.app" ? apps.find(tool=>tool.id===config.target_app)?.name : defaultTitle || tr(spec.name)} maxLength={80}/></label>
        {spec.connections && <div className="connection-select">
          <label>{tr("연동 서버")}<select name="integration" required value={connectionId} onChange={event => setConnectionId(event.target.value)}>
            <option value="" disabled>{tr("선택하세요")}</option>
            {Object.entries(spec.connections).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select></label>
          {provider ? <button type="button" className="secondary-button" onClick={() => setAdding(provider)}><CirclePlus size={15}/>{tr("서버 연결")}</button>
            : <a className="secondary-button" href={appUrl("admin/?section=" + spec.module)}>{tr("연결 관리")}</a>}
        </div>}
        {recommendButton}
        {spec.sources && <label>{tr("데이터 소스")}<select name="source" required value={sourceId} onChange={e=>setSourceId(e.target.value)}>
          <option value="" disabled>{tr("선택하세요")}</option>
          {Object.entries(spec.sources).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>{!Object.keys(spec.sources).length && <small>설정에서 데이터 소스를 먼저 등록하세요.</small>}</label>}
        <div className="widget-fields">
          {Object.entries(spec.options.properties).map(([name, field]) => {
            if (name === "summary_fields" || (name === "refresh_interval" && renderer?.local)) return null;
            if(type==="personal.note" && name==="text" && field.type==="string")return <div key={name}>
              <NoteField value={String(config.text??"")} limit={field.maxLength??2000}
                change={text=>setConfig({...config,text})}
                draft={writing&&!draftTitle&&!config.text&&(quickNote||!picker.bookmark)&&!privateMode ? noteDraft : undefined}
                restore={()=>{if(noteDraft){setResumed(true);setDraftTitle(noteDraft.title);setConfig({...config,text:noteDraft.text,color:noteDraft.color??config.color});dialog.current?.querySelector("textarea")?.focus();}}}
                discard={()=>keepDraft?.()}/>
            </div>;
            const Custom = renderer?.fieldEditors?.[name];
            const props = { field, value: config[name], change: (next: unknown) => setConfig({ ...config, [name]: next }) };
            return <div key={name} className={field.type === "integer" || (field.type === "string" && field.enum) ? "short-field" : ""}>
              {Custom ? <Custom {...props} connectionId={connectionId} widgets={widgets}/> : <Option name={name} {...props}/>}
            </div>;
          })}
        </div>
        {renderer?.summary && !writing && <SummaryOptions summary={renderer.summary} config={config}
          onChange={summary_fields => setConfig({...config,summary_fields})}/>}
        {!writing && <label className="checkbox-label"><input type="checkbox" name="enabled" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>{tr("위젯 활성화")}</label>}
        {type==="personal.note" && <div className="note-options">
          {quickNote && placement && <label className="checkbox-label">
            <input type="checkbox" checked={!!picker.bookmark} disabled={saving}
              onChange={e=>placement.change(e.target.checked)}/>{tr("북마크에도 표시")}
          </label>}
          {designButton}
          {quickNote && waitingForGrid && (placement?.retry
            ? <button type="button" className="secondary-button" onClick={placement.retry}>{tr("배치 다시 불러오기")}</button>
            : <small role="status">{tr("배치를 불러오는 중…")}</small>)}
        </div>}
        {item?.id&&<ChangeImpact id={item.id}/>}
        </fieldset>
        {error && !saving && <p ref={saveError} className="form-error" role="alert">{error}</p>}
        <div className="inline-actions widget-editor-actions">
          {item && picker.bookmark ? <button type="button" className="secondary-button" disabled={saving} onClick={close}>{tr("취소")}</button>
            : item?.id ? <button type="button" className="secondary-button danger" disabled={saving} onClick={() => remove(item)}><Trash2 size={15}/>{tr("위젯 삭제")}</button>
            : <button type="button" className="secondary-button" disabled={saving} onClick={picker.type ? back ?? dismiss : () => setType("")}>{tr(picker.type && !back ? "취소" : "목록")}</button>}
          <button type="submit" className="primary-button" disabled={!!submitDisabled} aria-live="polite">
            {tr(saving ? "저장 중…" : picker.copy ? "복사본 추가" : item ? "설정 저장" : writing ? "메모 저장" : title)}
          </button>
        </div>
      </form>
    </>}
  </Dialog>;
}
