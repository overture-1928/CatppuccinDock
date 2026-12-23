import {tr} from "../../../shared/lib/locale.js";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { Picker } from "../appearance/Customize";
import { appName } from "../center/Bridge";
import { knowledgeIndex } from "./connections";

const sourceFields = {
  wiki: ["section", "body"],
  meetings: ["people", "body", "decisions", "actions"],
  library: ["author", "quotes"],
};
function useGraphSource(h, app) {
  return useQuery({
    queryKey: ["workspace", h.owner, app],
    queryFn: () => api("workspace/" + app),
    enabled: !!h.ready,
  });
}

export function useKnowledge(h, pages) {
  const wiki = useGraphSource(h, "wiki");
  const books = useGraphSource(h, "library");
  const meetings = useGraphSource(h, "meetings");
  const data = useMemo(() => {
    function entries(doc, app) {
      return (doc?.records || []).map((row) => ({
        key: app[0] + row.id,
        app,
        id: row.id,
        title: row.title, aliases:row.aliases,
        snippet: sourceFields[app].map((field) => row[field]).join("\n"),
      }));
    }
    const nodes = [
      ...entries(wiki.data, "wiki"),
      ...entries(books.data, "library"),
      ...entries(meetings.data, "meetings"),
      ...(pages.data || []).map((r) => ({ ...r, app: "archive", key: "a" + r.id })),
      ...h.links.map((l) => ({
        key: "b" + l.id,
        title: l.title,
        id: l.id,
        app: "link",
        tags: h.extra.tags?.[l.id] || [],
        snippet: h.extra.notes?.[l.id] || "",
        url: l.url,
      })),
      ...h.widgets
        .filter((w) => w.widget_type === "personal.note")
        .map((w) => ({ key: "n" + w.id, id: w.id, title: w.name, snippet: w.config.text, app: "note" })),
    ];
    return { nodes, index: knowledgeIndex(nodes, h.desk.prefs?.edges) };
  }, [
    wiki.data,
    books.data,
    meetings.data,
    pages.data,
    h.links,
    h.widgets,
    h.extra.tags,
    h.extra.notes,
    h.desk.prefs?.edges,
  ]);
  const sources = [wiki, books, meetings, pages];
  return { ...data, loading: sources.some((r) => r.isFetching), incomplete: sources.some((r) => r.isError) };
}

export function nodeName(n) {
  return n.title + " · " + ({ note: "빠른 메모", link: "북마크" }[n.app] || appName(n.app));
}

export function GraphPaths({ index, center, focusNode }) {
  const [target, set] = useState("");
  const [includeTags, toggle] = useState(true);
  const [query, filter] = useState("");
  const term = query.trim().toLowerCase();
  const options = [...index.items.values()].filter(
    (n) => n.key !== center.key && nodeName(n).toLowerCase().includes(term),
  );
  const end = options.find((n) => n.key === target);
  const route = useMemo(
    () => (end ? index.path(center.key, end.key, includeTags) : []),
    [index, center.key, end, includeTags],
  );
  return (
    <details>
      <summary>{tr("자료 사이 경로 찾기")}</summary>
      <div className="dk-body">
        <small>
          중심 항목에서 목적지까지 가장 적은 단계로 이어지는 경로를 찾습니다. 경로에서 자료를 누르면 해당
          자료로 이동합니다.
        </small>
        <label>
          목적지 검색
          <input placeholder="제목 또는 자료 종류" value={query} onChange={(e) => filter(e.target.value)} />
        </label>
        <Picker
          label="목적지 선택"
          value={end?.key || ""}
          onChange={set}
          items={options.map((n) => ({ id: n.key, name: nodeName(n) }))}
        />
        <label className="checkbox-label">
          <input type="checkbox" checked={includeTags} onChange={(e) => toggle(e.target.checked)} />
          공통 태그로 연결된 경로 포함
        </label>
        {!options.length && <small>선택할 자료가 없습니다.</small>}
        {end && (
          <small role="status">
            {route.length ? "최단 경로 · " + (route.length - 1) + "단계" : "연결된 경로가 없습니다."}
          </small>
        )}
        {!!route.length && (
          <ol className="knowledge-path" aria-label="자료 연결 경로">
            {route.map(({ item, label }, i) => (
              <li key={item.key}>
                {i > 0 && <small>{label}</small>}
                <button type="button" onClick={() => focusNode(item.key)} disabled={!i}>
                  {nodeName(item)}
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}
