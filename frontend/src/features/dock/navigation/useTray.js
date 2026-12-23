import { useState } from "react";
import { address } from "../../bookmarks/sites/sites";
import "../../workspace/horizon.css";

export function transferRows(transfer) {
  const files = Array.from(transfer.files || []);
  if (files.length) return files.map((file) => ({ title: file.name, file }));
  const internal = transfer.getData("application/x-dock-item");
  if (internal) {
    try {
      const { title, body, url } = JSON.parse(internal);
      if (typeof title === "string" && title.trim())
        return [
          {
            title,
            body: typeof body === "string" ? body : "",
            url: typeof url === "string" && address(url) ? url : "",
          },
        ];
    } catch {
      return [];
    }
  }
  const urls = transfer
    .getData("text/uri-list")
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter((v) => address(v));
  if (urls.length) return urls.map((url) => ({ url, title: address(url).hostname }));
  const text = transfer.getData("text/plain").trim();
  return text
    ? address(text)
      ? [{ url: text, title: address(text).hostname }]
      : [{ title: text.slice(0, 60), body: text }]
    : [];
}

const empty = { jobs: [], links: [], widgets: [], basket: [], layer: null };
export function useTray(owner) {
  const [state, update] = useState({ ...empty, owner });
  const current = state.owner === owner ? state : empty;
  function change(fn) {
    update((old) => ({ ...fn(old.owner === owner ? old : empty), owner }));
  }
  function open(layer) {
    change((old) => ({ ...old, layer }));
  }
  function add(rows) {
    change((old) => ({ ...old, basket: [...new Set([...old.basket, ...rows])] }));
  }
  function select(links) {
    change((old) => ({ ...old, links, widgets: [], layer: null }));
  }
  function toggle(kind, id) {
    change((old) => ({
      ...old,
      links: [],
      widgets: [],
      [kind]: old[kind].includes(id) ? old[kind].filter((v) => v !== id) : [...old[kind], id],
    }));
  }
  return {
    ...current,
    locate: focus=>change(old=>({...old,focus})),
    guide: coach=>change(old=>({...old,coach})),
    branches: count=>change(old=>({...old,count})),
    read:article=>change(old=>({...old,article})),
    resume:({widgets,links,pinned,article})=>change(old=>({...old,widgets,links,pinned,article,layer:null})),
    clearJobs: () => change((old) => ({ ...old, jobs: old.jobs.filter((x) => x.status === "진행 중") })),
    track: async (name, fn, target = {}) => {
      const id = crypto.getRandomValues(new Uint32Array(2)).join("");
      const update = (patch) =>
        change((old) => ({ ...old, jobs: old.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) }));
      change((old) => ({
        ...old,
        jobs: [{ id, name, target, status: "진행 중" }, ...old.jobs.slice(0, 24)],
      }));
      try {
        const result = await fn((detail) => update({ detail }));
        update({ status: "완료" });
        return result;
      } catch (error) {
        update({ status: "오류", detail: error.message });
        throw error;
      }
    },
    pin: (widget) => change((old) => ({ ...old, pinned: widget })),
    compare: (pair) => change((old) => ({ ...old, pair })),
    toggle,
    select,
    add,
    open,
    close: () => open(null),
    remove: (item) => change((old) => ({ ...old, basket: old.basket.filter((v) => v !== item) })),
    clear: () => change((old) => ({ ...old, basket: [], layer: null })),
  };
}
