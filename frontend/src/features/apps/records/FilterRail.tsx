import { useLayoutEffect, useRef, type ReactNode } from "react";

// Move just the strip. scrollIntoView would also move the dock or the page.
function reveal(strip: HTMLElement, button: HTMLElement) {
  const bounds = strip.getBoundingClientRect();
  const item = button.getBoundingClientRect();
  if (item.left < bounds.left + 20) strip.scrollLeft -= bounds.left - item.left + 22;
  else if (item.right > bounds.right - 20) strip.scrollLeft += item.right - bounds.right + 22;
}

export function FilterRail({ name, className, active, children }: {
  name: string;
  className: string;
  active: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = ref.current!;
    const selected = strip.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (!selected) return;
    const edges = () => {
      strip.style.maskImage = "linear-gradient(to right, " +
        (strip.scrollLeft > 1 ? "transparent, black 20px" : "black") + ", " +
        (strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1 ? "black calc(100% - 20px), transparent" : "black") + ")";
    };
    const sync = () => { reveal(strip, selected); edges(); };
    strip.addEventListener("scroll", edges, {passive:true});
    sync();
    const resize = new ResizeObserver(sync);
    resize.observe(strip);
    return () => { resize.disconnect(); strip.removeEventListener('scroll', edges); };
  }, [active]);
  return (
    <div ref={ref} className={className} role="group" aria-label={name} onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      if (index < 0) return;
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
        event.key === "ArrowLeft" ? Math.max(0, index - 1) :
        event.key === "ArrowRight" ? Math.min(buttons.length - 1, index + 1) : null;
      if (next === null) return;
      event.preventDefault();
      buttons[next].focus({ preventScroll: true });
      reveal(event.currentTarget, buttons[next]);
    }}>
      {children}
    </div>
  );
}
