// Compare the values the editor can actually change. Version history, checks,
// recurrence exceptions etc. come from the latest record at save time.
const sameValue = (a, b) => String(a ?? "") === String(b ?? "");

export function compareEdit(fields, before, draft, latest) {
  const current = before && latest.records.find((r) => r.id === before.id);
  const deleted = !!before && !current;
  const values = {};
  const conflicts = [];
  const adopted = [];
  for (const [id, label] of fields) {
    values[id] = draft[id];
    if (!current || sameValue(before[id], current[id]) || sameValue(draft[id], current[id])) continue;
    if (sameValue(draft[id], before[id])) {
      values[id] = current[id];
      adopted.push({ id, label, value: current[id] });
    } else {
      conflicts.push({ id, label, mine: draft[id], theirs: current[id], original: before[id] });
    }
  }
  return { latest, current, values, deleted, adopted, conflicts };
}

export function applyChoices(review, choices) {
  const values = { ...review.values };
  for (const { id, mine, theirs } of review.conflicts) {
    if (choices[id] !== "mine" && choices[id] !== "theirs") return null;
    values[id] = choices[id] === "mine" ? mine : theirs;
  }
  return values;
}
