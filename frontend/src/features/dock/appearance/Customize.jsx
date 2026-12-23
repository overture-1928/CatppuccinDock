import { FolderSettings } from "../../bookmarks/folders/FolderDesk";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import {PluginCheck} from "../../widgets/templates/PluginCheck"
import { Routines, Routes } from "./Scenes";
import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trash2, ArrowUpRight } from "lucide-react";
import { ConnectionForm } from "../../integrations/ConnectionForm";
import { template, customizable } from "../../../modules/custom/templates";
import { api } from "../../../shared/lib/api.js";
import { useCenter, write } from "../center/useHub";

export function Remove({ label, onClick, confirm = false }) {
  const [ask, set] = useState(false);
  return ask ? (
    <>
      <button className="danger" onClick={onClick}>
        삭제 확인
      </button>
      <button onClick={() => set(false)}>{tr("취소")}</button>
    </>
  ) : (
    <button
      title={label + " 삭제"}
      aria-label={label + " 삭제"}
      onClick={confirm ? () => set(true) : onClick}
    >
      <Trash2 size={14} />
    </button>
  );
}
function Saved({ group, children }) {
  const { settings, save } = useCenter();
  const rows = settings[group];
  return rows.map((row) => (
    <div className="hc-row" key={row.name || row.ids.join()}>
      {children(row)}
      <Remove
        label={row.name || "스택"}
        onClick={() =>
          save({
            [group]: rows.filter((v) => v !== row),
            ...(group === "presets"
              ? { schedules: settings.schedules.filter((r) => r.preset !== row.name) }
              : {}),
          })
        }
      />
    </div>
  ));
}
export function Picker({ label, items, value, onChange, placeholder = "선택하세요" }) {
  const id = useId();
  return (
    <div style={{ minWidth: 0 }}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {items.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </div>
  );
}
export function Multi({ items, value, set, limit = 64 }) {
  return (
    <div className="hc-list">
      {items.length === 0 ? (
        <small>선택할 항목이 없습니다.</small>
      ) : (
        items.map((w) => (
          <label key={w.id}>
            <input
              type="checkbox"
              checked={value.includes(w.id)}
              disabled={!value.includes(w.id) && value.length >= limit}
              onChange={(e) => set(e.target.checked ? [...value, w.id] : value.filter((id) => id !== w.id))}
            />
            {w.name}
          </label>
        ))
      )}
    </div>
  );
}
const sizes = { desktop: "데스크톱", tablet: "태블릿", mobile: "모바일" };
export function Layout() {
  const h = useCenter();
  const { settings: s, save, size, board, widgets, perform, footerItems } = h;
  const { query, update } = board.bookmarks;
  const [name, title] = useState("");
  const [ids, choose] = useState([]);
  const [every, rotate] = useState(0);
  const tiles = query.data?.tiles || [];
  const free = widgets.filter((w) => !s.stacks.some((v) => v.ids.includes(w.id)));
  const apply = (p) =>
    perform(
      () =>
        update.mutateAsync({
          revision: query.data.revision,
          tiles: p.tiles.filter(
            (t) => !t.i.startsWith("widget-") || widgets.some((w) => "widget-" + w.id === t.i),
          ),
        }),
      "배치를 적용했습니다.",
    );
  const placed = ids.some((id) => tiles.some((t) => t.i === "widget-" + id));
  return (
    <>
      <h3>{tr("북마크 화면")}</h3>
      {!tiles.length&&<button onClick={()=>h.forge.setJump({panel:"배치",section:"목적별 체험 독"})}>예시로 배치 시작하기</button>}
      {[
        ["fixed", "독 높이 고정 · 위젯을 페이지로 나눠 보기"],
        ["focus", "집중 모드 · 상단바와 하단바 자동 숨김"],
        ["devices", "기기별 위젯 배치 · 현재 " + sizes[size]],
        ["edge", "넓은 화면에서 독 센터 버튼 이름 표시"],
      ].map(([key, label]) => (
        <label key={key}>
          <input type="checkbox" checked={s[key]} onChange={() => save({ [key]: !s[key] })} />
          {label}
        </label>
      ))}
      <small>
        기기별 배치를 켜면 공통 배치에서 시작합니다. 변경 사항은 화면 너비에 따라 모바일, 태블릿, 데스크톱에
        따로 저장됩니다.
      </small>
      <Routines />
      <h3>{tr("하단바 자동 표시")}</h3>
      <div className="hc-row">
        {[
          ["music", "음악 앱 재생 제어"],
          ["status", "서비스 상태"],
          ["automation", "자동화 현황"],
        ].map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={footerItems.includes(key)}
              onChange={(e) => {
                const next = e.target.checked
                  ? [...footerItems, key]
                  : footerItems.filter((id) => id !== key);
                save({ footer: !!next.length, footer_items: next });
              }}
            />
            {label}
          </label>
        ))}
      </div>
      <small>북마크 위젯은 편집할 때 각 위젯의 하단바 버튼으로 따로 표시하거나 숨길 수 있습니다.</small>
      <h3>{tr("배치 프리셋")}</h3>
      <form
        className="hc-row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await save({ presets: [...s.presets, { name: name.trim(), tiles }] })) title("");
        }}
      >
        <input
          aria-label="프리셋 이름"
          placeholder="예) 서버 점검"
          required
          value={name}
          maxLength={80}
          onChange={(e) => title(e.target.value)}
        />
        <button className="hc-main" disabled={!query.data || !name.trim() || update.isPending}>
          현재 배치 저장
        </button>
      </form>
      <Saved group="presets">
        {(p) => (
          <>
            <strong>
              {p.name} · {p.tiles.length}{tr("개")}
            </strong>
            <button disabled={!query.data || update.isPending} onClick={() => apply(p)}>
              {tr("적용")}
            </button>
          </>
        )}
      </Saved>
      <h3>{tr("위젯 스택")}</h3>
      <small>
        북마크에 배치한 위젯 하나를 포함해 선택하세요. 한 자리에서 화살표나 좌우 스와이프로 넘길 수 있습니다.
        배치 편집 중에는 원래 위치가 보입니다.
      </small>
      <Saved group="stacks">
        {(p) => (
          <strong>
            {p.ids.map((id) => widgets.find((w) => w.id === id)?.name || "사용 중지").join(" / ")} ·{" "}
            {p.every ? p.every + "초" : "수동"}
          </strong>
        )}
      </Saved>
      <Multi
        items={free.map((w) => ({
          ...w,
          name: w.name + (tiles.some((t) => t.i === "widget-" + w.id) ? " · 배치됨" : ""),
        }))}
        value={ids}
        set={choose}
        limit={12}
      />
      <div className="hc-row">
        <select aria-label="자동 전환 주기" value={every} onChange={(e) => rotate(Number(e.target.value))}>
          {[0, 5, 10, 30, 60, 300].map((v) => (
            <option key={v} value={v}>
              {v ? v + "초마다 전환" : "수동 전환"}
            </option>
          ))}
        </select>
        <button
          disabled={ids.length < 2 || !placed}
          onClick={async () => {
            if (await save({ stacks: [...s.stacks, { ids, every }] })) choose([]);
          }}
        >
          스택 만들기
        </button>
      </div>
    </>
  );
}
export function Bookmarks() {
  const { settings: s, save, links, widgets } = useCenter();
  const [link, select] = useState(""),
    [widget, connect] = useState("");
  return (
    <>
      <Routes />
      <h3>{tr("스마트 북마크")}</h3>
      <small>북마크에 마우스를 올리거나 키보드로 이동하면 연결한 위젯의 최신 정보가 표시됩니다.</small>
      <div className="hc-pair">
        <Picker label="북마크 선택" items={links} value={link} onChange={select} />
        <Picker label="미리 볼 위젯" items={widgets} value={widget} onChange={connect} />
      </div>
      <button
        className="hc-main"
        disabled={!link || !widget}
        onClick={() => save({ smart: { ...s.smart, [link]: widget } })}
      >
        미리보기 연결
      </button>
      {Object.entries(s.smart).map(([id, target]) => {
        const label = links.find((l) => l.id === id)?.name ?? "삭제된 북마크";
        return (
          <div className="hc-row" key={id}>
            <strong>
              {label} → {widgets.find((w) => w.id === target)?.name || "사용 중지"}
            </strong>
            <Remove
              label={label}
              onClick={() => {
                const smart = { ...s.smart };
                delete smart[id];
                save({ smart });
              }}
            />
          </div>
        );
      })}
      <FolderSettings/>
    </>
  );
}
export function Templates() {
  const { settings: s, save, widgets, board, setPanel } = useCenter();
  const [name, title] = useState(""),
    [id, choose] = useState("");
  const catalog = board.catalog.data || {};
  const [mapping,swap]=useState({})
  const options = widgets.filter(
    (w) => w.widget_type === "custom.canvas" || customizable(w.widget_type, catalog),
  );
  const w = options.find((w) => w.id === id);
  return (
    <>
      <h3>{tr("내 위젯 템플릿")}</h3>
      <small>
        항목과 표시 방식을 복사해 둡니다. 커스텀 위젯 만들기에서 템플릿을 불러와 다른 서버에 연결할 수
        있습니다.
      </small>
      <Picker label="원본 위젯" items={options} value={id} onChange={choose} />
      <div className="hc-row">
        <input
          aria-label="템플릿 이름"
          placeholder="템플릿 이름"
          maxLength={80}
          value={name}
          onChange={(e) => title(e.target.value)}
        />
        <button
          className="hc-main"
          disabled={!w || !name.trim()}
          onClick={async () => {
            if (await save({ templates: [...s.templates, { name, config: template(w, catalog) }] }))
              title("");
          }}
        >
          템플릿 저장
        </button>
      </div>
      <Saved group="templates">
        {(t) => (
          <>
            <strong>
              {t.name} · 항목 {t.config.blocks.length}{tr("개")}
            </strong>
            {[...new Set(t.config.blocks.map(b=>b.server).filter(Boolean))].map(id=>{
              const kind=t.config.blocks.find(b=>b.server===id).kind
              const conns=Object.values(catalog).find(s=>s.module===kind)?.connections||{}
              return !!Object.keys(conns).length&&<select aria-label={t.name+" 서버 변경"} key={id} value={mapping[id]||id} onChange={e=>swap({...mapping,[id]:e.target.value})}>{Object.entries(conns).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
            })}
            <button
              disabled={!catalog["custom.canvas"] || board.count >= 48 || !board.bookmarks.query.data}
              onClick={() => {
                setPanel("");
                board.showWidgets(false);
                board.setIntent({
                  action: "create",
                  picker: {
                    bookmark: true,
                    seed: {
                      id: null,
                      widget_type: "custom.canvas",
                      title: t.name,
                      config: {...t.config,blocks:t.config.blocks.map(b=>({...b,server:mapping[b.server]||b.server}))},
                      enabled: true,
                      schema_version: 1,
                      source_id: null,
                      integration_id: null,
                      layout: { x: 0, y: 0, w: 6, h: 4 },
                    },
                  },
                });
              }}
            >
              북마크에 추가
            </button>
          </>
        )}
      </Saved>
      <button
        onClick={() => {
          setPanel("");
          board.showWidgets(true);
        }}
      >
        위젯 탭으로 이동 <ArrowUpRight size={14} />
      </button>
    </>
  );
}
export function Plugins() {
  const { settings: s, save, perform, setPanel, board } = useCenter();
  const [source, type] = useState(""),
    [target, open] = useState(null);
  if (target)
    return (
      <>
        <h3>{target.name}</h3>
        <ConnectionForm
          provider="jsonapi"
          preset={{ base_url: target.url, name: target.name, scope: target.path }}
          done={(server) => {
            open(null);
            setPanel("");
            board.showWidgets(false);
            board.setIntent({
              action: "create",
              picker: { type: "jsonapi.summary", connection: server.id, bookmark: true },
            });
          }}
          cancel={() => open(null)}
        />
      </>
    );
  return (
    <>
      <h3>{tr("플러그인 관리")}</h3>
      <small>
        앱은 앱 탭에서 열 수 있고 서비스는 JSON API 연결을 만듭니다. 주소를 먼저 확인하세요. 인증 정보는 연결
        화면에서만 입력하세요.
      </small>
      <Saved group="plugins">
        {(p) => (
          <>
            <div>
              <strong>{p.name}</strong>
              <small>{p.url}</small>
            </div>
            <button onClick={() => type(JSON.stringify(p, null, 2))}>JSON</button>
            {p.type === "app" ? (
              <a target="_blank" rel="noopener noreferrer" href={p.url}>
                {tr("실행")}
              </a>
            ) : (
              <button
                disabled={
                  !board.catalog.data?.["jsonapi.summary"] || !board.bookmarks.query.data || board.count >= 48
                }
                onClick={() => open(p)}
              >
                {tr("연결")}
              </button>
            )}
          </>
        )}
      </Saved>
      <div className="hc-row">
        <button
          onClick={() =>
            type(JSON.stringify({ type: "app", name: "내 앱", url: "https://example.org/" }, null, 2))
          }
        >
          앱 예시
        </button>
        <button
          onClick={() =>
            type(
              JSON.stringify(
                { type: "service",version:"1.0.0",shape:{value:"number"},permissions:["read-json"], name: "내 서비스", url: "https://example.org/stats", path: "data.value" },
                null,
                2,
              ),
            )
          }
        >
          서비스 예시
        </button>
      </div>
      <label>
        플러그인 JSON
        <textarea rows={6} value={source} onChange={(e) => type(e.target.value)} />
      </label>
      <PluginCheck source={source} reset={()=>type("")}/>
      <button
        className="hc-main"
        disabled={!source.trim()}
        onClick={async () => {
          let p;
          try {
            p = JSON.parse(source);
          } catch {
            return perform(() => {
              throw Error("JSON 형식을 확인하세요.");
            });
          }
          if (await save({ plugins: [...s.plugins, p] })) type("");
        }}
      >
        플러그인 설치
      </button>
    </>
  );
}
export function Transfer() {
  const { owner, links, perform, page } = useCenter();
  const sessions = useQuery({
    queryKey: ["hub-sessions", owner],
    queryFn: () => api("account/sessions?limit=50"),
    staleTime: 0,
  });
  const [recipient, to] = useState(""),
    [url, address] = useState(""),
    [message, body] = useState("");
  return (
    <>
      <h3>{tr("내 기기로 보내기")}</h3>
      <small>같은 계정으로 로그인한 기기의 알림 센터에 전달됩니다.</small>
      {sessions.error && <p role="alert">{sessions.error.message}</p>}
      <Picker
        label="받을 기기"
        placeholder="내 모든 기기"
        value={recipient}
        onChange={to}
        items={(sessions.data?.items ?? []).map((d) => ({
          id: d.id,
          name:
            d.label +
            (sessions.data.current_session.id === d.id ? " · 현재" : "") +
            " · " +
            new Date(d.last_seen_at * 1000).toLocaleString(displayLocale(), {
              timeZone: page.clock.timezone || "Asia/Seoul",
            }),
        }))}
      />
      <Picker
        label="북마크에서 가져오기"
        items={links}
        value={links.find((l) => l.url === url)?.id || ""}
        onChange={(id) => {
          const l = links.find((l) => l.id === id);
          body(l?.title || "");
          address(l?.url || "");
        }}
      />
      <label>
        링크 (선택)
        <input type="url" value={url} onChange={(e) => address(e.target.value)} placeholder="https://" />
      </label>
      <label>
        {tr("메모")}
        <textarea value={message} rows={4} maxLength={1500} onChange={(e) => body(e.target.value)} />
      </label>
      <button
        className="hc-main"
        disabled={!message.trim() && !url.trim()}
        onClick={async () => {
          if (
            await perform(
              () => write("send", { message: message.trim() || url, url: url || null, recipient }),
              "보냈습니다.",
            )
          ) {
            body("");
            address("");
          }
        }}
      >
        보내기
      </button>
    </>
  );
}
