export function ancestry(folders, id) {
  const chain = [];
  while (id && chain.length < 8) {
    const next = folders.find((f) => f.id === id);
    if (!next || chain.includes(next)) break;
    chain.unshift(next);
    id = next.parent;
  }
  return chain;
}
export function byCategory(folders = [], group, flat = []) {
  const current = folders.filter((f) => f.category === group.id);
  const out = new Map();
  for (const branch of current) {
    const root = ancestry(current, branch.id)[0];
    for (const id of branch.links) if (!flat.some((f) => f.ids.includes(id))) out.set(id, root);
  }
  return out;
}
export function removeBranch(folders, id) {
  const node = folders.find((f) => f.id === id);
  return folders
    .filter((f) => f.id !== id)
    .map((f) =>
      f.parent === id
        ? { ...f, parent: node.parent }
        : f.id === node.parent
          ? { ...f, links: [...f.links, ...node.links] }
          : f,
    );
}
export function embeddedUrl(url, origin) {
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && !u.username && !u.password && u.origin !== origin) return u.href;
  } catch {
    /* deleted link */
  }
  return "";
}
