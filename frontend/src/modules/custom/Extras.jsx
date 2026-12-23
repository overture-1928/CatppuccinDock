import {ask as askUser} from "../../shared/core/confirm";
import {tr} from "../../shared/lib/locale.js";
import {View} from "../../features/studio/View"
import {apps} from "../../features/apps/catalog"
import { useState } from "react";
import { useNavigate } from "react-router";
import { useCenter } from "../../features/dock/center/useHub";

const actions = {
  bookmark:"북마크 열기",
  refresh: "새로고침",
  play: "재생 / 일시정지",
  service: "서비스 제어",
  macro: "매크로 실행",
  ai: "AI 비서",
};
export function BlockExtras({ block: b, change, children }) {
  const h = useCenter(),
    [error, fail] = useState("");
  const options =
    b.action==="bookmark"?h?.page.tabs.flatMap(t=>t.categories.flatMap(c=>c.links)):b.action === "macro" ? h?.extra.macros?.map((m) => ({ name: m.name, id: m.name })) : h?.services;
  async function resize(f) {
    if (!f) return;
    try {
      if (f.size > 8000000 || !["image/jpeg", "image/png", "image/webp"].includes(f.type)) throw Error();
      const img = await createImageBitmap(f);
      const c = document.createElement("canvas"),
        scale = Math.min(320 / img.width, 180 / img.height, 1);
      c.width = img.width * scale;
      c.height = img.height * scale;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      img.close();
      const image = c.toDataURL("image/jpeg", 0.68).split(",")[1];
      if (image.length > 42000) throw Error();
      change({ image, content: b.content || f.name.slice(0, 80) });
      fail("");
    } catch {
      fail("작은 JPEG, PNG 또는 WebP를 선택하세요.");
    }
  }
  return (
    <details className="canvas-options">
      <summary>탭 · 상세 이동 · 동작과 미디어</summary>
      {children}
      <label>
        {tr("동작")}
        <select value={b.action || ""} onChange={(e) => change({ action: e.target.value, target: "" })}>
          <option value="">{tr("없음")}</option>
          {Object.entries(actions).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {["service", "macro","bookmark"].includes(b.action) && (
        <label>
          실행 대상
          <select value={b.target || ""} onChange={(e) => change({ target: e.target.value })}>
            <option value="">{tr("선택하세요")}</option>
            {options?.map((o) => (
              <option value={o.id} key={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {b.action === "ai" && (
        <label>
          질문
          <input
            value={b.target || ""}
            maxLength={160}
            onChange={(e) => change({ target: e.target.value })}
          />
        </label>
      )}
      {b.conditional && (
        <label>
          경고 아이콘
          <select value={b.warningIcon || ""} onChange={(e) => change({ warningIcon: e.target.value })}>
            <option value="">기본 유지</option>
            {Object.entries({
              heart: "하트",
              energy: "번개",
              star: "별",
              clock: "시계",
              chart: "차트",
              server: "서버",
            }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      {b.kind === "text" && (
        <>
          <label>
            미디어
            <select value={b.format || ""} onChange={(e) => change({ format: e.target.value, image: "" })}>
              <option value="">본문</option>
              <option value="table">표</option>
              <option value="image">이미지</option><option value="query">{tr("내 앱과 검색 결과")}</option>
            </select>
          </label>
          {b.format==="query"&&<label>검색할 곳<select value={b.querySource||"all"} onChange={e=>change({querySource:e.target.value})}>
          <option value="all">{tr("전체")}</option><option value="links">{tr("북마크")}</option><option value="widgets">{tr("위젯")}</option><option value="records">앱 기록</option>
          {[...(h?.forge?.desk?.apps||[]),...apps.filter(a=>!a.local)].map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <small>본문에 검색어 또는 전체를 뜻하는 * 를 입력하세요.</small></label>}
          {b.format === "image" && (
            <label>
              이미지 첨부
              <input
                type="file"
                accept="image/jpeg,image/webp,image/png"
                onChange={(e) => resize(e.target.files[0])}
              />
              {error}
            </label>
          )}
          {b.format === "table" && <small>본문에서 줄바꿈으로 행을, 탭 또는 | 로 열을 나누세요.</small>}
        </>
      )}
    </details>
  );
}
export function Media({ block: b }) {
  if(b.format==="query")return <View config={{source:b.querySource||"all",term:b.content==="*"?"":b.content}} small/>
  return b.format === "image" ? (
    <img
      className="canvas-image"
      alt={b.content}
      src={b.image ? "data:image/jpeg;base64," + b.image : undefined}
    />
  ) : (
    <div className="canvas-sheet">
      <table>
        <tbody>
          {b.content
            .split("\n")
            .slice(0, 50)
            .map((r, i) => (
              <tr key={i}>
                {r
                  .split(/[|\t]/)
                  .slice(0, 10)
                  .map((s, j) => (
                    <td key={j}>{s}</td>
                  ))}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}
export function Action({ block: b, pages, set }) {
  const h = useCenter(),
    nav = useNavigate(),
    [error, fail] = useState("");
  async function run(e) {
    e.stopPropagation();
    if (!h) return;
    fail("");
    try {
      if(b.action==="bookmark"){
        const link=h.page.tabs.flatMap(t=>t.categories.flatMap(c=>c.links)).find(l=>l.id===b.target)
        if(!link||!/^https?:\/\//i.test(link.url))throw Error("북마크가 없거나 주소를 열 수 없습니다.")
        window.open(link.url,"_blank","noopener,noreferrer")
      }
      if (b.action === "refresh") await h.board.refresh();
      if (b.action === "play") {
        if (!h.music?.active) nav("?app=music");
        else h.music.command("togglePlayback");
      }
      if (b.action === "service") {
        h.chooseServer(b.target);
        h.setPanel(
          ["jenkins", "transmission", "zigbee"].includes(h.services.find((s) => s.id === b.target)?.provider)
            ? "운영"
            : "상태",
          b.target,
        );
      }
      if (b.action === "ai") h.askAI({ question: b.target || b.label, focus: b.server, scopes: ["servers"] });
      if (b.action === "macro") {
        const macro = h.extra.macros?.find((x) => x.name === b.target);
        if (!macro) throw Error("매크로를 선택하세요.");
        if (await askUser(macro.name + " 매크로를 실행할까요?"))
          await (await import("../../features/dock/center/Automation")).runMacro(h, nav, macro);
      }
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <div className="canvas-tabs">
      {b.jump && (
        <button
          type="button"
          disabled={!pages.includes(b.jump)}
          onClick={(e) => {
            e.stopPropagation();
            set(b.jump);
          }}
        >
          {b.jump} →
        </button>
      )}
      {b.action && (
        <button type="button" onClick={run}>
          {actions[b.action]}
        </button>
      )}
      {error && <small>{error}</small>}
    </div>
  );
}
