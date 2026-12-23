import { compareEdit } from "./recordChanges.js";

export const limit = 3;
const signature = fields => fields.map(([id]) => id).join(",");
const pick = (keys, source) => Object.fromEntries(keys.map(key => [key, source[key]]));

// Retain only editable inputs. In particular, don't keep records, history,
// old React callbacks or preview components when a workspace unmounts.
export function captureDraft(app, editor, snapshot) {
  const { row, values, review } = snapshot;
  const keys = editor.fields.map(([id]) => id);
  return {
    app, editorId: editor.editorId, label: editor.label, pinned: !!editor.pinned,
    fields: signature(editor.fields),
    updated: Date.now(),
    row: row ? pick(["id", ...keys], row) : null,
    values: pick([...keys, "old-title"], values),
    check: review ? { revision: review.latest.revision, choices: review.choices } : null,
  };
}

export function restoreDraft(draft, editor, doc) {
  if (!editor || signature(editor.fields) !== draft.fields) return null;
  const { editorId, pinned, row, values, check } = draft;
  const change = compareEdit(editor.fields, row, values, doc);
  const needsReview = check || change.deleted || change.conflicts.length > 0;
  if (check && check.revision === doc.revision) change.choices = check.choices;
  const snapshot = {
    doc, row: needsReview ? row : change.current,
    values: needsReview ? values : { ...values, ...change.values },
    review: needsReview ? change : null,
    adopted: !needsReview && change.adopted.length > 0,
  };
  return { ...editor, editorId, pinned, source: doc, snapshot };
}

export function insertDraft(items, next) {
  const rest = items.filter(item => item.editorId !== next.editorId);
  const group = rest.filter(item => item.app === next.app && item.pinned === next.pinned)
    .sort((a,b) => b.updated - a.updated);
  if (next.pinned && group.length >= limit) throw Error("앱마다 초안을 3개까지 보관할 수 있어요. 먼저 하나를 해제하세요.");
  return [next, ...rest.filter(item => !group.slice(limit - 1).includes(item))];
}

const string = value => typeof value === "string";
const record = value => !!value && typeof value === "object" && !Array.isArray(value);
const inputs = value => record(value) && Object.values(value).every(v => v == null || string(v) || typeof v === "number");

export function decodeDrafts(raw, owner) {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (data?.owner !== owner || !Array.isArray(data.items)) return [];
    return data.items.filter(item => record(item) && item.pinned === true &&
      string(item.app) && string(item.editorId) && string(item.label) && string(item.fields) &&
      Number.isFinite(item.updated) && inputs(item.values) &&
      item.fields.split(",").every(key => Object.hasOwn(item.values, key)) &&
      (!item.row || (inputs(item.row) && string(item.row.id))) &&
      (!item.check || (record(item.check) && (!item.check.choices || record(item.check.choices)))));
  } catch {
    return [];
  }
}
