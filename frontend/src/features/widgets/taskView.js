import { shift } from "../../shared/lib/calendar.js";
import { matchesStatus, taskList } from "../../shared/lib/planner.js";
import { textMatcher } from "../../shared/lib/textMatcher.js";

export const taskFilters = { all:"전체", open:"미완료", due:"오늘까지", important:"중요", done:"완료" };

export function taskView(tasks, today, { query = "", scope = "", status = "all", sort = "priority" } = {}, locale = "ko") {
  const matches = textMatcher(query);
  const tomorrow = shift(today, 1);
  const through = shift(today, 6);
  const group = tasks.filter(task => {
    if (query && !matches(task.name + " " + (task.due || ""))) return false;
    switch (scope) {
      case "overdue": return !task.done && task.due && task.due < today;
      case "today": return task.due === today;
      case "tomorrow": return task.due === tomorrow;
      case "week": return task.due >= today && task.due <= through;
      case "undated": return !task.due;
      default: return !scope || task.due === scope;
    }
  });
  const list = taskList(group, today, status);
  if (sort === "date") {
    list.sort((a,b) => !a.due || !b.due ? Number(!a.due) - Number(!b.due) : a.due.localeCompare(b.due));
  } else if (sort === "name") {
    const names = new Intl.Collator(locale, {numeric:true, sensitivity:"base"});
    list.sort((a,b) => names.compare(a.name,b.name));
  }
  const counts = Object.fromEntries(Object.keys(taskFilters).map(k=>[k,group.filter(task=>matchesStatus(task,today,k)).length]));
  return { list, counts };
}

export function taskMarkdown(tasks) {
  return tasks.map(({done, name, important, due}) => {
    const text = name.replace(/[\r\n]+/g," ").replace(/[\\`*_[\]<>~]/g,"\\$&");
    return "- [" + (done ? "x" : " ") + "] " + (important ? "★ " : "") + text + (due ? " ("+due+")" : "");
  }).join("\n");
}
