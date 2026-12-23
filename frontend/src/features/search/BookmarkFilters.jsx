import {tr} from "../../shared/lib/locale.js";
import { useState } from "react";
import { RotateCcw, BookmarkPlus, Trash2, ChevronDown, ChevronUp } from "lucide-react";
import { defaults, scopesFor } from "../bookmarks/bookmarkFilters";
import { newKey } from "../studio/core";
import "./filters.css";

function Field({ label, value, choices, onChange, empty }) {
  return (
    <select aria-label={label} title={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {empty && <option value="">{empty}</option>}
      {value && !choices.some(([id]) => id === value) && (
        <option value={value}>사용할 수 없는 {label}</option>
      )}
      {choices.map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </select>
  );
}

export function BookmarkFilters({ hub, portal, filters, set, exit, focus, selecting }) {
  const [expanded, expand] = useState(true),
    [name, rename] = useState(""),
    [saving, show] = useState(false),
    [selected, choose] = useState(""),
    [message, note] = useState("");
  const p = hub?.plus,
    presets = p?.prefs.searches || {};
  const { categories, tags, domains } = scopesFor(portal.tabs, filters);
  const reset = (change) => {
    set({ ...filters, ...change });
    choose("");
    note("");
  };
  const enabled = Object.entries(filters).filter(([k, v]) => v !== defaults[k]).length;
  const opts = Object.entries(presets)
    .map(([k, v]) => [k, v.name])
    .sort((a, b) => a[1].localeCompare(b[1], "ko"));
  async function save(remove) {
    const list = { ...presets };
    const id = remove ? selected : newKey();
    if (remove) delete list[id];
    else list[id] = { ...filters, name: name.trim() };
    if (await p.save({ searches: list })) {
      choose(remove ? "" : id);
      rename("");
      show(false);
      note(remove ? "저장한 필터를 삭제했습니다." : "필터를 저장했습니다.");
    } else note("설정을 저장하지 못했습니다. 다른 기기의 변경을 확인하세요.");
  }
  const field = (key, label, choices, empty) => (
    <Field
      label={label}
      choices={choices}
      value={filters[key]}
      empty={empty}
      onChange={(value) =>
        reset({
          [key]: value,
          ...(key === "scope" && value === "untagged" ? { tag: "" } : {}),
          ...(key === "tag" && value && filters.scope === "untagged" ? { scope: "all" } : {}),
          ...(key === "tab" ? { category: "" } : {}),
          ...(["tab", "category"].includes(key) ? { tag: "", domain: "" } : {}),
        })
      }
    />
  );
  return (
    <section className="search-scopes" aria-label={tr("북마크 필터")}>
      <div className="scope-heading">
        <button type="button" onClick={() => expand(!expanded)} aria-expanded={expanded}>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}북마크만 검색
          {enabled ? " · " + enabled : ""}
        </button>
        <button
          type="button"
          title={tr("필터 초기화")}
          aria-label={tr("필터 초기화")}
          onClick={() => {
            reset(defaults);
            focus();
          }}
        >
          <RotateCcw size={14} />
        </button>
        <button type="button" onClick={exit}>
          {selecting ? tr("필터 닫기") : "통합 검색으로"}
        </button>
      </div>
      {expanded && (
        <>
          <div className="scope-fields">
            {field(
              "tab",
              "검색 탭",
              portal.tabs.map((t) => [t.id, t.name]),
              "모든 탭",
            )}
            {field(
              "category",
              "검색 카테고리",
              categories.map((c) => [c.id, c.label]),
              "모든 카테고리",
            )}
            {field("scope", "검색 대상", [
              ["all", "모든 북마크"],
              ["starred", "즐겨찾기"],
              ["recent", "최근 사용"],
              ...(hub?.today?.enabled && !hub.shield && !hub.forge.masked
                ? [["later", tr("나중에 보기")], ["unsaved", tr("아직 담지 않은 북마크")]] : []),
              ["notes", "관련 메모 검색"],
              ["untagged", "태그 없음"],
              ["linked", "연결된 서비스"],
              ["up", "온라인"],
              ["down", "응답 없음"],
              ["unknown", "상태 미확인"],
            ])}
            {field(
              "tag",
              "검색 태그",
              tags.map((s) => [s, "#" + s]),
              "모든 태그",
            )}
            {field(
              "domain",
              "검색 도메인",
              domains.map((s) => [s, s]),
              "모든 도메인",
            )}
            {field("order", "검색 결과 순서", [
              ["rank", "관련도순"],
              ["recent", "최근 사용순"],
              ["name", "이름순"],
            ])}
          </div>
          {p?.ready && (
            <div className="scope-presets">
              {!!opts.length && (
                <Field
                  label="저장한 필터"
                  value={selected}
                  choices={opts}
                  empty="저장한 필터"
                  onChange={(key) => {
                    choose(key);
                    note("");
                    show(false);
                    if (!key) {
                      set({ ...defaults });
                      return;
                    }
                    const values = Object.fromEntries(
                      Object.keys(defaults).map((k) => [k, presets[key][k] ?? defaults[k]]),
                    );
                    set(values);
                    focus();
                  }}
                />
              )}
              {selected && (
                <button
                  type="button"
                  aria-label="저장한 필터 삭제"
                  title="저장한 필터 삭제"
                  disabled={hub.pending}
                  onClick={() => save(true)}
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button type="button" disabled={!enabled || opts.length >= 24} onClick={() => show(!saving)}>
                <BookmarkPlus size={14} /> 필터 저장
              </button>
              {saving && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (name.trim() && !hub.pending && enabled) save(false);
                  }}
                >
                  <input
                    aria-label="필터 이름"
                    placeholder="필터 이름"
                    value={name}
                    maxLength={80}
                    onChange={(e) => rename(e.target.value)}
                  />
                  <button type="submit" disabled={!enabled || !name.trim() || hub.pending}>
                    {tr("조건 저장")}
                  </button>
                </form>
              )}
            </div>
          )}
          <small role="status">
            {message ||
              (opts.length >= 24
                ? "저장된 필터가 24개입니다. 사용하지 않는 필터를 삭제하면 새로 저장할 수 있습니다."
                : "검색어는 기기에서만 처리하고 조건만 계정에 저장합니다.")}
          </small>
        </>
      )}
    </section>
  );
}
