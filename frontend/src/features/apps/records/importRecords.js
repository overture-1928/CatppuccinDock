export function appFile(app, records) {
  const doc = { format: "CatppuccinDock.app/1", app, records };
  const pretty = JSON.stringify(doc,null,2);
  return new Blob([pretty]).size <= MAX_FILE_BYTES ? pretty : JSON.stringify(doc);
}

const MAX_RECORDS = 1000;
export const MAX_FILE_BYTES = 4 * 1024 * 1024; // Pretty-printed exports can exceed the compact document size.

export function readImport(text, app) {
  let doc;
  try { doc = JSON.parse(text); }
  catch { throw Error("JSON을 읽지 못했습니다. 파일이 온전한지 확인하세요."); }
  if (doc?.format !== "CatppuccinDock.app/1" || doc.app !== app || !Array.isArray(doc.records))
    throw Error("같은 앱에서 내보낸 JSON 파일을 선택하세요.");
  if (doc.records.length > MAX_RECORDS) throw Error("한 파일에서 최대 1,000개까지 가져올 수 있습니다.");
  const ids = new Set();
  for (const [i, item] of doc.records.entries()) {
    if (typeof item?.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(item.id) ||
        typeof item.title !== "string" || !item.title.trim() || [...item.title].length > 200)
      throw Error((i + 1) + "번째 항목의 식별자 또는 제목을 확인하세요.");
    if (ids.has(item.id)) throw Error((i + 1) + "번째 항목의 식별자가 중복됩니다.");
    ids.add(item.id);
    const stack = [[item, 0]];
    while (stack.length) {
      const [value, depth] = stack.pop();
      if (depth > 16) throw Error("항목의 중첩 구조를 확인하세요.");
      for (const field of Object.values(value))
        if (typeof field === "object" && field !== null) stack.push([field, depth + 1]);
    }
  }
  return doc.records;
}

// JSON object key order can change on a round trip through JSONB.
function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
}
export function compareRecords(current, incoming) {
  const before = new Map(current.map(row => [row.id, row]));
  const incomingIds = new Set();
  const added = [], changed = [], same = [];
  for (const row of incoming) {
    incomingIds.add(row.id);
    const old = before.get(row.id);
    if (!old) added.push(row);
    else if (equal(old, row)) same.push(row);
    else changed.push(row);
  }
  const retained = current.filter(row => !incomingIds.has(row.id));
  const identical = same.length === current.length && same.length === incoming.length &&
    same.every((row, i) => row.id === current[i].id);
  return { added, changed, same, retained, before, identical };
}
export function differences(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(key => !equal(before[key], after[key]));
}
export function mergeRecords(current, incoming, selected) {
  const changes = new Map(incoming.filter(row => selected.has(row.id)).map(row => [row.id, row]));
  const old = current.map(row => {
    const replacement = changes.get(row.id);
    changes.delete(row.id);
    return replacement || row;
  });
  return [...changes.values(), ...old];
}

export function importProblem(records, app) {
  if (records.length > MAX_RECORDS) return "저장 한도 1,000개를 넘습니다. 선택을 줄여 주세요.";
  if (app === "time" && records.filter(r => r.start).length > 1)
    return "실행 중인 타이머는 한 개만 저장할 수 있습니다.";
  if (app === "journal" || app === "wiki") {
    const seen = new Set();
    for (const r of records) {
      for (const key of app === "journal" ? [r.day] : [r.title, ...(Array.isArray(r.aliases) ? r.aliases : [])]) {
        if (seen.has(key)) return (app === "journal" ? "날짜가" : "제목 또는 별칭이") + " 겹칩니다. " + (typeof key === "string" ? key.slice(0, 90) : "");
        seen.add(key);
      }
    }
  }
  return "";
}
