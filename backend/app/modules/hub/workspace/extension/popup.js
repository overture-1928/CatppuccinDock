const field = document.querySelector("input"),
  message = document.querySelector("p");
chrome.storage.local.get("url").then((s) => (field.value = s.url || ""));
chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  message.textContent = tab.title;
  document.querySelector("button").onclick = async () => {
    try {
      const dest = new URL(field.value),
        page = new URL(tab.url);
      if (
        !["http:", "https:"].includes(dest.protocol) ||
        dest.username ||
        dest.password ||
        !["http:", "https:"].includes(page.protocol) ||
        page.username ||
        page.password
      )
        throw Error();
      dest.hash = "";
      dest.search = "";
      if (!dest.pathname.endsWith("/")) dest.pathname += "/";
      await chrome.storage.local.set({ url: dest.href });
      dest.hash = new URLSearchParams({ "dock-save": page.href, title: tab.title || "" }).toString();
      await chrome.tabs.create({ url: dest.href });
      window.close();
    } catch {
      message.textContent = "브라우저 탭과 독의 HTTP 또는 HTTPS 주소를 확인하세요.";
    }
  };
});

document.querySelector("#capture").onclick = async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!/^https?:/.test(tab.url)) throw Error();
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => document.body.innerText.slice(0, 90000),
    });
    const img = new Image();
    img.src = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 82 });
    await img.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1280 / img.width, 1024 / img.height);
    canvas.width = img.width * scale;
    canvas.height = img.height * scale;
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = {
      format: "dock.capture/1",
      url: tab.url,
      text: result,
      image: canvas.toDataURL("image/jpeg", 0.78).split(",")[1],
    };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = "dock-capture.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch {
    message.textContent = "현재 탭을 캡처할 수 없습니다.";
  }
};
document.querySelector("#tabs").onclick = async () => {
  try {
    if (!(await chrome.permissions.request({ permissions: ["tabs"] }))) return;
    const dest = new URL(field.value);
    if (!/^https?:$/.test(dest.protocol) || dest.username || dest.password) throw Error();
    const tabs = (await chrome.tabs.query({ currentWindow: true }))
      .flatMap((t) => {
        if (!/^https?:/.test(t.url) || t.url.length > 2048) return [];
        const url = new URL(t.url);
        if (url.username || url.password) return [];
        url.hash = "";
        url.search = "";
        return [{ title: (t.title || "").slice(0, 180), url: url.href }];
      })
      .slice(0, 100);
    if (!tabs.length) throw Error();
    dest.search = "";
    dest.hash = "";
    if (!dest.pathname.endsWith("/")) dest.pathname += "/";
    await chrome.storage.local.set({ url: dest.href });
    dest.hash = new URLSearchParams({ "dock-tabs": JSON.stringify(tabs) }).toString();
    await chrome.tabs.create({ url: dest.href });
    window.close();
  } catch {
    message.textContent = "내 독 주소와 탭 접근 권한을 확인하세요.";
  }
};

const byId = (id) => document.getElementById(id);
function http(raw) {
  if (!raw || typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}
byId("quote").onclick = async () => {
  try {
    const dest = http(field.value);
    if (!dest) throw Error();
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!http(tab.url)) throw Error();
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const selection = window.getSelection();
        const anchor = selection?.anchorNode;
        const link = anchor?.parentElement?.closest("a[href]") || document.activeElement?.closest("a[href]");
        return {
          quote: selection?.toString().trim().slice(0, 800),
          target: link?.href,
          title: link?.innerText?.slice(0, 120),
          ref: document.referrer,
        };
      },
    });
    const page = http(result.target) || http(tab.url),
      source = http(result.target ? tab.url : result.ref);
    if (source) {
      source.hash = "";
      source.search = "";
    }
    if (!source && !result.quote) {
      message.textContent = "문장을 선택하거나 링크를 선택한 후 다시 시도하세요.";
      return;
    }
    dest.hash = "";
    dest.search = "";
    if (!dest.pathname.endsWith("/")) dest.pathname += "/";
    await chrome.storage.local.set({ url: dest.href });
    dest.hash = new URLSearchParams({
      "dock-save": page.href,
      title: result.title || tab.title || "",
      source: source?.href || "",
      quote: result.quote || "",
    }).toString();
    await chrome.tabs.create({ url: dest.href });
    window.close();
  } catch {
    message.textContent = "내 독 주소와 현재 탭에서 선택한 링크를 확인하세요.";
  }
};
async function windows() {
  const all = await chrome.windows.getAll({ populate: true, windowTypes: ["normal"] });
  return all.filter((w) => !w.incognito);
}
const permit = () => chrome.permissions.request({ permissions: ["tabs"] });
const apply = byId("apply-session"),
  preview = byId("preview"),
  upload = byId("load-session");
function reset() {
  apply.hidden = true;
  apply.onclick = null;
  preview.replaceChildren();
}
upload.onchange = reset;
byId("save-session").onclick = async () => {
  try {
    if (!(await permit())) return;
    reset();
    const name = byId("job").value.trim() || "내 작업";
    const rows = (await windows())
      .map((w) => w.tabs.filter((t) => http(t.url)).map((t) => ({ url: t.url, pinned: !!t.pinned })))
      .filter((t) => t.length);
    if (!rows.length || rows.length > 20 || rows.flat().length > 200) throw Error();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ format: "dock.windows/1", name, windows: rows })], {
        type: "application/json",
      }),
    );
    a.download = name + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    message.textContent = name + " · " + rows.length + "개 창 저장";
  } catch {
    message.textContent = "주소가 있는 일반 창 20개, 탭 200개까지 저장할 수 있습니다.";
  }
};
function planRestore(file, open) {
  if (
    file.format !== "dock.windows/1" ||
    typeof file.name !== "string" ||
    !Array.isArray(file.windows) ||
    !file.windows.length ||
    file.windows.length > 20 ||
    file.windows.flat().length > 200
  )
    throw Error();
  const tabs = open.flatMap((w) => w.tabs);
  const used = new Set();
  return file.windows.map((saved) => {
    if (!Array.isArray(saved) || !saved.length) throw Error();
    const items = saved.map((row) => {
      const url = http(row.url);
      if (!url || typeof row.pinned !== "boolean") throw Error();
      const index = tabs.findIndex((t) => t.url === url.href);
      const match = index < 0 ? null : tabs.splice(index, 1)[0];
      return { url: url.href, pinned: row.pinned, match };
    });
    const target = items.find((it) => it.match && !used.has(it.match.windowId))?.match.windowId;
    if (target != null) used.add(target);
    return { items, target };
  });
}
function signature(all) {
  return JSON.stringify(all.map((w) => w.tabs.map((t) => [t.id, t.url, t.pinned, t.windowId])));
}
async function restorePlan(plans) {
  for (const group of plans) {
    let windowId = group.target;
    for (const [index, item] of group.items.entries()) {
      let id = item.match?.id;
      if (windowId == null) {
        const win = await chrome.windows.create(
          id != null ? { tabId: id, focused: false } : { url: item.url, focused: false },
        );
        windowId = win.id;
        id ??= win.tabs?.[0]?.id ?? (await chrome.tabs.query({ windowId }))[0].id;
      }
      if (id == null)
        id = (await chrome.tabs.create({ windowId, url: item.url, pinned: item.pinned, active: false })).id;
      else if (item.match && item.match.windowId !== windowId && index !== 0)
        await chrome.tabs.move(id, { windowId, index: -1 });
      if ((await chrome.tabs.get(id)).windowId !== windowId)
        await chrome.tabs.move(id, { windowId, index: -1 });
      await chrome.tabs.update(id, { pinned: item.pinned });
      await chrome.tabs.move(id, { windowId, index });
    }
  }
}
byId("review-session").onclick = async () => {
  reset();
  try {
    if (!(await permit())) return;
    const file = upload.files[0];
    if (!file || file.size > 1024 * 1024) throw Error();
    const bundle = JSON.parse(await file.text()),
      open = await windows(),
      plans = planRestore(bundle, open);
    const items = plans.flatMap((p) => p.items),
      count = items.filter((t) => t.match).length;
    message.textContent =
      bundle.name + " · " + plans.length + "개 창 · 재사용 " + count + " · 새 탭 " + (items.length - count);
    for (const [i, group] of plans.entries()) {
      for (const tab of group.items) {
        const line = document.createElement("div");
        line.textContent =
          i + 1 + "창 · " + (tab.match ? "재사용" : "열기") + (tab.pinned ? " · 고정" : "") + " · " + tab.url;
        preview.append(line);
      }
    }
    apply.hidden = false;
    apply.onclick = async () => {
      apply.hidden = true;
      try {
        if (signature(open) !== signature(await windows())) {
          message.textContent = "열린 탭이 바뀌었습니다. 다시 대조하세요.";
          return;
        }
        await restorePlan(plans);
        message.textContent = "복원 완료 · 다른 탭은 닫지 않았습니다.";
      } catch {
        message.textContent = "완료되지 않은 탭이 있습니다. 다시 대조하세요.";
      }
    };
  } catch {
    message.textContent = "작업 파일 형식과 탭 권한을 확인하세요.";
  }
};

if (!chrome.sidePanel?.open || !chrome.windows?.getCurrent) byId("open-side").hidden = true
else chrome.windows.getCurrent().then(({id})=>{
 byId("open-side").onclick=async()=>{
  try{
   const base=new URL(field.value)
   if(!/^https?:$/.test(base.protocol)||base.username||base.password)throw Error()
   base.search=base.hash=""
   if(!base.pathname.endsWith("/"))base.pathname+="/"
   const save=chrome.storage.local.set({url:base.href})
   await chrome.sidePanel.open({windowId:id})
   await save
  }catch{message.textContent="독 주소 또는 브라우저의 사이드바 지원을 확인하세요."}
 }
})
