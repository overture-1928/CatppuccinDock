// Store each tag or reference once per item. Do not materialize a clique for a popular tag.
function urlKey(text) {
  try {
    return new URL(text).href;
  } catch {
    return text;
  }
}

function add(index, key, value) {
  if (!index.has(key)) index.set(key, new Set());
  index.get(key).add(value);
}

export function knowledgeIndex(nodes, edges) {
  const items = new Map(nodes.map((n) => [n.key, n]));
  const direct = new Map(),
    owners = new Map(),
    citedBy = new Map(),
    tagged = new Map();
  const refs = new Map(),
    identities = new Map(),
    topics = new Map();

  for (const [id, e] of Object.entries(edges || {})) {
    if (e.left === e.right || !items.has(e.left) || !items.has(e.right)) continue;
    add(direct, e.left, { key: e.right, label: e.label, id });
    add(direct, e.right, { key: e.left, label: e.label, id });
  }
  for (const n of nodes) {
    const own = new Set([n.title,...n.aliases||[]].map(name=>"title:"+name));
    if (n.url) own.add("url:" + urlKey(n.url));
    identities.set(n.key, own);
    for (const key of own) add(owners, key, n.key);
    const links = new Set(),
      tags = new Set(n.tags || []);
    const text = n.snippet || "";
    for (const m of text.matchAll(/\[\[([^\]\n]{1,200})\]\]/gu)) links.add("title:" + m[1].trim());
    for (const m of text.matchAll(/https?:\/\/[^\s<>"'[\]]+/giu))
      links.add("url:" + urlKey(m[0].replace(/[.,;:!?)，。]+$/u, "")));
    for (const m of text.matchAll(/(?:^|[^\p{L}\p{N}_/#])#([\p{L}\p{N}_-]+)/gu)) tags.add(m[1]);
    refs.set(n.key, links);
    topics.set(n.key, tags);
    for (const link of links) add(citedBy, link, n.key);
    for (const tag of tags) add(tagged, tag, n.key);
  }

  function adjacent(key, withTags = true, expanded = new Set()) {
    const found = new Map();
    function append(edge) {
      if (edge.key !== key && !found.has(edge.key)) found.set(edge.key, edge);
    }
    for (const edge of direct.get(key) || []) append(edge);
    function expand(keys, table, kind, reason) {
      for (const value of keys || []) {
        const bucket = kind + value;
        if (expanded.has(bucket)) continue;
        expanded.add(bucket);
        for (const other of table.get(value) || []) append({ key: other, label: reason || "#" + value });
      }
    }
    expand(refs.get(key), owners, "out:", "본문에서 참조");
    expand(identities.get(key), citedBy, "in:", "역링크");
    if (withTags) expand(topics.get(key), tagged, "tag:");
    return found;
  }

  function path(start, end, withTags = true) {
    if (!items.has(start) || !items.has(end)) return [];
    const prev = new Map([[start, null]]),
      queue = [start],
      expanded = new Set();
    for (let i = 0; i < queue.length && !prev.has(end); i++) {
      const key = queue[i];
      for (const edge of adjacent(key, withTags, expanded).values()) {
        if (prev.has(edge.key)) continue;
        prev.set(edge.key, { from: key, label: edge.label });
        queue.push(edge.key);
        if (edge.key === end) break;
      }
    }
    const route = [];
    if (prev.has(end)) {
      for (let at = end; at; at = prev.get(at)?.from) {
        route.push({ item: items.get(at), label: prev.get(at)?.label });
      }
    }
    return route.reverse();
  }
  return { items, adjacent, path };
}
