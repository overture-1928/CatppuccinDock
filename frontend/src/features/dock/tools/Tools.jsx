import {ask as askUser} from "../../../shared/core/confirm";
import { Select } from "./Select";
export { Select };
import {tr} from "../../../shared/lib/locale.js";
import {Release} from "../../operations/release/Release"
import { recommend } from "./recommend";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter } from "../center/useHub";
import { change } from "./state";
import { newKey } from "../../studio/core";
import { apps } from "../../apps/catalog";
import { endpoints, metricsFor } from "../center/Surface";
import { metric, blank } from "../../../modules/custom/model";
import { QueryState } from "../center/Bridge";
import { PinnedWidget } from "../layout/HomeLayout";
import { Boundary } from "../../widgets/Dashboard";

export function useData(path, enabled = true) {
  const h = useCenter();
  return useQuery({
    queryKey: ["plus-data", h.owner, path],
    queryFn: () => api("hub/" + path),
    enabled,
    refetchOnWindowFocus: false,
  });
}
export function List({ items, value, set }) {
  return (
    <div style={{ maxHeight: 195, overflow: "auto" }}>
      {items.map((i) => (
        <label key={i.id} className="pd-check">
          <input
            type="checkbox"
            checked={value.includes(i.id)}
            onChange={(e) => set(e.target.checked ? [...value, i.id] : value.filter((x) => x !== i.id))}
          />
          {i.name}
        </label>
      ))}
    </div>
  );
}
function options(h) {
  return [...h.widgets.map((w) => ({ id: "widget-" + w.id, name: w.name })), ...apps];
}
export function Pin() {
  const h = useCenter(),
    items = options(h),
    [key, set] = useState(""),
    [minutes, time] = useState(30);
  return (
    <>
      <div className="pd-row">
        <Select label="앱 또는 위젯" items={items} value={key || items[0]?.id} set={set} />
        <label>
          고정 시간 (분)
          <input type="number" min={1} max={1440} value={minutes} onChange={(e) => time(+e.target.value)} />
        </label>
      </div>
      <button
        disabled={!items.length || minutes < 1 || minutes > 1440}
        onClick={() => {
          h.plus.pinFor(key || items[0]?.id, minutes);
          h.setPanel("");
          h.switchSurface("bookmarks");
        }}
      >
        북마크에 임시 고정
      </button>
      {h.plus.pin && <button onClick={() => h.plus.pinFor("", 0)}>현재 고정 해제</button>}
      <small>이 창에서만 유지되고 시간이 지나면 기존 배치가 돌아옵니다.</small>
    </>
  );
}
export function Style() {
  const h = useCenter(),
    p = h.plus.prefs,
    [name, set] = useState("기본"),
    [v, edit] = useState({ color: "#cba6f7", radius: 12, size: 13 }),
    [ids, pick] = useState([]);
  const select = (n) => {
    set(n);
    edit(p.skins[n] || v);
    pick(Object.keys(p.links).filter((k) => p.links[k] === n));
  };
  return (
    <>
      <Select
        label="상황별 강조색"
        value={p.theme}
        set={(theme) => h.plus.save({ theme })}
        items={["기본", "시간", "날씨", "앨범"]}
      />
      <div className="pd-row">
        {Object.keys(p.skins).map((n) => (
          <button key={n} onClick={() => select(n)}>
            {n}
          </button>
        ))}
      </div>
      <label>
        스타일 이름
        <input maxLength={40} value={name} onChange={(e) => set(e.target.value)} />
      </label>
      <div className="pd-row">
        <label>
          강조색
          <input type="color" value={v.color} onChange={(e) => edit({ ...v, color: e.target.value })} />
        </label>
        {["radius", "size"].map((k) => (
          <label key={k}>
            {k === "size" ? "글자" : "모서리"} {v[k]}px
            <input
              type="range"
              min={k === "size" ? 10 : 0}
              max={k === "size" ? 24 : 32}
              value={v[k]}
              onChange={(e) => edit({ ...v, [k]: +e.target.value })}
            />
          </label>
        ))}
      </div>
      <div
        style={{ color: v.color, padding: 14, border: "1px solid", borderRadius: v.radius, fontSize: v.size }}
      >
        미리보기 · 서버 상태
      </div>
      <List items={options(h)} value={ids} set={pick} />
      <button
        disabled={!name.trim()}
        onClick={() => {
          const links = Object.fromEntries(Object.entries(p.links).filter(([, n]) => n !== name));
          ids.forEach((id) => (links[id] = name));
          const skins = { ...p.skins, [name]: v };
          if (!ids.length) delete skins[name];
          h.plus.save({ links, skins });
        }}
      >
        선택한 카드에 스타일 적용
      </button>
    </>
  );
}

export function launch(h, title, blocks, columns = 2,extra={}) {
  h.setPanel("");
  h.board.showWidgets(false);
  h.board.setIntent({
    action: "create",
    picker: {
      bookmark: true,
      seed: {
        id: null,
        title:title.slice(0,80),
        widget_type: "custom.canvas",
        enabled: true,
        schema_version: 1,
        integration_id: null,
        source_id: null,
        layout: { x: 0, y: 0, w: 6, h: 4 },
        config: { ...extra, blocks, columns, window: "1h", refresh_interval: 60 },
      },
    },
  });
}
export function Wizard() {
  const h = useCenter(),
    list = endpoints(h).filter((s) => metricsFor(s).length);
  const [id, set] = useState(""),
    [selected, pick] = useState(null),
    s = list.find((v) => v.id === id) || list[0];
  if (!s) return <small>설정 → 서비스 연동에서 연결을 먼저 추가하세요.</small>;
  const fields = metricsFor(s),
    ids = selected || fields.slice(0, 6).map((f) => f[0]);
  return (
    <>
      <Select
        label="추천 구성의 원본"
        value={s.id}
        set={(x) => {
          set(x);
          pick(null);
        }}
        items={list}
      />
      <small>한 카드에 최대 6개를 선택합니다. 편집기에서 크기와 상세 페이지를 지정할 수 있습니다.</small>
      {s.provider === "prometheus" && (
        <button
          onClick={() =>
            launch(
              h,
              s.name + " 종합",
              recommend(s.provider, s.id, h.board.catalog.data, s.name).config.blocks,
            )
          }
        >
          CPU · 메모리 · 디스크 · 가동 대상 추천 (node_exporter)
        </button>
      )}
      <List items={fields.map(([id, name]) => ({ id, name }))} value={ids} set={pick} />
      <button
        disabled={!ids.length || ids.length > 6}
        onClick={() =>
          launch(
            h,
            s.name + " 종합",
            fields
              .filter((f) => ids.includes(f[0]))
              .map((f, i) => ({ ...blank(s.provider, i, h.board.catalog.data), ...metric(f), server: s.id })),
          )
        }
      >
        종합 위젯 편집 · 북마크에 배치
      </button>
    </>
  );
}

export function Market() {
  const h = useCenter(),
    q = useData("plus/market"),
    [release,rename]=useState(""),
    [id, set] = useState(""),
    widgets = h.widgets.filter((w) => w.widget_type === "custom.canvas");
  const update = (key, remove) =>
    h.perform(async () => {
      await change(
        "/market" + (remove ? "/" + key : ""),
        remove ? undefined : { widget: key, release },
        remove ? "DELETE" : "POST",
      );
      await q.refetch();
    });
  return (
    <>
      <small>
        같은 서버의 로그인 사용자에게 작성자와 위젯 제목, 지표명과 표시 설정을 공개합니다. 서버와 쿼리는
        제외합니다. Prometheus는 가져올 때 sum(up)으로 초기화됩니다.
      </small>
      <Select label="공유할 서비스 종합 위젯" items={widgets} value={id} set={set} empty="위젯 선택" />
      <label>공개 버전 이름<input maxLength={48} placeholder="자동 번호 · 최근 12개 보관" value={release} onChange={e=>rename(e.target.value)}/></label>
      <button disabled={!id} onClick={() => update(id, false)}>
        서버에 게시
      </button>
      <QueryState query={q} />
      {q.data?.map((e) => (
        <Release launch={launch} servers={endpoints(h)} entry={e} key={e.key+(e.version||"")} remove={() => update(e.key, true)} />
      ))}
    </>
  );
}
export function Compare() {
  const h = useCenter(),
    [key, set] = useState(""),
    [rev, select] = useState(""),
    w = h.widgets.find((x) => x.id === key);
  const q = useData("studio/versions/widget/" + key, !!w);
  const versions = q.data?.items || [],
    old = versions.find((v) => v.at === +rev) || versions[0];
  return (
    <>
      <Select
        label="비교할 위젯"
        items={h.widgets}
        value={key}
        set={(v) => {
          set(v);
          select("");
        }}
        empty="선택"
      />
      {w && <QueryState query={q} />}
      {old && w ? (
        <>
          <Select
            label="이전 버전"
            value={old.at}
            set={select}
            items={versions.map((v) => ({ id: v.at, name: new Date(v.at * 1000).toLocaleString() }))}
          />
          <small>두 구성에 현재 데이터를 표시합니다.</small>
          <div className="pd-pair">
            {[old.data, w].map((v, i) => (
              <article key={i}>
                <strong>
                  {i ? "현재" : "이전"} · {v.title}
                </strong>
                <Boundary>
                  <PinnedWidget
                    entry={{ item: { ...w, ...v }, name: w.name, spec: h.board.catalog.data[w.widget_type] }}
                    full
                    owner={h.owner}
                    zone={h.page.clock.timezone}
                  />
                </Boundary>
              </article>
            ))}
          </div>
          <button
            onClick={() =>
              h.perform(async () => {
                const b = h.board,
                  d = b.dashboard.data;
                await api(b.path, {
                  method: "PUT",
                  body: JSON.stringify({
                    revision: d.revision,
                    widgets: d.widgets.map((x) => (x.id === w.id ? { ...x, ...old.data } : x)),
                  }),
                });
                await b.dashboard.refetch();
                await q.refetch();
              })
            }
          >
            이전 구성 적용
          </button>
        </>
      ) : (
        w && <small>저장된 변경 내역이 없습니다.</small>
      )}
    </>
  );
}

export function Rules() {
  const h = useCenter(),
    { rules } = h.plus.prefs,
    q = useData("plus/inbox");
  const [v, set] = useState({ source: "메일", contains: "", folder: "", action: "보관" });
  const ordered = Object.entries(rules).sort((a, b) => a[1].priority - b[1].priority);
  const save = (rows) =>
    h.plus.save({ rules: Object.fromEntries(rows.map(([id, r], priority) => [id, { ...r, priority }])) });
  function move(i, j) {
    const next = [...ordered];
    next.splice(j, 0, ...next.splice(i, 1));
    save(next);
  }
  return (
    <>
      <small>
        IMAP 조회, RSS 갱신, 외부 웹훅 수신 시 제목에 처음 일치한 규칙을 적용합니다. 같은 출처의 같은 제목은
        한 번만 처리합니다.
      </small>
      <div className="pd-row">
        <Select
          label={tr("원본")}
          items={["메일", "RSS", "웹훅"]}
          value={v.source}
          set={(source) => set({ ...v, source })}
        />
        <label>
          포함할 단어
          <input value={v.contains} onChange={(e) => set({ ...v, contains: e.target.value })} />
        </label>
        <label>
          분류함
          <input value={v.folder} onChange={(e) => set({ ...v, folder: e.target.value })} />
        </label>
        <Select
          label="처리"
          items={["보관", "알림", "할 일"]}
          value={v.action}
          set={(action) => set({ ...v, action })}
        />
      </div>
      <button
        disabled={!v.folder.trim() || !v.contains.trim() || ordered.length >= 30}
        onClick={() => save([...ordered, [newKey(), v]])}
      >
        수신 규칙 추가
      </button>
      {ordered.map(([id, r], i) => (
        <div className="pd-row" key={id}>
          <span>
            {r.source} · {r.contains} → {r.folder} · {r.action}
          </span>
          <button aria-label={r.contains + " 규칙 위로"} disabled={i === 0} onClick={() => move(i, i - 1)}>
            ↑
          </button>
          <button
            aria-label={r.contains + " 규칙 아래로"}
            disabled={i === ordered.length - 1}
            onClick={() => move(i, i + 1)}
          >
            ↓
          </button>
          <button onClick={() => save(ordered.filter(([k]) => k !== id))}>{tr("삭제")}</button>
        </div>
      ))}
      <button onClick={() => q.refetch()}>분류 결과 새로고침</button>
      {q.data?.map((r, i) => (
        <span key={i}>
          {r.folder} · {r.title} · {r.action}
        </span>
      ))}
    </>
  );
}
export function Retention() {
  const cache=useQueryClient(),h = useCenter(),
    p = h.plus.prefs,
    [values, set] = useState(p.retention);
  return (
    <>
      <small>
        활동·경보·전송은 기본 30일, 분류된 수신함은 최대 500건, 미디어 이어보기는 최대 100건을 보관합니다.
        이어보기 보관 기간을 줄이면 지난 기록을 즉시 삭제합니다.
      </small>
      {Object.entries({
        activity: "활동",
        alarm: "경보와 복구",
        transfer: "기기 전송",
        inbox: "분류된 수신함",
        media: "미디어 이어보기 보관 기간",
      }).map(([k, v]) => (
        <Select
          key={k}
          label={v}
          items={[0, 1, 7, 30, 90, 365, ...(["inbox","media"].includes(k) ? [] : [-1])].map((n) => ({
            id: String(n),
            name: n < 0 ? "기간 제한 없이 보관" : n ? n + "일" : k==="media"?"기간 제한 없이 최근 100건":"서버 기본값",
          }))}
          value={String(values[k] || 0)}
          set={(n) => set({ ...values, [k]: +n })}
        />
      ))}
      <button
        onClick={async () => {
          if (await askUser("기간이 지난 기록은 복구할 수 없습니다. 보관 정책을 적용할까요?"))
            h.plus.save({ retention: values }).then(ok=>{if(ok)cache.invalidateQueries({queryKey:["playback",h.owner]})});
        }}
      >
        기록 보관 정책 적용
      </button>
    </>
  );
}
