// Widgets and bookmark badges share the same confirmation dialog. Only pass
// the connection ID. The dialog reloads permissions and inventory on opening.
const requests = new EventTarget();

export function openPanel(id: string) {
  requests.dispatchEvent(new CustomEvent("open", { detail: id }));
}

export function onPanelRequest(open: (id: string) => void) {
  const receive = (event: Event) => open((event as CustomEvent<string>).detail);
  requests.addEventListener("open", receive);
  return () => requests.removeEventListener("open", receive);
}
