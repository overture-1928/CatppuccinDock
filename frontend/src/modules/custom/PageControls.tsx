import {tr} from "../../shared/lib/locale.js";
import { useState } from "react";
import { Pencil, Plus, Merge } from "lucide-react";
import { moveToPage, pageOf } from "./pages";
import type { Block } from "./model";

type Props = { blocks: Block[]; selected: number; apply: (blocks: Block[]) => void };

export function PageControls({ blocks, selected, apply }: Props) {
  const [mode, setMode] = useState<"" | "create" | "rename" | "merge">("");
  const [value, setValue] = useState("");
  const block = blocks[selected];
  const current = pageOf(block);
  const pages = Array.from(new Set(blocks.map(pageOf)));
  const others = pages.filter((v) => v !== current);
  const missing = block.jump && !others.includes(block.jump);
  const count = blocks.filter((b) => pageOf(b) === current).length;
  const name = mode === "merge" ? value : value.trim();
  const duplicate = mode !== "merge" && name !== current && pages.includes(name);
  const disabled = !name || duplicate || name === current || (mode === "merge" && !others.includes(name));
  function move(to: string, all: boolean) {
    apply(moveToPage(blocks, selected, to, all));
    setMode("");
  }
  function submit() {
    if (!disabled) move(name, mode !== "create");
  }
  return (
    <div className="canvas-pages">
      <label>
        이 항목의 탭
        <select value={current} onChange={(e) => move(e.target.value, false)}>
          {pages.map((page) => (
            <option key={page} value={page}>
              {page} · {blocks.filter((b) => pageOf(b) === page).length}{tr("개")}
            </option>
          ))}
        </select>
      </label>
      <div className="canvas-page-actions">
        <button
          type="button"
          aria-pressed={mode === "create"}
          onClick={() => {
            setMode("create");
            setValue("");
          }}
        >
          <Plus size={12} />새 탭
        </button>
        <button
          type="button"
          aria-pressed={mode === "rename"}
          onClick={() => {
            setMode("rename");
            setValue(current);
          }}
        >
          <Pencil size={12} />
          이름 변경
        </button>
        {others.length > 0 && (
          <button
            type="button"
            aria-pressed={mode === "merge"}
            onClick={() => {
              setMode("merge");
              setValue(others[0]);
            }}
          >
            <Merge size={12} />탭 합치기
          </button>
        )}
      </div>
      {mode && (
        <section className="canvas-page-edit">
          {mode === "merge" ? (
            <label>
              합칠 대상 탭
              <select value={value} onChange={(e) => setValue(e.target.value)}>
                {others.map((page) => (
                  <option key={page}>{page}</option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              {mode === "create" ? "새 탭 이름" : "변경할 탭 이름"}
              <input
                autoFocus
                maxLength={32}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submit();
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setMode("");
                  }
                }}
              />
            </label>
          )}
          <small>
            {duplicate
              ? "이미 있는 이름입니다. 기존 탭을 선택하세요."
              : mode === "create"
                ? "선택한 항목만 새 탭으로 옮깁니다."
                : "‘" + current + "’의 항목 " + count + "개와 이 탭으로 연결된 이동 버튼을 함께 바꿉니다."}
          </small>
          <div className="canvas-page-actions">
            <button type="button" onClick={() => setMode("")}>
              {tr("취소")}
            </button>
            <button type="button" className="canvas-apply-tab" disabled={disabled} onClick={submit}>
              {mode === "create" ? "탭 만들기" : mode === "rename" ? "이름 적용" : "합치기 적용"}
            </button>
          </div>
        </section>
      )}
      {(others.length > 0 || block.jump) && (
        <label>
          이동할 탭
          <select
            value={block.jump || ""}
            onChange={(e) =>
              apply(blocks.map((b, i) => (i === selected ? { ...b, jump: e.target.value } : b)))
            }
          >
            <option value="">이동 버튼 없음</option>
            {missing && (
              <option disabled value={block.jump}>
                {block.jump} · 사용 불가
              </option>
            )}
            {others.map((page) => (
              <option key={page}>{page}</option>
            ))}
          </select>
          {missing && (
            <small role="alert">이동할 수 없는 탭입니다. 새 대상을 선택하거나 이동 버튼을 해제하세요.</small>
          )}
        </label>
      )}
    </div>
  );
}
