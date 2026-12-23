import { createContext, useContext, useState } from "react";
import { draftKey as key, clearDrafts } from "../../../shared/lib/draftStorage.js";
import { decodeDrafts, insertDraft } from "./draftStore.js";

const DraftContext = createContext(null);
export const useDrafts = () => useContext(DraftContext);

function read(owner) {
  try { return decodeDrafts(sessionStorage.getItem(key), owner); }
  catch { return []; }
}

export function DraftProvider({ owner, children }) {
  const [items, setItems] = useState(() => read(owner));
  function update(previous, next) {
    const list = next ? insertDraft(items, next) : items.filter(d => d.editorId !== previous.editorId);
    if (previous?.pinned || next?.pinned) {
      const saved = list.filter(item => item.pinned);
      try {
        if (saved.length) sessionStorage.setItem(key, JSON.stringify({ owner, items: saved }));
        else sessionStorage.removeItem(key);
      } catch {
        // Leave the previous copy intact when a pin/update runs out of space.
        if (next?.pinned) throw Error("탭 저장 공간을 사용할 수 없어요. 입력 내용은 화면에 남아 있습니다.");
        clearDrafts();
        setItems(list.map(item => ({ ...item, pinned: false })));
        throw Error("탭 저장 공간에 문제가 있어 초안을 메모리에만 유지합니다.");
      }
    }
    setItems(list);
  }
  function cycle(item) {
    setItems(list => [...list.filter(d => d !== item), item]);
  }
  return <DraftContext.Provider value={{ items, update, cycle }}>{children}</DraftContext.Provider>;
}
