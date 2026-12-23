const scalar = (v) => ["string", "boolean", "number"].includes(typeof v);
const usable = (k) =>
  k.length > 0 &&
  k.length <= 80 &&
  ![...k].some(c=>c.charCodeAt(0)<32) && !/,|password|token|secret|authorization|cookie|api.?key/i.test(k);
const record = (v) => v && typeof v === "object" && !Array.isArray(v);
export function infer(raw) {
  if (raw.length > 180000) throw Error("표본은 18만 자까지 사용할 수 있습니다.");
  const data = JSON.parse(raw),
    groups = [],
    flat = [];
  let budget = 1500;
  function visit(value, path, depth) {
    if (depth > 6 || --budget < 0 || path.length > 80) return;
    if (Array.isArray(value)) {
      const rows = value.slice(0, 100).filter(record);
      const fields = new Map();
      for (const row of rows)
        for (const [k, v] of Object.entries(row).slice(0, 80)) {
          if (!scalar(v) || !usable(k)) continue;
          const f = fields.get(k) || { key: k, types: new Set(), count: 0, unique: new Set() };
          f.types.add(typeof v);
          f.count++;
          f.unique.add(String(v));
          fields.set(k, f);
        }
      if (!fields.size) return;
      const list = [...fields.values()]
        .slice(0, 80)
        .map((f) => ({
          name: f.key,
          type: [...f.types].join("/"),
          complete: f.count === rows.length,
          unique: f.unique.size === rows.length,
        }));
      const key =
        list.find((f) => f.unique && /^(id|key|vmid|uuid)$/i.test(f.name)) ||
        list.find((f) => f.unique) ||
        list[0];
      const title = list.find((f) => /^(name|title|label|이름)$/i.test(f.name)) || key;
      groups.push({
        path,
        size: rows.length,
        list,
        key: key.name,
        title: title.name,
        fields: list
          .filter((f) => f !== title)
          .slice(0, 5)
          .map((f) => f.name),
      });
    } else if (record(value))
      for (const [k, v] of Object.entries(value).slice(0, 150)) {
        if (!usable(k) || k.includes(".")) continue;
        const next = [path, k].filter(Boolean).join(".");
        if (scalar(v) && flat.length < 100) flat.push({ name: next, type: typeof v, value: v });
        else visit(v, next, depth + 1);
      }
  }
  visit(data, "", 0);
  return { groups, flat };
}
