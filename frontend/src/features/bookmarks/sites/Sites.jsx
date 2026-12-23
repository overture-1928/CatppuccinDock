import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { ArrowUpRight, ListChecks, Signpost, Trash2 } from "lucide-react";
import { useCenter, write } from "../../dock/center/useHub";
import { Pick, Sheet } from "../../dock/panels/Shared";
import { destination, linksOf, normalize, relocate, toggleGroup, token } from "./sites";

export function QuickSites({ link, close }) {
  const { desk } = useCenter(),
    t = desk.tray;
  function run(fn) {
    close();
    fn();
  }
  if (!desk.prefs) return null;
  return (
    <>
      {desk.prefs.utility.sites?.[link.id]?.map((row, i) => (
        <button
          key={i}
          onClick={() =>
            run(() =>
              row.url.includes(token)
                ? t.open({ kind: "visit", row })
                : window.open(destination(row.url), "_blank", "noopener,noreferrer"),
            )
          }
        >
          <ArrowUpRight />
          {row.name}
        </button>
      ))}
      <button onClick={() => run(() => t.open({ kind: "site", id: link.id }))}>
        <Signpost />
        {tr("사이트 바로가기")}
      </button>
      <button onClick={() => run(() => t.toggle("links", link.id))}>
        <ListChecks />
        {tr(t.links.includes(link.id) ? "선택 해제" : "하단바에서 선택")}
      </button>
    </>
  );
}
export function Visit({ row, close }) {
  const [term, set] = useState(""),
    url = destination(row.url, term);
  return (
    <Sheet title={row.name} close={close}>
      <label>
        입력값
        <input autoFocus value={term} maxLength={400} onChange={(e) => set(e.target.value)} />
      </label>
      <small>{url || row.url}</small>
      <button
        disabled={!url}
        onClick={() => {
          window.open(url, "_blank", "noopener,noreferrer");
          close();
        }}
      >
        확인하고 이동
      </button>
    </Sheet>
  );
}
function drop(map, id) {
  const next = { ...map };
  delete next[id];
  return next;
}
export function Editor({ link, close }) {
  const h = useCenter(),
    d = h.desk,
    u = d.prefs.utility,
    id = link.id,
    group = h.settings.aliases?.[id];
  const [items, set] = useState(u.sites?.[id] || []),
    [local, own] = useState(u.local_aliases?.includes(id) || false),
    [term, keyword] = useState(Object.keys(u.keywords || {}).find((k) => u.keywords[k] === id) || ""),
    [detach, confirm] = useState(false),
    [error, warn] = useState("");
  const key = normalize(term),
    duplicate =
      Object.hasOwn(u.calls || {}, key) || (Object.hasOwn(u.keywords || {}, key) && u.keywords[key] !== id);
  function patch(index, change) {
    set(
      items.map((r, i) =>
        i === index ? { ...r, ...change } : change.primary ? { ...r, primary: false } : r,
      ),
    );
  }
  async function save() {
    const sites = drop(u.sites, id),
      keywords = Object.fromEntries(Object.entries(u.keywords || {}).filter(([, v]) => v !== id));
    if (items.length) sites[id] = items.map((r) => ({ ...r, name: r.name.trim() }));
    const local_aliases = (u.local_aliases || []).filter((v) => v !== id);
    if (local) local_aliases.push(id);
    if (await d.configure({ sites, local_aliases, keywords: key ? { ...keywords, [key]: id } : keywords }))
      close();
  }
  return (
    <>
      <small>
        {link.path} · {link.url}
      </small>
      <label>
        {tr("개인 호출명")}
        <input
          value={term}
          onChange={(e) => keyword(e.target.value)}
          placeholder="검색할 때 쓸 짧은 이름"
          maxLength={80}
        />
      </label>
      {duplicate && <small role="alert">다른 북마크에서 이미 쓰는 이름입니다.</small>}
      {group && (
        <div className="hz-box">
          <label className="hz-line">
            <input type="checkbox" checked={local} onChange={(e) => own(e.target.checked)} />이 위치의 이름과
            아이콘은 따로 관리
          </label>
          <small>주소는 모든 별칭과 함께 바뀝니다. 분리하면 현재 주소의 사본이 남습니다.</small>
          <div className="hz-line">
            <button
              disabled={d.saving}
              onClick={async () => {
                if (!detach) return confirm(true);
                try {
                  await write("sites/" + encodeURIComponent(id) + "/detach", { group });
                  await h.refreshSettings();
                  confirm(false);
                } catch (e) {
                  warn(e.message);
                }
              }}
            >
              {detach ? "이 별칭만 분리 확인" : "별칭 분리"}
            </button>
            {detach && <button onClick={() => confirm(false)}>{tr("취소")}</button>}
          </div>
        </div>
      )}
      <small>
        관리 화면이나 문서 주소를 추가하세요. 주소에 <code>{token}</code>을 넣으면 열 때 값을 입력할 수
        있어요.
      </small>
      {items.map((r, i) => (
        <div key={i} className="hz-box">
          <div className="hz-line">
            <input
              aria-label={"바로가기 이름 " + (i + 1)}
              value={r.name}
              placeholder="관리 화면"
              maxLength={80}
              onChange={(e) => patch(i, { name: e.target.value })}
            />
            <button
              aria-label={i + 1 + "번 바로가기 삭제"}
              onClick={() => set(items.filter((_, j) => j !== i))}
            >
              <Trash2 size={14} />
            </button>
          </div>
          <input
            aria-label={"바로가기 주소 " + (i + 1)}
            value={r.url}
            placeholder="https://example.org/issues/{value}"
            maxLength={2048}
            onChange={(e) => patch(i, { url: e.target.value.trim() })}
          />
          {r.url && !destination(r.url, "1") && (
            <small role="alert">
              인증 정보가 없는 HTTP 주소인지 확인하세요. 입력칸은 경로나 검색어에 넣어 주세요.
            </small>
          )}
          {r.url.includes(token) && (
            <label className="hz-line">
              <input
                type="checkbox"
                checked={!!r.primary}
                onChange={(e) => patch(i, { primary: e.target.checked })}
              />
              북마크를 누르면 입력창부터 열기
            </label>
          )}
        </div>
      ))}
      <div className="hz-line">
        <button disabled={items.length >= 20} onClick={() => set([...items, { name: "", url: "" }])}>
          바로가기 추가
        </button>
        <button
          className="hz-accent"
          disabled={d.saving || duplicate || items.some((r) => !r.name.trim() || !destination(r.url, "1"))}
          onClick={save}
        >
          {tr("저장")}
        </button>
      </div>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
export function Sites() {
  const h = useCenter(),
    links = linksOf(h.raw),
    [id, set] = useState(""),
    link = links.find((l) => l.id === id);
  return (
    <div className="dk-body">
      <Pick
        label="대상 북마크"
        value={id}
        set={set}
        empty="북마크 선택"
        items={links.map((l) => ({ ...l, name: l.path + " / " + l.name }))}
      />
      {link && <Editor key={id} link={link} close={() => set("")} />}
    </div>
  );
}
export function Relocate() {
  const h = useCenter(),
    links = linksOf(h.raw),
    [from, a] = useState(""),
    [to, b] = useState(""),
    [review, preview] = useState(null),
    [ids, pick] = useState([]),
    [busy, wait] = useState(false),
    [message, tell] = useState("");
  function change(set, value) {
    set(value);
    preview(null);
    pick([]);
    tell("");
  }
  async function submit() {
    wait(true);
    try {
      const changes = Object.fromEntries(
        review.filter((r) => ids.includes(r.id)).map((r) => [r.id, { before: r.url, after: r.next }]),
      );
      const result = await write("sites/relocate", { changes });
      h.rememberMove(result.undo_id);
      preview(null);
      pick([]);
      await h.reloadPortal();
      tell(result.changed + "개 주소를 변경했습니다. 독에서 Ctrl+Z로 되돌릴 수 있어요.");
    } catch (e) {
      tell(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="dk-body">
      <small>입력한 도메인과 포트, 경로 아래의 개인 링크만 바꿉니다. 쿼리와 문서 내 위치는 유지됩니다.</small>
      <div className="or-pair">
        <label>
          이전 주소
          <input
            value={from}
            placeholder="https://old.example.org/app"
            onChange={(e) => change(a, e.target.value)}
          />
        </label>
        <label>
          {tr("새 주소")}
          <input
            value={to}
            placeholder="https://new.example.org"
            onChange={(e) => change(b, e.target.value)}
          />
        </label>
      </div>
      <button
        disabled={!from || !to || busy}
        onClick={() => {
          const rows = relocate(links, from, to);
          preview(rows);
          pick(rows?.map((l) => l.id) || []);
          tell(
            !rows
              ? "쿼리와 #을 제외한 전체 주소를 입력하세요."
              : !rows.length
                ? "일치하는 변경 사항이 없습니다."
                : "",
          );
        }}
      >
        주소 대조
      </button>
      {!!review?.length && (
        <>
          <div className="hz-scroll">
            {review.map((r) => (
              <label key={r.id} className="hz-box">
                <span>
                  <input
                    type="checkbox"
                    checked={ids.includes(r.id)}
                    onChange={() => pick(toggleGroup(ids, r.id, h.settings.aliases || {}, review))}
                  />{" "}
                  {r.path} / {r.name}
                </span>
                <small>{r.url}</small>
                <span>→ {r.next}</span>
              </label>
            ))}
          </div>
          <button className="hz-accent" disabled={!ids.length || ids.length > 500 || busy} onClick={submit}>
            {ids.length > 500 ? "한 번에 500개까지 선택하세요" : ids.length + "개 주소 이전"}
          </button>
        </>
      )}
      {message && <output>{message}</output>}
    </div>
  );
}
