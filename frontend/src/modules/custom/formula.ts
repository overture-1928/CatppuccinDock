import type { Block, Canvas, Values } from "./model";

// Match the server's bounded arithmetic grammar. Letters are positions on the card.
export function calculate(source: string, values: (number | undefined)[], check = false) {
  const input = source.replaceAll(" ", "");
  const tokens = input.match(/[A-F]|[0-9]+(?:\.[0-9]+)?|[-+*/()]/g) || [];
  let i = 0;
  function atom(): number {
    const token = tokens[i++];
    if (token === "-") return -atom();
    if (token === "(") {
      const value = expr();
      return tokens[i++] === ")" ? value : NaN;
    }
    if (/^[A-F]$/.test(token)) return values[token.charCodeAt(0) - 65] ?? NaN;
    return Number(token);
  }
  function term() {
    let n = atom();
    while (tokens[i] === "*" || tokens[i] === "/") {
      const op = tokens[i++],
        y = atom();
      n = check ? n + y : op === "*" ? n * y : n / y;
    }
    return n;
  }
  function expr() {
    let n = term();
    while (tokens[i] === "+" || tokens[i] === "-") n += tokens[i++] === "+" ? term() : -term();
    return n;
  }
  if (!tokens.length || tokens.length > 64 || tokens.join("") !== input) return;
  const n = expr();
  if (i === tokens.length && Number.isFinite(n)) return n;
}
export function derive(card: Canvas, readings: Values) {
  const result = { ...readings };
  const nums: (number | undefined)[] = [];
  for (const [i, b] of card.blocks.entries()) {
    if (b.kind === "formula") {
      const value = calculate(b.content, nums);
      result[i] = value == null ? { error: "입력값과 수식을 확인하세요." } : { value };
    }
    nums.push(b.kind === "number" ? b.amount : result[i]?.stale ? undefined : result[i]?.value);
  }
  return result;
}
export function exceeded(b: Block, reading?: Values[number]) {
  const n = b.kind === "number" ? b.amount : reading?.value;
  return (
    !reading?.stale &&
    !!b.conditional &&
    n != null &&
    (b.comparison === "below" ? n <= (b.threshold ?? 0) : n >= (b.threshold ?? 0))
  );
}

// Use the old indices as identities, including when two blocks look identical.
// Replacing letters from the source once avoids turning A↔B into A↔A.
export function arrangeBlocks(blocks: Block[], order: number[]) {
  let changed = 0;
  const next: Block[] = [];
  for (const index of order) {
    const block = blocks[index];
    if (block.kind !== "formula") {
      next.push(block);
      continue;
    }
    const formula = block.label || "계산식";
    for (const letter of references(block.content)) {
      const source = letter.charCodeAt(0) - 65;
      if (source >= blocks.length) continue;
      const dest = order.indexOf(source);
      if (dest < 0)
        return {
          error: "‘" + formula + "’ 계산식이 " + letter + " 항목을 사용합니다. 계산식을 먼저 수정하세요.",
          index,
        };
      if (dest >= next.length && source < index)
        return {
          error: "‘" + blocks[source].label + "’ 항목은 ‘" + formula + "’ 계산식보다 앞에 있어야 합니다.",
          index,
        };
    }
    const content = block.content.replace(/[A-F]/g, (letter) => {
      const dest = order.indexOf(letter.charCodeAt(0) - 65);
      return dest < 0 ? letter : "ABCDEF"[dest];
    });
    if (content !== block.content) changed++;
    next.push(content === block.content ? block : { ...block, content });
  }
  return { blocks: next, changed };
}

export function references(content: string) {
  return new Set(content.match(/[A-F]/g) || []);
}
