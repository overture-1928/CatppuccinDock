import type { Block } from "./model";

export const pageOf = (block: Block) => block.page || "기본";

export function moveToPage(blocks: Block[], selected: number, to: string, all: boolean) {
  const from = pageOf(blocks[selected]);
  if (!to || from === to) return blocks;
  const disappears = all || !blocks.some((block, i) => i !== selected && pageOf(block) === from);
  return blocks.map((block, i) => {
    const moving = selected === i || (all && pageOf(block) === from);
    const redirect = disappears && block.jump === from;
    if (!moving && !redirect) return block;
    const page = moving ? to : pageOf(block);
    const target = redirect ? to : block.jump;
    return { ...block, page: page === "기본" ? "" : page, jump: target === page ? "" : target };
  });
}

export function clearRemovedPage(before: Block[], after: Block[]) {
  const removed = new Set(before.map(pageOf));
  for (const block of after) removed.delete(pageOf(block));
  if (!removed.size) return after;
  return after.map((block) => (block.jump && removed.has(block.jump) ? { ...block, jump: "" } : block));
}
