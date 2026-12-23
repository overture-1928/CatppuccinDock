// Local tools intentionally operate on small, bounded inputs on the UI thread.
export async function readText(file, limit = 2 * 1024 * 1024) {
  if (!file || file.size > limit) throw Error("파일 크기를 확인하세요. 최대 " + limit / 1024 + " KiB입니다.");
  const content = await file.text();
  if (content.includes("\0")) throw Error("UTF-8 텍스트 파일을 선택하세요.");
  return content.replace(/^\uFEFF/, "");
}
export function analyzeLog(text) {
  return text.split(/\r?\n/).flatMap((line, i) => {
    if (!line.trim()) return [];
    const token =
      line.match(/\b(fatal|critical|error|exception|warn(?:ing)?|info|debug|trace)\b/i)?.[1]?.toUpperCase() ||
      "OTHER";
    const level = ["ERROR", "FATAL", "CRITICAL", "EXCEPTION"].includes(token)
      ? "ERROR"
      : token.startsWith("WARN")
        ? "WARN"
        : token;
    return [{ line, level, n: i + 1, pattern: line.replace(/\d+/g, "#").trim().slice(0, 120) }];
  });
}
export function parseSheet(text, separator = ",") {
  const rows = [];
  let row = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (quoted || cell === "") quoted = !quoted;
      else cell += c;
    } else if (!quoted && c === separator) {
      row.push(cell);
      cell = "";
      if (row.length >= 100) throw Error("열은 100개까지 지원합니다.");
    } else if (!quoted && (c === "\r" || c === "\n")) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      if (cell || row.length) rows.push([...row, cell]);
      cell = "";
      row = [];
      if (rows.length > 10000) throw Error("데이터는 10,000행까지 지원합니다.");
    } else cell += c;
  }
  if (quoted) throw Error("닫히지 않은 따옴표가 있습니다.");
  if (cell || row.length) rows.push([...row, cell]);
  if (rows.length < 2 || rows.some((r) => r.length !== rows[0].length))
    throw Error("첫 행의 열 이름, 데이터 행과 구분자를 확인하세요.");
  return rows;
}
export function aggregate(rows, group, column, mode) {
  const map = new Map();
  for (const row of rows) {
    const key = row[group] || "(비어 있음)",
      v = row[column].trim();
    const value = Number(v);
    if (mode !== "건수" && (!v || !Number.isFinite(value))) continue;
    const [total, n] = map.get(key) || [0, 0];
    map.set(key, [total + value, n + 1]);
  }
  return [...map]
    .map(([key, [total, n]]) => [key, mode === "건수" ? n : mode === "평균" ? total / n : total])
    .sort((a, b) => b[1] - a[1]);
}
// Longest common subsequence. Adjacent edits form independently selectable hunks.
export function changes(a, b) {
  const left = a === "" ? [] : a.split(/\r?\n/),
    right = b === "" ? [] : b.split(/\r?\n/);
  const m = left.length,
    n = right.length;
  if (m > 1500 || n > 1500) throw Error("문서당 1,500줄 이내로 비교하세요.");
  const lengths = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--)
      lengths[i][j] =
        left[i] === right[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i][j + 1], lengths[i + 1][j]);
  const blocks = [];
  let i = 0,
    j = 0;
  while (i < m || j < n) {
    const equal = i < m && j < n && left[i] === right[j];
    if (blocks.at(-1)?.equal !== equal) blocks.push({ equal, left: [], right: [] });
    const hunk = blocks.at(-1);
    if (equal) {
      hunk.left.push(left[i++]);
      hunk.right.push(right[j++]);
    } else if (j === n || (i < m && lengths[i + 1][j] >= lengths[i][j + 1])) hunk.left.push(left[i++]);
    else hunk.right.push(right[j++]);
  }
  return blocks;
}
