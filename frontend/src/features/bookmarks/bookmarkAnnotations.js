export function annotationOf(extra, id) {
  return { tags: [...(extra?.tags?.[id] ?? [])], note: extra?.notes?.[id] ?? "" };
}

export function typedTags(text) {
  return [
    ...new Set(
      text
        .split(/[,#\n]+/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
}

export function tagOptions(tags, selected, text) {
  const needle = text.toLocaleLowerCase().trim().replace(/^#/, "");
  const available = new Map();
  for (const tag of Object.values(tags ?? {}).flat()) {
    if (!selected.includes(tag) && tag.toLocaleLowerCase().includes(needle)) {
      available.set(tag, (available.get(tag) ?? 0) + 1);
    }
  }
  return [...available]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"))
    .slice(0, 6)
    .map(([tag]) => tag);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Apply the decision only to fields that diverged on both devices.
export function reconcileAnnotation(base, mine, current, choice) {
  const merged = {
    tags: [...new Set([...current.tags, ...mine.tags])],
    note: [current.note, mine.note].filter(Boolean).join("\n\n"),
  };
  const result = {};
  for (const field of ["tags", "note"]) {
    if (same(mine[field], base[field])) result[field] = current[field];
    else if (same(current[field], base[field]) || same(mine[field], current[field]))
      result[field] = mine[field];
    else result[field] = (choice === "merge" ? merged : choice === "mine" ? mine : current)[field];
  }
  return result;
}
