// Use the actual initial option even when the saved value is no longer offered.
export function initialFieldValue([id, , type, fallback], row) {
  const value = String(row?.[id] ?? fallback ?? "").replace(/\r\n?/g, "\n");
  if (!Array.isArray(type)) return value;
  const choices = type.map(option => String(Array.isArray(option) ? option[0] : option));
  return choices.includes(value) ? value : choices[0] ?? "";
}

export function entryFields(fields) {
  const title = fields.find(field => field[0] === "title");
  const ordered = title ? [title, ...fields.filter(field => field !== title)] : fields;
  const short = ([id,,type]) => id !== "title" && type !== "url" && type !== "area";
  const paired = new Set();
  for (let i=1; i<ordered.length; i++) {
    if (short(ordered[i-1]) && short(ordered[i])) {
      paired.add(ordered[i-1][0]);
      paired.add(ordered[i][0]);
      i++;
    }
  }
  return ordered.map(field => ({field, paired: paired.has(field[0])}));
}

export function fieldIssue(input) {
  if (!input.willValidate) return "";
  const v = input.validity;
  if (v.badInput) return "입력 형식을 확인하세요.";
  if (v.valueMissing || (input.required && !input.value.trim())) return "필수 항목을 입력하세요.";
  if (v.rangeOverflow || v.rangeUnderflow) return "허용 범위를 확인하세요.";
  if (v.typeMismatch && input.type === "url") return "주소에 http:// 또는 https://를 포함하세요.";
  if (v.typeMismatch && input.type === "email") return "이메일 주소를 확인하세요.";
  if (v.stepMismatch) return "입력 단위를 확인하세요.";
  return v.valid ? "" : "입력 형식을 확인하세요.";
}
