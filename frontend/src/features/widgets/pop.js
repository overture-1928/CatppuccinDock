export function popWidget(id) {
  if (!id) return;
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("popWidget", id);
  window.open(url, "_blank", "popup,noopener,width=480,height=390");
}
