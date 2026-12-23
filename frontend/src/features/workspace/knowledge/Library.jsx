import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import {Activity} from "../teams/Activity"
import {Related} from "../../studio/systems/Systems"
import {Inside} from "../../operations/services/OperationsPlus"
import { BookmarkAssist } from "./Knowledge";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { PinnedWidget } from "../../dock/layout/HomeLayout";
import { apps } from "../../apps/catalog";
import { useOps } from "../../dock/center/Desk";
import { Picker, Remove } from "../../dock/appearance/Customize";
import { appUrl } from "../../../shared/lib/navigation";
import { typedTags } from "../../bookmarks/bookmarkAnnotations";
import { Tag, ArrowUpRight, ArrowDownToLine } from "lucide-react";

export const timeLabel = (at) => (at ? new Date(at * 1000).toLocaleString(displayLocale()) : "기록 없음");
export const tagList = typedTags;
function TagEditor({ link }) {
  const h = useCenter(),
    ex = h.extra,
    id = link.id;
  const [text, set] = useState(ex.tags?.[id]?.join(", ") || "");
  const [note, change] = useState(ex.notes?.[id] || "");
  const tags = tagList(text);
  return (
    <>
      <label>
        {tr("태그")}
        <input value={text} onChange={(e) => set(e.target.value)} placeholder="서버, 업무, 자주 쓰는 곳" />
      </label>
      <label>
        {tr("관련 메모")}
        <textarea
          value={note}
          maxLength={2000}
          onChange={(e) => change(e.target.value)}
          placeholder="점검 방법이나 참고 사항"
          rows={3}
        />
      </label>
      <button
        className="hc-main"
        disabled={tags.length > 20 || tags.some((t) => Array.from(t).length > 30)}
        onClick={() => h.saveExtra({ tags: { ...ex.tags, [id]: tags }, notes: { ...ex.notes, [id]: note } })}
      >
        태그와 메모 저장
      </button>
    </>
  );
}

import { ServiceProfile } from "../../operations/services/Services";
export function Inspector() {
  const h = useCenter(),
    ops = useOps(),
    link = h.links.find((l) => l.id === h.detail);
  const [widget, pick] = useState(h.settings.smart[h.detail] || "");
  if (!link) return <p>북마크가 이동되었거나 삭제되었습니다.</p>;
  const info = ops.data?.states[link.id];
  const current = h.widgets.find((w) => w.id === h.settings.smart[link.id]);
  const service = h.services.find((s) => s.id === current?.integration_id);
  const events = h.events.filter(
    (e) => e.message.includes(link.title) || (service && e.message.includes(service.name)),
  );
  return (
    <>
      {h.desk.prefs&&<Activity key={"activity-"+link.id} link={link} service={service} events={events}/>}
      {!link.managed && <BookmarkAssist link={link} />}
      {service&&<details><summary>서비스 지표 · 로그 · 점검 작업</summary><Related server={service}/></details>}
      <a className="hc-link" href={link.url} target="_blank" rel="noopener noreferrer">
        <strong>
          {link.title} {tr("열기")} <ArrowUpRight size={15} />
        </strong>
        <small>{link.url}</small>
      </a>
      <div className="hc-row">
        <strong>{{ up: "정상", auth: "인증 필요", down: "응답 없음" }[info?.state] || "상태 미확인"}</strong>
        <small>
          {timeLabel(info?.at)} · 방문 {ops.data?.visits[link.id] || 0}{tr("회")}
        </small>
      </div>
      <div className="hc-row"><button onClick={()=>h.askAI({question:link.title+" 페이지를 요약해 줘",focus:link.id,scopes:["bookmarks","pages"]})}>AI 요약</button><button onClick={()=>h.askAI({mode:"inbox",question:link.title,focus:link.id,scopes:["bookmarks","pages"],url:link.url})}>AI 분류</button></div>
      <Inside link={link}/>
      <ServiceProfile link={link} key={"profile-"+link.id} />
      {current && (
        <section className="service-view">
          <h3>{current.name}</h3>
          <PinnedWidget
            entry={{ item: current, spec: h.board.catalog.data[current.widget_type], name: current.name }}
            owner={h.owner}
            zone={h.page.clock.timezone}
            full
            editing
            open={null}
            setOpen={() => {}}
          />
        </section>
      )}
      <div className="hc-row">
        <Picker label="연결 위젯" items={h.widgets} value={widget} onChange={pick} placeholder="연결 없음" />
        <button
          onClick={() => {
            const smart = { ...h.settings.smart };
            if (widget) smart[link.id] = widget;
            else delete smart[link.id];
            h.save({ smart });
          }}
        >
          연결 적용
        </button>
      </div>
      <details>
        <summary>상태 기록과 활동</summary>
        {!info && !events.length && <small>이 북마크와 연관된 기록이 없습니다.</small>}
        {[...(info?.history ?? [])].reverse().map((v) => (
          <small key={v.at}>
            {timeLabel(v.at)} · {v.state} {v.ms != null ? v.ms + " ms" : ""}
          </small>
        ))}
        {events.slice(0, 10).map((e) => (
          <small key={e.id}>
            {timeLabel(e.at)} · {e.message}
          </small>
        ))}
      </details>
      <TagEditor link={link} key={"tags-"+link.id} />
    </>
  );
}

function matchingLinks(h, data, rule) {
  const domain = rule.domain.toLowerCase();
  return h.links.filter((link) => {
    if (rule.tag && !h.extra.tags[link.id]?.includes(rule.tag)) return false;
    if (domain) {
      let host;
      try {
        host = new URL(link.url).hostname;
      } catch {
        return false;
      }
      if (host !== domain && !host.endsWith("." + domain)) return false;
    }
    if ((data?.visits[link.id] ?? 0) < rule.visits) return false;
    if (!rule.state) return true;
    return rule.state === "favorite" ? link.favorite : data?.states[link.id]?.state === rule.state;
  });
}

export function BookTools() {
  const h = useCenter(),
    { extra: s } = h;
  const [id, pick] = useState("");
  const ops = useOps();
  const collections = s.collections ?? [],
    engines = s.engines ?? [];
  const link = h.links.find((l) => l.id === id);
  const field = (key, list, r) => h.saveExtra({ [key]: list.filter((v) => v !== r) });
  return (
    <>
      <details>
        <summary>태그 · 스마트 카테고리 · {collections.length}</summary>
        <small>
          북마크를 우클릭하거나 Alt를 누른 채 클릭하면 바로 편집합니다. 검색창에 #태그를 입력해 찾으세요.
        </small>
        <label>
          <input
            type="checkbox"
            checked={!!s.inspect}
            onChange={(e) => h.saveExtra({ inspect: e.target.checked })}
          />
          링크를 누르면 서비스 상세 먼저 열기
        </label>
        <Picker label="태그를 편집할 북마크" items={h.links} value={id} onChange={pick} />
        {link && <TagEditor key={id} link={link} />}
        {collections.map((r, i) => {
          const matches = matchingLinks(h, ops.data, r);
          return (
            <div key={i} className="hc-row">
              <button
                disabled={!matches.length}
                onClick={() => h.setFolder({ smart:true, name: r.name, ids: matches.map((l) => l.id) })}
              >
                {r.name} · {matches.length}
              </button>
              <small>
                {[r.tag && "#" + r.tag, r.domain, r.visits > 0 && r.visits + "회 이상", r.state]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              <Remove label={r.name} onClick={() => field("collections", collections, r)} />
            </div>
          );
        })}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget,
              r = Object.fromEntries(new FormData(form));
            r.visits = Number(r.visits);
            r.tag = r.tag.replace(/^#/, "");
            if (await h.saveExtra({ collections: [...collections, r] })) form.reset();
          }}
        >
          <label>
            카테고리 이름
            <input name="name" required maxLength={80} />
          </label>
          <div className="hc-pair">
            <label>
              태그 조건
              <input name="tag" maxLength={30} />
            </label>
            <label>
              도메인과 하위 도메인
              <input name="domain" placeholder="example.com" />
            </label>
          </div>
          <div className="hc-pair">
            <label>
              {tr("최소 방문 횟수")}
              <input type="number" name="visits" min={0} defaultValue={0} />
            </label>
            <label>
              상태 조건
              <select name="state">
                <option value="">{tr("전체")}</option>
                <option value="up">{tr("정상")}</option>
                <option value="down">{tr("응답 없음")}</option>
                <option value="favorite">{tr("즐겨찾기")}</option>
              </select>
            </label>
          </div>
          <button className="hc-main">
            <Tag size={14} />
            스마트 카테고리 추가
          </button>
        </form>
      </details>
      <details>
        <summary>검색 명령어 · {engines.length}</summary>
        <small>주소 뒤에 검색어가 붙습니다. 기본 명령어로 !yt와 !gh를 쓸 수 있습니다.</small>
        {engines.map((r) => (
          <div className="hc-row" key={r.key}>
            <strong>
              !{r.key} · {r.name}
            </strong>
            <Remove label={r.name} onClick={() => field("engines", engines, r)} />
          </div>
        ))}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget,
              r = Object.fromEntries(new FormData(form));
            if (await h.saveExtra({ engines: [...engines.filter((x) => x.key !== r.key), r] })) form.reset();
          }}
        >
          <div className="hc-pair">
            <label>
              명령어
              <input name="key" placeholder="pve" required pattern="[a-z][a-z0-9\\-]{0,14}" />
            </label>
            <label>
              검색 이름
              <input name="name" placeholder="서버" required />
            </label>
          </div>
          <label>
            검색 주소
            <input type="url" name="url" required placeholder="https://example.org/search?q=" />
          </label>
          <button>명령어 저장</button>
        </form>
      </details>
      <details>
        <summary>{tr("브라우저 확장 프로그램")}</summary>
        <small>사이드바는 북마크 → 사이트별 개인 메모에서 사용을 허용한 후 독을 연 탭에 연결합니다.</small>
        <small>
          압축을 풀고 Chromium 확장 프로그램 관리의 개발자 모드에서 ‘압축 해제된 확장 프로그램 로드’를
          선택하세요. 확장 프로그램 설정에 아래 독 주소를 한 번 저장하세요.
        </small>
        <input aria-label={tr("확장 프로그램용 독 주소")} readOnly value={appUrl()} onFocus={(e) => e.target.select()} />
        <a className="hc-link" download href={appUrl("api/hub/extension")}>
          <ArrowDownToLine size={16} /> 확장 프로그램 내려받기
        </a>
      </details>
    </>
  );
}

export function Collections() {
  const h = useCenter(),
    ops = useOps();
  return (
    <>
      {h.extra.collections.map((r, i) => {
        const links = matchingLinks(h, ops.data, r);
        return (
          <button
            key={i}
            disabled={!links.length}
            onClick={() => h.setFolder({ smart:true, name: r.name, ids: links.map((l) => l.id) })}
          >
            {r.name} · {links.length}
          </button>
        );
      })}
    </>
  );
}

export function Clips() {
  const h = useCenter(),
    [text, set] = useState(""),
    [error, fail] = useState("");
  const q = useQuery({ queryKey: ["clips", h.owner], queryFn: () => api("hub/clips") });
  async function add(value, kind) {
    if (!value.trim()) return;
    fail("");
    if (
      await h.perform(async () => {
        await write("clips", { value, kind: kind || (/^https?:\/\/\S+$/i.test(value) ? "url" : "text") });
        await q.refetch();
      })
    )
      set("");
  }
  function image(file) {
    if (!file) return;
    if (file.size > 400000 || !/^image\/(png|jpeg|webp)$/.test(file.type)) {
      fail("400 KB 이하의 PNG, JPEG, WebP 파일을 선택하세요.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => add(reader.result.split(",")[1], "image");
    reader.readAsDataURL(file);
  }
  return (
    <details>
      <summary>임시 보관함 · {Object.keys(q.data ?? {}).length}</summary>
      <textarea
        rows={3}
        aria-label="임시 보관 내용"
        placeholder="텍스트, 링크, 이미지를 붙여넣거나 끌어오세요."
        value={text}
        onChange={(e) => set(e.target.value)}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault();
            image(e.clipboardData.files[0]);
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const d = e.dataTransfer;
          if (d.files.length) image(d.files[0]);
          else add(d.getData("text/uri-list") || d.getData("text/plain"));
        }}
      />
      <div className="hc-row">
        <input
          type="file" aria-label={tr("임시 보관할 이미지")}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => image(e.target.files[0])}
        />
        <button disabled={!text.trim()} onClick={() => add(text)}>
          보관
        </button>
      </div>
      {error && <small role="alert">{error}</small>}
      {Object.entries(q.data ?? {})
        .sort((a, b) => b[1].at - a[1].at)
        .map(([key, r]) => (
          <div className="hc-card" key={key}>
            {r.kind === "image" ? (
              <a download="clip.jpg" href={"data:image/jpeg;base64," + r.value}>
                <img width="125" src={"data:image/jpeg;base64," + r.value} alt="저장 이미지" />
              </a>
            ) : (
              <p>{r.value}</p>
            )}
            <div className="hc-row">
              <small>{timeLabel(r.at)}</small>
              {r.kind === "url" ? (
                <button
                  onClick={() => {
                    h.setPanel("");
                    h.quickAdd({ kind: "bookmark", url: r.value });
                  }}
                >
                  북마크로 저장
                </button>
              ) : (
                r.kind === "text" && (
                  <button
                    onClick={() => h.perform(() => navigator.clipboard.writeText(r.value), "복사했습니다.")}
                  >
                    {tr("복사")}
                  </button>
                )
              )}
              <Remove
                label="보관 항목"
                onClick={() =>
                  h.perform(async () => {
                    await write("clips/" + key, undefined, "DELETE");
                    await q.refetch();
                  })
                }
              />
            </div>
          </div>
        ))}
    </details>
  );
}

export function LayoutHistory() {
  const h = useCenter(),
    ops = useOps();
  const history = ops.data?.layouts[h.device || "default"] ?? [],
    { query, update } = h.board.bookmarks;
  const name = (id) =>
    apps.find((a) => a.id === id)?.name || h.widgets.find((w) => "widget-" + w.id === id)?.name;
  return (
    <details>
      <summary>배치 변경 이력 · {history.length}</summary>
      <small>현재 기기의 이전 배치 최대 15개를 남깁니다. 삭제된 위젯은 제외됩니다.</small>
      {history.map((r) => (
        <div key={r.at} className="hc-card">
          <div className="hc-row">
            <strong>{timeLabel(r.at)}</strong>
            <button
              disabled={!query.data || update.isPending}
              onClick={() =>
                h.perform(async () => {
                  await update.mutateAsync({
                    revision: query.data.revision,
                    tiles: r.tiles.filter((t) => name(t.i)),
                  });
                  await ops.refetch();
                }, "배치를 복원했습니다.")
              }
            >
              이 배치 복원
            </button>
          </div>
          <div className="grid-thumb">
            {r.tiles.map((t) => (
              <div
                key={t.i}
                style={{ gridColumn: t.x + 1 + " / span " + t.w, gridRow: t.y + 1 + " / span " + t.h }}
              >
                {name(t.i) || "삭제됨"}
              </div>
            ))}
          </div>
        </div>
      ))}
    </details>
  );
}
const defaultStyle = { radius: 6, opacity: 100, shadow: 0, gap: 8, font: "기본" };
export function AdvancedTheme() {
  const h = useCenter();
  const s = h.stylePreview ?? h.extra.styles ?? defaultStyle;
  async function store(styles) {
    if (await h.saveExtra({ styles })) h.setStylePreview(null);
  }
  const update = (p) => {
    const next = { ...s, ...p };
    h.setStylePreview(next);
  };
  return (
    <details>
      <summary>{tr("패널과 글꼴")}</summary>
      {Object.entries({
        radius: ["모서리", 0, 32],
        opacity: ["불투명도", 40, 100],
        shadow: ["그림자", 0, 48],
        gap: ["북마크 간격", 1, 18],
      }).map(([k, [label, min, max]]) => (
        <label key={k}>
          {tr(label)} · {s[k]}
          {k === "opacity" ? "%" : " px"}
          <input
            type="range"
            min={min}
            max={max}
            value={s[k]}
            onChange={(e) => update({ [k]: +e.target.value })}
          />
        </label>
      ))}
      <label>
        {tr("글꼴")}
        <select value={s.font} onChange={(e) => update({ font: e.target.value })}>
          {["기본", "고딕", "명조", "고정폭"].map((v) => (
            <option key={v} value={v}>{tr(v)}</option>
          ))}
        </select>
      </label>
      <div className="hc-row">
        <button className="hc-main" onClick={() => store(s)}>
          {tr("모양 저장")}
        </button>
        <button
          onClick={() => store(null)}
        >
          {tr("기본 모양 복원")}
        </button>
      </div>
    </details>
  );
}
