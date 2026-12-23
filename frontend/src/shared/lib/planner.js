// Work with calendar days in the configured zone, even through daylight-saving transitions.
let dateFormatter, dateZone;
export function dayAt(instant, zone = 'Asia/Seoul') {
  if (!dateFormatter || dateZone !== zone) {
    dateFormatter = new Intl.DateTimeFormat('sv-SE', {timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit'});
    dateZone = zone;
  }
  return dateFormatter.format(instant);
}
export function daysUntil(target, today) {
  return Math.round((Date.parse(target) - Date.parse(today)) / 86400000);
}
export function matchesStatus(task, today, filter) {
  if (filter === 'open') return !task.done;
  if (filter === 'due') return !task.done && !!task.due && task.due <= today;
  if (filter === 'important') return !task.done && task.important;
  if (filter === 'done') return task.done;
  return true;
}
export function taskList(tasks, today, filter = 'all') {
  return tasks.filter(task => matchesStatus(task, today, filter)).sort((a,b) => Number(a.done)-Number(b.done) || Number(!!b.important)-Number(!!a.important)
    || (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31'));
}
export function dueLabel(due, today) {
  const delta = daysUntil(due, today);
  if (!delta) return '오늘';
  if (delta < 0) return Math.abs(delta)+'일 지남';
  if (delta === 1) return '내일';
  return due.slice(0,4) === today.slice(0,4) ? due.slice(5).replace('-', '.') : due;
}

// Fold at the iCalendar octet limit without splitting multibyte characters.
function foldLine(line) {
  const encoder = new TextEncoder();
  let bytes = 0, result = '';
  for (const c of line) {
    const length = encoder.encode(c).length;
    if (bytes + length > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += c;
    bytes += length;
  }
  return result;
}

export function taskCalendar(tasks, instant = new Date()) {
  const stamp = instant.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CatppuccinDock//Tasks//KO'];
  for (const task of tasks) {
    if (!task.due || task.done) continue;
    const name = task.name.replace(/[\\;,]/g, c=>'\\'+c).replace(/\r\n?|\n/g,'\\n');
    lines.push('BEGIN:VEVENT','UID:'+task.id+'@catppuccindock','DTSTAMP:'+stamp,
      'DTSTART;VALUE=DATE:'+task.due.replaceAll('-',''), 'SUMMARY:'+name,
      'PRIORITY:'+(task.important ? '1' : '0'),'END:VEVENT');
  }
  return [...lines,'END:VCALENDAR',''].map(foldLine).join('\r\n');
}
