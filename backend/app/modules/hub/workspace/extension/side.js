const $ = (s) => document.querySelector(s);
let base,
  state,
  origin = "",
  generation = 0,
  activeTabId;
const drafts = new Map();
const message = (s) => ($("#status").textContent = s);
function safe(href) {
  try {
    const u = new URL(href);
    if (["https:", "http:"].includes(u.protocol) && !u.username && !u.password) return u;
  } catch {
    /* chrome:// and missing URLs */
  }
}
function permissions() {
  return { permissions: ["tabs"], origins: [base.protocol + "//" + base.hostname + "/*"] };
}
async function invoke(op, params = {}) {
  const tabs = await chrome.tabs.query({});
  const dock = tabs.find((t) => {
    const u = safe(t.url);
    return u?.origin === base.origin && u.pathname === base.pathname && !t.discarded && !t.incognito;
  });
  if (!dock) throw Error("연결할 독을 일반 탭에 열어 주세요.");
  const [out] = await chrome.scripting.executeScript({
    target: { tabId: dock.id },
    world: "MAIN",
    func: async (url, op, params) => {
      if (location.origin + location.pathname !== url || typeof window.dockSide !== "function") return null;
      try {
        return await window.dockSide(op, params);
      } catch {
        return { failed: true };
      }
    },
    args: [base.href, op, { ...params, account: state?.account, revision: state?.revision }],
  });
  if (out?.result?.failed) throw Error("변경을 저장하지 못했습니다. 새로고침 후 다시 시도하세요.");
  if (!out?.result)
    throw Error(
      "독 탭에서 로그인 후 ‘사이트별 개인 메모’ 연결을 허용하세요. 음악 제어는 플레이어 실행 중에만 가능합니다.",
    );
  return out.result;
}
function links() {
  const term = $("input[type=search]").value.trim().toLowerCase();
  $("#links").replaceChildren();
  for (const l of state?.links || []) {
    const url = safe(l.url);
    if (!url || !(l.name + " " + l.group).toLowerCase().includes(term)) continue;
    const a = document.createElement("a"),
      small = document.createElement("small");
    a.href = url.href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = l.name;
    small.textContent = l.group;
    a.append(small);
    $("#links").append(a);
  }
}
function render() {
  $("#song").textContent = state.song || "음악";
  $("#player").hidden = !state.song;
  $("#togglePlayback").textContent = state.playing ? "일시정지" : "재생";
  $("#site").hidden = !origin;
  $("#note-title").textContent = origin;
  $("#entries").replaceChildren();
  for (const item of state.entries.filter((t) => t.site === origin)) {
    const box = document.createElement("article"),
      text = document.createElement("span");
    if (item.task) {
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = item.done;
      check.setAttribute("aria-label", item.note);
      if (item.done) text.style.textDecoration = "line-through";
      check.onchange = () => change("toggle", { id: item.id });
      box.append(check);
    }
    text.textContent = item.note;
    const remove = document.createElement("button");
    remove.textContent = "삭제";
    remove.onclick = () => change("delete", { id: item.id });
    box.append(text, remove);
    $("#entries").append(box);
  }
  links();
}
const draftKey = () => JSON.stringify([base?.href, state?.account, origin]);
function remember() {
  if (state && origin) drafts.set(draftKey(), [$("textarea").value, $("#task").checked]);
}
async function refresh() {
  const ticket = ++generation;
  remember();
  $("main").hidden = true;
  $("#setup").hidden = true;
  message("");
  try {
    base = safe((await chrome.storage.local.get("url")).url);
    if (!base) throw Error("확장 버튼에서 독 주소를 입력하세요.");
    base.hash = base.search = "";
    if (!base.pathname.endsWith("/")) base.pathname += "/";
    if (!(await chrome.permissions.contains(permissions()))) {
      $("#setup").hidden = false;
      $("#address").textContent = base.href;
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || tab.incognito) throw Error("일반 창에서 이용하세요.");
    const data = await invoke("read");
    if (generation !== ticket) return;
    activeTabId = tab.id;
    origin = safe(tab.url)?.origin || "";
    state = data;
    const [text, task] = drafts.get(draftKey()) || ["", false];
    $("textarea").value = text;
    $("#task").checked = task;
    render();
    await showPositions();
    if (generation !== ticket) return;
    $("main").hidden = false;
  } catch (e) {
    if (generation === ticket) message(e.message);
  }
}
async function change(op, params = {}) {
  if (!state || $("main").inert) return;
  const ticket = generation;
  $("main").inert = true;
  try {
    await invoke(op, params);
    if (ticket !== generation) return;
    if (op === "add") {
      $("textarea").value = "";
      $("#task").checked = false;
    }
    if (["music", "togglePlayback", "previous", "next"].includes(op))
      await new Promise((r) => setTimeout(r, 400));
    await refresh();
  } catch (e) {
    message(e.message);
    if (ticket === generation) render();
  } finally {
    $("main").inert = false;
  }
}
$("form").onsubmit = (e) => {
  e.preventDefault();
  const note = $("textarea").value.trim();
  if (note) change("add", { site: origin, note, task: $("#task").checked });
};
$("input[type=search]").oninput = links;
for (const op of ["music", "previous", "next", "togglePlayback"]) $("#" + op).onclick = () => change(op);
$("#allow").onclick = async () => {
  if (await chrome.permissions.request(permissions())) await refresh();
  else message("연결 권한이 필요합니다.");
};
$("#disconnect").onclick = async () => {
  drafts.clear();
  state = null;
  $("main").hidden = true;
  await chrome.permissions.remove({ origins: permissions().origins });
  await refresh();
};
$("#refresh").onclick = refresh;
chrome.tabs.onActivated.addListener(refresh);
chrome.tabs.onUpdated.addListener((id, info) => {
  if (id === activeTabId && info.url) refresh();
});
chrome.tabs.onRemoved.addListener(refresh);
chrome.storage.onChanged.addListener((changes) => {
  if (changes.url) refresh();
});
refresh();
function positionKey() {
  return "resume:" + JSON.stringify([base?.href, state?.account]);
}
async function showPositions() {
  const key = positionKey(),
    list = (await chrome.storage.local.get(key))[key] || [];
  if (key !== positionKey()) return;
  $("#positions").replaceChildren();
  for (const row of list) {
    const url = safe(row.url);
    if (!url) continue;
    const group = document.createElement("article"),
      link = document.createElement("button"),
      del = document.createElement("button");
    link.textContent = row.title + " · " + row.percent + "%";
    link.title = url.href;
    link.onclick = async () => {
      if (!(await chrome.permissions.request({ origins: [url.protocol + "//" + url.hostname + "/*"] })))
        return message("사이트 접근 권한을 확인하세요.");
      const tab = await chrome.tabs.create({ url: url.href });
      let restored = false;
      function finish() {
        chrome.tabs.onUpdated.removeListener(check);
      }
      async function check(id, info, current = info) {
        if (id !== tab.id || info.status !== "complete" || current.url !== row.url || restored) return;
        restored = true;
        finish();
        try {
          await chrome.scripting.executeScript({
            target: { tabId: id },
            args: [row.url, row.y],
            func: (original, y) => {
              if (location.href !== original) return;
              let tries = 0;
              function place() {
                if (location.href !== original) return;
                scrollTo({ top: y, behavior: "instant" });
                if (scrollY + 3 < y && ++tries < 10) setTimeout(place, 350);
              }
              place();
            },
          });
        } catch {
          message("페이지에서 스크롤 위치를 복원할 수 없습니다.");
        }
      }
      chrome.tabs.onUpdated.addListener(check);
      setTimeout(finish, 30000);
      await check(tab.id, await chrome.tabs.get(tab.id));
    };
    del.textContent = "삭제";
    del.onclick = async () => {
      await chrome.storage.local.set({ [key]: list.filter((v) => v !== row) });
      await showPositions();
    };
    group.append(link, del);
    $("#positions").append(group);
  }
}
$("#mark-position").onclick = async () => {
  const u = safe(origin),
    id = activeTabId,
    key = positionKey();
  if (!u) return message("일반 웹페이지에서 저장하세요.");
  try {
    if (!(await chrome.permissions.request({ origins: [u.protocol + "//" + u.hostname + "/*"] })))
      return message("이 사이트의 접근 권한이 필요합니다.");
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: () => ({
        url: location.href,
        title: document.title.slice(0, 120) || location.hostname,
        y: scrollY,
        percent: Math.round(
          (100 * scrollY) / Math.max(1, document.documentElement.scrollHeight - innerHeight),
        ),
      }),
    });
    const r = out.result;
    if (
      key !== positionKey() ||
      safe(r.url)?.origin !== u.origin ||
      r.url.length > 2048 ||
      /[?&](access_token|token|code|key|password|signature)=/i.test(r.url)
    )
      throw Error();
    const list = (await chrome.storage.local.get(key))[key] || [];
    await chrome.storage.local.set({
      [key]: [r, ...list.filter((v) => safe(v.url)?.origin !== u.origin)].slice(0, 40),
    });
    await showPositions();
  } catch {
    message("현재 페이지의 주소나 접근 권한을 확인하세요.");
  }
};
