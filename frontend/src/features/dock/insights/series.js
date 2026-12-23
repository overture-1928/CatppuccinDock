export function measurementsCsv(rows) {
  function title(name) {
    const plain = name.replace(/\p{Cc}/gu, " ");
    const safe = /^\s*[=+@\-＝＋＠－]/u.test(plain) ? "'" + plain : plain;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const lines = ["시각 (UTC),지표,값"];
  for (const [time, values] of rows) {
    const iso = new Date(time * 1000).toISOString();
    for (const [name, value] of Object.entries(values)) {
      if (Number.isFinite(value)) lines.push([iso, title(name), value].join(","));
    }
  }
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}
