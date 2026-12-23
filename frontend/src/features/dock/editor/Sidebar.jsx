import { useLayoutEffect, useState } from "react";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { useCenter } from "../center/useHub";
import { useBook } from "../../apps/collections/book";
export function SideBridge() {
  const h = useCenter();
  useLayoutEffect(() => {
    if (!h.wave.data?.sidebar || !h.ready || h.forge.masked || h.shield) return;
    async function sidebar(op, params = {}) {
      if (op !== "read" && params.account !== h.owner) throw Error("account");
      if (["previous", "togglePlayback", "next"].includes(op)) {
        if (!h.music) return false;
        h.music.command(op);
        return true;
      }
      if (op === "music") {
        h.openTool("music");
        return true;
      }
      const path = "hub/wave/notes";
      if (op === "read") {
        const data = await api(path);
        if (window.dockSide !== sidebar && !window.dockSide) throw Error("unavailable");
        return {
          ...data,
          account: h.owner,
          links: h.page.tabs.flatMap((t) =>
            t.categories.flatMap((c) =>
              c.links.map((l) => ({ name: l.name, group: t.name + " / " + c.name, url: l.url })),
            ),
          ),
          song: h.music?.title || "",
          playing: !!h.music?.playing,
        };
      }
      const data = await api(path);
      if (params.revision !== data.revision) throw Error("conflict");
      if (op === "add")
        data.entries.unshift({
          id: crypto.randomUUID(),
          site: params.site,
          note: params.note,
          task: !!params.task,
          done: false,
        });
      else if (op === "toggle")
        data.entries = data.entries.map((t) => (t.id === params.id && t.task ? { ...t, done: !t.done } : t));
      else if (op === "delete") data.entries = data.entries.filter((t) => t.id !== params.id);
      else throw Error("operation");
      await api(path, { method: "PUT", body: JSON.stringify(data) });
      return true;
    }
    window.dockSide = sidebar;
    return () => {
      delete window.dockSide;
    };
  }, [h]);
  return null;
}
export function SiteList({ h }) {
  const { data, save } = useBook(h.owner, h.ready, h.perform, "notes");
  const [term, search] = useState("");
  return (
    <>
      <small>
        독과 같은 브라우저에서 확장 프로그램의 ‘독 사이드바 열기’를 누르세요. 로그인한 독 탭이 열려 있을 때만
        연결됩니다. 사이트별로 직접 저장한 주소와 메모·할 일만 계정에 기록합니다.
      </small>
      <label>
        <input
          type="checkbox"
          checked={h.wave.data.sidebar}
          onChange={() => h.wave.save({ sidebar: !h.wave.data.sidebar })}
        />
        독 사이드바 연결 허용
      </label>
      <a className="hc-link" href={appUrl("api/hub/extension")} download>
        확장 프로그램 내려받기 · 1.5
      </a>
      <label>
        사이트 메모 검색
        <input value={term} onChange={(e) => search(e.target.value)} />
      </label>
      {data?.entries
        .filter((r) => (r.site + " " + r.note).toLowerCase().includes(term.toLowerCase()))
        .map((r) => (
          <div key={r.id} className="wv-bar-sort">
            <span>
              <small>{r.site}</small>
              <br />
              {r.note}
            </span>
            {r.task && (
              <button
                onClick={() =>
                  save({ entries: data.entries.map((t) => (t.id === r.id ? { ...t, done: !t.done } : t)) })
                }
              >
                {r.done ? "다시 열기" : "완료"}
              </button>
            )}
            <button onClick={() => save({ entries: data.entries.filter((t) => t.id !== r.id) })}>삭제</button>
          </div>
        ))}
    </>
  );
}
