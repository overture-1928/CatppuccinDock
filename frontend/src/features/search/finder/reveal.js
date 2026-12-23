function heading(root, name) {
  const headings = [...root.querySelectorAll("summary,h3")];
  const text = (el) => el.textContent.trim();
  return (
    headings.find(el=>el.getAttribute?.('data-section-key')===name) ||
    headings.find((el) => text(el) === name) ||
    headings.find((el) => text(el).startsWith(name + " ·")) ||
    headings.find((el) => text(el).startsWith(name)) ||
    headings.find((el) => text(el).includes(name))
  );
}

function show(node) {
  if (node.tagName === "SUMMARY") node.parentElement.open = true;
  else node.tabIndex = -1;
  node.scrollIntoView({ block: "start" });
  node.focus({ preventScroll: true });
}

// Sections render their controls only after the parent details element opens.
export function revealSection(dialog, jump, done) {
  const root = dialog.querySelector(".hc-content");
  if (!root) return;
  let timer;
  const observer = new MutationObserver(tryOpen);
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
  }
  function tryOpen() {
    let scope = root;
    if (jump.parent) {
      const parent = heading(root, jump.parent);
      if (!parent) return;
      scope = parent.parentElement;
      if (!scope.open) scope.open = true;
    }
    const target = heading(scope, jump.section);
    if (target) {
      stop();
      show(target);
      done();
    }
  }
  observer.observe(root, { childList: true, subtree: true });
  timer = setTimeout(() => {
    stop();
    const parent = jump.parent && heading(root, jump.parent);
    if (parent) show(parent);
    done();
  }, 2500);
  tryOpen();
  return stop;
}
