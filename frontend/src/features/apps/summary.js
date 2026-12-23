import { occurs, sum } from "./math.js";

// Keep private record titles, amounts and document bodies out of the glanceable layer.
export function toolStatus(id, rows, date) {
  const count = (match) => rows.filter(match).length;
  const unique = (field) => new Set(rows.map((r) => r[field]).filter(Boolean)).size;
  const ratio = (label, match) => label + " " + count(match) + " / " + rows.length;
  if (!rows.length) return "기록 없음";
  switch (id) {
    case "calendar":
      return "오늘 일정 " + count((r) => occurs(r, date)) + "개";
    case "kanban":
      return "진행 " + count((r) => r.stage === "진행") + " · 검토 " + count((r) => r.stage === "검토");
    case "habits":
      return ratio("오늘 실천", (r) => r.days.includes(date));
    case "time":
      return rows.some((r) => r.start)
        ? "시간 측정 중"
        : "오늘 " + Math.floor(sum(rows, (r) => (r.day === date ? r.seconds : 0)) / 60) + "분";
    case "goals":
      return ratio("달성", (r) => sum(Object.values(r.progress), (n) => n) >= r.target);
    case "wiki":
      return "분류 " + unique("section") + "개";
    case "journal":
      return "이번 달 " + count((r) => r.day.startsWith(date.slice(0, 7))) + "일 기록";
    case "cards":
      return "복습할 카드 " + count((r) => r.due <= date) + "장";
    case "library":
      return ratio("완독", (r) => r.page >= r.total);
    case "feeds":
      return "구독 중 " + rows.length + "개";
    case "recipes":
      return "레시피 " + rows.length + "개";
    case "shopping":
      return ratio("구매", (r) => r.done);
    case "travel":
      return "남은 여정 " + count((r) => r.day >= date) + "개";
    case "contacts":
      return "이달 생일 " + count((r) => r.birthday.slice(5, 7) === date.slice(5, 7)) + "명";
    case "assets":
      return "재고 부족 " + count((r) => r.quantity < r.minimum) + "개";
    case "ledger":
      return "이번 달 거래 " + count((r) => r.kind !== "예산" && r.day.startsWith(date.slice(0, 7))) + "건";
    case "subscriptions":
      return "이용 중 " + count((r) => !r.paused) + "개";
    case "split":
      return "정산 모임 " + unique("group") + "개";
    case "meetings":
      return "이달 회의 " + count((r) => r.day.startsWith(date.slice(0, 7))) + "건";
    case "decisions":
      return "평가 시작 " + count((r) => Object.keys(r.scores).length) + "건";
    case "map":
      return "의존 관계 " + count((r) => r.parent) + "개";
    case "runs":
      return "점검 필요 " + count((r) => r.due <= date) + "건";
    case "incidents":
      return "미해결 " + count((r) => !r.end) + "건";
    case "snippets":
      return "언어 " + unique("language") + "개";
    case "whiteboard":
      return "도형과 선 " + sum(rows, (r) => r.shapes.length) + "개";
    default:
      return rows.length + "개 저장됨";
  }
}
