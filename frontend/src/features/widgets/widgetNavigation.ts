export type ReadingCards = Map<string, { hash: string; title: string }>;

export function revealWidget(id: string) {
  // Close the modal first so the browser's focus restoration cannot undo the jump.
  requestAnimationFrame(() => {
    const card = document.getElementById("widget-" + id);
    if (!card?.closest('.dashboard-slot[data-open="true"]')) return;
    card.focus({ preventScroll: true });
    // react-grid-layout animates the card's transform and its container's height.
    // Its first bounding box during a move is still the previous grid position.
    const reveal = () => {
      if (document.activeElement === card && card.closest('.dashboard-slot[data-open="true"]')) {
        card.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      }
    };
    const grid = card.closest(".react-grid-layout");
    const transitions = [...card.getAnimations(), ...(grid?.getAnimations() ?? [])]
      .filter(animation => "transitionProperty" in animation);
    if (transitions.length) void Promise.allSettled(transitions.map(animation => animation.finished)).then(reveal);
    else reveal();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      card.animate([
        { boxShadow: "inset 0 0 0 2px var(--accent)", offset: 0 },
        { boxShadow: "inset 0 0 0 2px var(--accent)", offset: 0.55 },
        { boxShadow: "inset 0 0 0 2px transparent", offset: 1 },
      ], { duration: 1850 });
    }
  });
}
