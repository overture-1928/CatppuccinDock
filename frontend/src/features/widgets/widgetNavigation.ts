export type ReadingCards = Map<string, { hash: string; title: string }>;

export function revealWidget(id: string) {
  // Close the modal first so the browser's focus restoration cannot undo the jump.
  requestAnimationFrame(() => {
    const card = document.getElementById("widget-" + id);
    if (!card?.closest('.dashboard-slot[data-open="true"]')) return;
    card.focus({ preventScroll: true });
    // GridLayout can commit the new transform *after* focus, or replace the
    // current transition when the grid height changes. Observe both elements.
    const grid = card.closest(".react-grid-layout");
    const controller = new AbortController();
    const { signal } = controller;
    let frame = 0;
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (signal.aborted || !card || document.activeElement !== card ||
            !card.closest('.dashboard-slot[data-open="true"]')) return;
        const moving = [...card.getAnimations(), ...(grid?.getAnimations() ?? [])]
          .some(animation => "transitionProperty" in animation && animation.playState === "running");
        if (!moving) card.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      });
    }
    const changes = new MutationObserver(schedule);
    for (const target of [card, grid]) {
      if (!target) continue;
      changes.observe(target, { attributes: true, attributeFilter: ["style"] });
      for (const event of ["transitionend", "transitioncancel"]) {
        target.addEventListener(event, e => { if (e.target === target) schedule(); }, { signal });
      }
    }
    const stop = () => controller.abort();
    const timeout = window.setTimeout(stop, 1850);
    signal.addEventListener("abort", () => {
      changes.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
    }, { once: true });
    card.addEventListener("blur", stop, { signal });
    for (const event of ["wheel", "pointerdown", "keydown"]) {
      window.addEventListener(event, stop, { signal, capture: true, passive: true });
    }
    schedule();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      card.animate([
        { boxShadow: "inset 0 0 0 2px var(--accent)", offset: 0 },
        { boxShadow: "inset 0 0 0 2px var(--accent)", offset: 0.55 },
        { boxShadow: "inset 0 0 0 2px transparent", offset: 1 },
      ], { duration: 1850 });
    }
  });
}
