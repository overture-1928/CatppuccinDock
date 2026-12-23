// Offsets point at the single character inside the brackets, even with CRLF or emoji.
const marker = /^([ \t]*(?:(?:[-+*•]|\d+[.)])[ \t]+)?\[)([ xX])(\][ \t]*)(.*)$/;

/** @param {string} text */
export function checklist(text) {
  let offset = 0, total = 0, done = 0;
  const lines = text.split("\n").map(raw => {
    const match = raw.replace(/\r$/, "").match(marker);
    const at = match && match[4].trim() ? offset + match[1].length : -1;
    const checked = at >= 0 && match[2] !== " ";
    if (at >= 0) total++;
    if (checked) done++;
    offset += raw.length + 1;
    return {raw, at, checked, body: at >= 0 ? match[4] : raw};
  });
  return {lines,total,done};
}

export function checkLine(text, at) {
  if (!checklist(text).lines.some(line => at >= 0 && line.at === at)) return text;
  return text.slice(0,at) + (text[at] === " " ? "x" : " ") + text.slice(at+1);
}

export function noteTasks(text, onlyChecks = false) {
  const names = new Set();
  let completed = 0, tooLong = 0;
  for (const {raw,at,checked,body} of checklist(text).lines) {
    if (checked) { completed++; continue; }
    if (onlyChecks && at < 0) continue;
    const plain = raw.trim().replace(/^(?:[-*+•]|\d+[.)])\s+/, "");
    if (at < 0 && /^\[[ xX]\]$/.test(plain)) continue;
    const name = (at < 0 ? plain : body).replace(/\s+/g, " ").trim();
    if (!name) continue;
    if (Array.from(name).length > 160) { tooLong++; continue; }
    names.add(name);
  }
  return {names:[...names], completed, tooLong};
}

export function toggleChecklist(text, start, end) {
  const left = start ? text.lastIndexOf("\n", start - 1) + 1 : 0;
  const right = text.indexOf("\n", end > start ? end - 1 : end);
  const lines = text.slice(left, right < 0 ? text.length : right).split("\n");
  const value = lines.map(line => {
    const match = marker.exec(line);
    if (match) return match[1]+(match[2]===" " ? "x" : " ")+match[3]+match[4];
    return line.trim() || lines.length===1 ? line.replace(/^(\s*)(?:(?:[-+*•]|\d+[.)])\s+)?/, "$1- [ ] ") : line;
  }).join("\n");
  return { text:text.slice(0,left)+value+(right < 0 ? "" : text.slice(right)),
    start: start===end ? left+value.length : left, end:left+value.length };
}

export function continueChecklist(text, start, end) {
  if (start !== end || (end < text.length && text[end] !== "\n")) return;
  const left = start ? text.lastIndexOf("\n", start-1)+1 : 0;
  const match = marker.exec(text.slice(left,end));
  if (!match) return;
  const prefix = match[1].replace(/(\d+)([.)])/, (_, n, dot) => String(Number(n)+1)+dot);
  const next = match[4].trim() ? text.slice(0,end)+"\n"+prefix+" ] " : text.slice(0,left);
  return {text:next+text.slice(end), start:next.length, end:next.length};
}
