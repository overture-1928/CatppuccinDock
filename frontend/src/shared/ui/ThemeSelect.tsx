import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { usePicker, usePickerPanel, type Picker } from "../hooks/usePicker";
import { tr } from "../lib/locale.js";
import { textMatcher } from "../lib/textMatcher.js";

type Value = string | number | boolean | null;
type SelectProps<T> = {
  label: string;
  value: T | undefined;
  options: { value: T; label: string; disabled?: boolean }[];
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  name?: string;
  id?: string;
  onValueChange: (value: T) => void;
  onChange?: (value: T) => void;
};

const searchAt = 12;
export default function ThemeSelect<T extends Value>(props: SelectProps<T>) {
  const picker = usePicker();
  const { options, value, label } = props;
  const selected = options.findIndex(item => item.value === value);
  const disabled = props.disabled || !options.length;
  const [cursor, highlight] = useState(-1);
  const [query, search] = useState("");
  const typed = useRef({ prefix: "", at: 0 });
  const searchable = options.length >= searchAt;
  const filter = textMatcher(searchable ? query : "");
  const matches = picker.open ? options.flatMap((item, i) => !query || !searchable || filter(item.label) ? [i] : []) : [];
  const enabled = matches.filter(i => !options[i].disabled);
  const active = enabled.includes(cursor) ? cursor : enabled[0] ?? -1;
  const descendant = active < 0 ? undefined : picker.id + "-option-" + active;
  const { close } = picker;
  useLayoutEffect(() => {
    if (disabled) close(false);
  }, [disabled, close]);

  function reveal(input = "") {
    if (disabled) return;
    highlight(input ? -1 : selected);
    search(input);
    picker.setOpen(true);
  }
  function choose(index: number) {
    const option = options[index];
    if (disabled || !option || option.disabled) return;
    props.onValueChange(option.value);
    props.onChange?.(option.value);
    close(true);
  }
  function keydown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) return;
    const input = event.target instanceof HTMLInputElement;
    const key = event.key;
    if (key === "Tab") {
      if (picker.open) close(input);
      return;
    }
    if (key === "Escape" && picker.open) {
      if (query) { search(""); highlight(selected); }
      else close(true);
    } else if (key === "Enter" || (!input && key === " ")) {
      if (picker.open) choose(active);
      else reveal();
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      if (!picker.open) reveal();
      else if (enabled.length) {
        const next = enabled.indexOf(active) + (key === "ArrowDown" ? 1 : -1);
        highlight(enabled[(next + enabled.length) % enabled.length]);
      }
    } else if (picker.open && (key === "PageUp" || key === "PageDown")) {
      const list=event.currentTarget.querySelector<HTMLElement>(".theme-select-options");
      const row=list?.querySelector<HTMLElement>(".highlighted");
      if (list && row && enabled.length) {
        const step=Math.max(1,Math.floor(list.clientHeight / Math.max(1,row.offsetHeight))-1);
        const next=enabled.indexOf(active)+(key==="PageUp"?-step:step);
        highlight(enabled[Math.max(0,Math.min(next,enabled.length-1))]);
      }
    } else if (picker.open && !input && (key === "Home" || key === "End")) {
      highlight(enabled[key === "Home" ? 0 : enabled.length - 1] ?? -1);
    } else if (key.length === 1 && !input) {
      if (searchable) reveal((picker.open ? query : "") + key);
      else {
        const now = performance.now();
        const prefix = (now - typed.current.at < 600 ? typed.current.prefix : "") + key.toLocaleLowerCase();
        typed.current = { prefix, at: now };
        const i = options.findIndex(option => !option.disabled && option.label.toLocaleLowerCase().startsWith(prefix));
        if (i < 0) return;
        if (!picker.open) reveal();
        highlight(i);
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  const caption = options[selected]?.label || props.placeholder || tr("선택해 주세요");
  return (
    <span className="theme-select" onKeyDown={keydown}>
      {props.name && <input type="hidden" name={props.name} value={String(value ?? "")} />}
      <button id={props.id} ref={picker.button} type="button" role="combobox" title={caption}
        disabled={disabled} aria-label={label} aria-expanded={picker.open} aria-required={props.required}
        aria-controls={picker.open ? picker.id : undefined} aria-activedescendant={descendant}
        aria-haspopup="listbox" className={"theme-select-trigger" + (picker.open ? " expanded" : "")}
        onClick={() => picker.open ? close(true) : reveal()}>
        <span>{caption}</span><ChevronDown size={16} />
      </button>
      {picker.open && <Choices picker={picker} label={label} searchable={searchable}
        query={query} change={text => { search(text); highlight(text ? -1 : selected); }}
        descendant={descendant} count={matches.length}>
        {matches.map(index => {
          const option = options[index];
          return <button id={picker.id + "-option-" + index} key={index} type="button" role="option" tabIndex={-1}
            aria-selected={index === selected} aria-disabled={option.disabled || undefined} disabled={option.disabled}
            className={"theme-select-option" + (index === active ? " highlighted" : "") + (index === selected ? " selected" : "")}
            onPointerMove={e => { if (e.pointerType === "mouse" && !option.disabled) highlight(index); }}
            onClick={e => { e.stopPropagation(); choose(index); }}>
            <span>{option.label}</span>{index === selected && <Check size={15}/>}
          </button>;
        })}
      </Choices>}
    </span>
  );
}

// Keep the popover inside the parent widget's focus and outside-click boundary.
function Choices({ picker, label, searchable, query, change, descendant, children, count }: {
  picker: Picker; label: string; searchable: boolean; query: string; change: (value: string) => void;
  descendant?: string; children: React.ReactNode; count: number;
}) {
  const panel = usePickerPanel<HTMLSpanElement>(picker, picker.button, searchable ? 195 : 115);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!matchMedia("(pointer: coarse)").matches) input.current?.focus({preventScroll:true});
  }, []);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const option = el.querySelector<HTMLElement>(".highlighted");
    if (!option) { el.scrollTop = 0; return; }
    const row = option.getBoundingClientRect(), box = el.getBoundingClientRect();
    if (row.top < box.top) el.scrollTop += row.top - box.top;
    else if (row.bottom > box.bottom) el.scrollTop += row.bottom - box.bottom;
  }, [descendant, query]);
  return <span className="theme-select-menu" ref={panel} popover="manual" data-searchable={searchable}
    onMouseDown={e => { if (e.target !== input.current) e.preventDefault(); }}>
    {searchable && <span className="theme-select-find">
      <Search size={14}/>
      <input ref={input} type="search" value={query} autoComplete="off" maxLength={100}
        placeholder={tr("항목 검색")} aria-label={label + " " + tr("항목 검색")}
        aria-controls={picker.id} aria-activedescendant={descendant}
        onChange={e => change(e.currentTarget.value)}/>
      <small role="status">{count}</small>
      {query && <button type="button" tabIndex={-1} aria-label={tr("검색어 지우기")}
        onClick={() => { change(""); input.current?.focus({preventScroll:true}); }}><X size={14}/></button>}
    </span>}
    <span className="theme-select-options" id={picker.id} role="listbox" aria-label={label} ref={list}>
      {children}
      {!count && <span className="theme-select-empty">{tr("검색 결과가 없습니다.")}</span>}
    </span>
  </span>;
}
