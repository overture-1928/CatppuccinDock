import {tr} from "../../shared/lib/locale.js";
import { Tag, Plus, X, ChevronDown } from "lucide-react";
import { useFormState, useChange } from "../../shared/core/forms";
import { annotationOf, typedTags, reconcileAnnotation, tagOptions } from "./bookmarkAnnotations";

type Annotation = { tags: string[]; note: string };
type Extra = { tags?: Record<string, string[]>; notes?: Record<string, string> };

export function useBookmarkAnnotations(id: string | undefined, extra: Extra, ready: boolean,citation = "") {
  const state = useFormState(() => {
    const base: Annotation = annotationOf(extra, id);
    return {
      base,
      tags: [...base.tags],
      note: citation || base.note,
      input: "",
      suggested: [] as string[],
      open: !!citation,
      conflict: null as Annotation | null,
    };
  });
  useChange([ready], () => {
    if (ready && id && !state.open) reset(annotationOf(extra, id));
  });

  function reset(current: Annotation, draft = current) {
    state.base = current;
    state.tags = [...draft.tags];
    state.note = draft.note;
    state.conflict = null;
    state.suggested = [];
    state.input = "";
  }
  function suggest(tags: string[]) {
    state.suggested = tags.filter((tag) => !state.tags.includes(tag));
    state.open = true;
  }
  const tags = [...new Set([...state.tags, ...state.suggested])];
  const mine = { tags: [...new Set([...tags, ...typedTags(state.input)])], note: state.note.trim() };
  const validation = mine.tags.some((tag) => Array.from(tag).length > 30)
    ? "태그 하나당 30자까지 입력할 수 있습니다."
    : mine.tags.length > Math.max(20, state.base.tags.length)
      ? "태그는 20개까지 추가할 수 있습니다."
      : "";
  const invalid = !!validation;
  const changed = JSON.stringify(mine) !== JSON.stringify(state.base);
  const change = changed ? { before: state.base, after: mine } : undefined;
  function add(items: string[]) {
    state.tags = [...new Set([...state.tags, ...items])];
    state.input = "";
  }
  return { state, change, mine, tags, invalid, validation, extra, reset, suggest, add };
}

type Props = { model: ReturnType<typeof useBookmarkAnnotations>; disabled: boolean };

export function BookmarkAnnotations({ model, disabled }: Props) {
  const { state, tags, mine, extra, invalid, reset, add } = model;
  const latest = state.conflict;
  const options = state.open ? tagOptions(extra.tags, tags, state.input) : [];
  const merged = (choice: string) => reconcileAnnotation(state.base, mine, latest, choice) as Annotation;
  const apply = (choice: string) => {
    if (latest) reset(latest, merged(choice));
  };
  const count = mine.tags.length;
  return (
    <section className="quick-annotation">
      <button
        type="button"
        className="quick-annotation-toggle"
        disabled={disabled}
        aria-expanded={state.open}
        onClick={() => {
          state.open = !state.open;
        }}
      >
        <Tag size={14} />
        태그·메모
        <small>
          {[count ? "태그 " + count + "개" : "", mine.note ? "메모 있음" : ""].filter(Boolean).join(" · ") ||
            "선택"}
        </small>
        <ChevronDown size={14} />
      </button>
      {state.open && (
        <div className="quick-annotation-content">
          <label htmlFor="quick-tags">{tr("태그")}</label>
          {!!tags.length && (
            <div className="quick-tags">
              {tags.map((tag) => (
                <button
                  type="button"
                  key={tag}
                  aria-label={tag + " 태그 제거"}
                  disabled={disabled}
                  onClick={() => {
                    state.tags = state.tags.filter((t) => t !== tag);
                    state.suggested = state.suggested.filter((t) => t !== tag);
                  }}
                >
                  {tag}
                  <X size={12} />
                </button>
              ))}
            </div>
          )}
          <div className="quick-add-url">
            <input
              id="quick-tags"
              type="text"
              placeholder="쉼표로 구분하거나 Enter"
              autoComplete="off"
              value={state.input}
              disabled={disabled}
              onChange={(e) => {
                state.input = e.target.value;
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                e.preventDefault();
                if (!invalid) add(typedTags(state.input));
              }}
            />
            <button
              type="button"
              className="icon-button"
              aria-label="태그 추가"
              disabled={disabled || invalid || !state.input.trim()}
              onClick={() => add(typedTags(state.input))}
            >
              <Plus size={15} />
            </button>
          </div>
          {invalid && <small role="alert">{model.validation}</small>}
          {!!options.length && (
            <div className="quick-tags quick-tag-options">
              {options.map((tag) => (
                <button type="button" disabled={disabled} key={tag} onClick={() => add([tag])}>
                  <Plus size={12} />
                  {tag}
                </button>
              ))}
            </div>
          )}
          <label>
            {tr("관련 메모")}
            <textarea
              rows={3}
              maxLength={2000}
              value={state.note}
              disabled={disabled}
              onChange={(e) => {
                state.note = e.target.value;
              }}
              placeholder="이 링크를 저장한 이유나 필요한 내용을 남겨 보세요."
            />
          </label>
          {latest && (
            <div className="quick-matches" role="alert">
              <strong>다른 화면에 저장된 내용</strong>
              <span>{latest.tags.join(", ") || "태그 없음"}</span>
              <span className="quick-other-note">{latest.note || "메모 없음"}</span>
              <div>
                <button type="button" onClick={() => apply("current")}>
                  최신 내용 사용
                </button>
                <button type="button" onClick={() => apply("mine")}>
                  내 변경 유지
                </button>
                <button
                  type="button"
                  disabled={merged("merge").note.length > 2000}
                  onClick={() => apply("merge")}
                >
                  두 내용 합치기
                </button>
              </div>
              <small>양쪽에서 바꾼 항목에만 적용됩니다. 확인한 뒤 변경 저장을 누르세요.</small>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
