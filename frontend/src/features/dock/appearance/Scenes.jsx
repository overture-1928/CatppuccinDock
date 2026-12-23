import {DateField} from "../../../shared/ui/DateField";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useCenter, write } from "../center/useHub";
import { apps } from "../../apps/catalog";
import { Picker, Remove, Multi } from "./Customize";
import { blank, connections, metric, fields, names, numericBlock } from "../../../modules/custom/model";
import { impacted, paused } from "../center/rules";

function Rules({ group, label, children }) {
  const h = useCenter();
  const rows = h.settings[group] ?? [];
  return rows.map((row, i) => (
    <div className="hc-row" key={JSON.stringify(row) + i}>
      <strong>{children(row)}</strong>
      <Remove label={label} onClick={() => h.save({ [group]: rows.filter((x) => x !== row) })} />
    </div>
  ));
}

export function Routines() {
  const h = useCenter(),
    s = h.settings;
  const [preset, setPreset] = useState("");
  const [start, begin] = useState("09:00"),
    [end, finish] = useState("18:00");
  const [source, select] = useState("music"),
    [target, pair] = useState("");
  const choices = [...apps, ...h.widgets.map((w) => ({ id: "widget-" + w.id, name: w.name }))];
  const label = (id) => choices.find((c) => c.id === id)?.name || "삭제된 위젯";
  const companions = s.companions ?? [];
  return (
    <>
      <details>
        <summary>시간별 자동 배치 · {s.schedules?.length || 0}</summary>
        <small>
          {h.page.clock.timezone || "Asia/Seoul"} 기준입니다. 시간이 겹치면 위에서부터 적용하고 편집 중에는
          원래 배치를 보여줍니다.
        </small>
        <Rules group="schedules" label="시간별 배치">
          {(r) => r.start + " – " + r.end + " · " + r.preset}
        </Rules>
        <Picker
          label="배치 선택"
          items={s.presets.map((p) => ({ id: p.name, name: p.name }))}
          value={preset}
          onChange={setPreset}
          placeholder="아래에서 프리셋을 먼저 저장하세요"
        />
        <div className="hc-pair">
          <label>
            {tr("시작")}
            <DateField type="time" value={start} onChange={(e) => begin(e.target.value)} />
          </label>
          <label>
            {tr("종료")}
            <DateField type="time" value={end} onChange={(e) => finish(e.target.value)} />
          </label>
        </div>
        <button
          className="hc-main"
          disabled={!preset || !start || !end || start === end}
          onClick={async () => {
            if (await h.save({ schedules: [...s.schedules, { start, end, preset }] })) setPreset("");
          }}
        >
          시간 추가
        </button>
      </details>
      <details>
        <summary>위젯 연결 · {companions.length}</summary>
        <small>첫 위젯이 북마크에 있을 때 두 번째도 함께 표시합니다. 음악은 재생 중에만 작동합니다.</small>
        <Rules group="companions" label="위젯 연결">
          {(r) => label(r.source) + " → " + label(r.target)}
        </Rules>
        <div className="hc-pair">
          <Picker label="기준 위젯" items={choices} value={source} onChange={select} />
          <Picker
            label="함께 볼 위젯"
            items={choices.filter((c) => c.id !== source)}
            value={target}
            onChange={pair}
          />
        </div>
        <button
          className="hc-main"
          disabled={
            !source ||
            !target ||
            source === target ||
            companions.some((c) => c.target === target && c.source === source)
          }
          onClick={async () => {
            if (await h.save({ companions: [...companions, { source, target }] })) pair("");
          }}
        >
          {tr("연결 저장")}
        </button>
      </details>
    </>
  );
}

import {Checkpoint} from "../../operations/release/Checkpoint"
export function Sessions() {
  const h = useCenter(),
    navigate = useNavigate();
  const { query, update } = h.board.bookmarks;
  const [name, title] = useState("");
  const [ids, choose] = useState([]);
  const sessions = h.settings.sessions ?? [];
  const busy = !query.data || update.isPending || !h.board.dashboard.data;
  async function save() {
    const session = {
      name: name.trim(),
      tab: h.activeTab,
      view: h.board.view,
      app: h.board.target || "",
      folded: [...h.folded],
      bookmarks: ids,
      tiles: query.data.tiles,
    };
    if (await h.save({ sessions: [...sessions, session] })) {
      title("");
      choose([]);
    }
  }
  async function load(session) {
    const ok = await h.perform(() =>
      update.mutateAsync({
        revision: query.data.revision,
        tiles: session.tiles.filter(
          (t) =>
            !t.i.startsWith("widget-") ||
            h.board.dashboard.data.widgets.some((w) => "widget-" + w.id === t.i),
        ),
      }),
    );
    if (!ok) return;
    h.restoreSession(session);
    if (session.view === "tools") navigate("?app=" + encodeURIComponent(session.app || "all"));
    else h.board.selectView(session.view);
    h.setPanel("");
  }
  return (
    <>
      <Checkpoint/>
      <h3>{tr("작업 세션")}</h3>
      <small>
        현재 화면, 탭, 카테고리 접힘과 위젯 배치를 저장합니다. 복원하면 현재 기기의 배치가 바뀝니다. 링크는
        선택해서 열 수 있습니다.
      </small>
      {sessions.map((session) => (
        <div key={session.name} className="hc-card">
          <div className="hc-row">
            <strong>{session.name}</strong>
            <small>
              {h.page.tabs.find((t) => t.id === session.tab)?.name} ·{" "}
              {apps.find((a) => a.id === session.app)?.name ||
                { widgets: "위젯", bookmarks: "북마크", today: "캘린더", tools: "앱" }[session.view]}{" "}
              {tr("· 위젯")} {session.tiles.length}{tr("개")}
            </small>
            <button disabled={busy} onClick={() => load(session)}>
              세션 복원
            </button>
            <Remove
              label={session.name}
              confirm
              onClick={() => h.save({ sessions: sessions.filter((s) => s !== session) })}
            />
          </div>
          {h.links
            .filter((l) => session.bookmarks.includes(l.id))
            .map((l) => (
              <a key={l.id} className="hc-link" href={l.url} target="_blank" rel="noopener noreferrer">
                {l.title} ↗
              </a>
            ))}
        </div>
      ))}
      <div className="hc-row">
        <input
          value={name}
          maxLength={80}
          onChange={(e) => title(e.target.value)}
          aria-label="세션 이름"
          placeholder="예) 오전 업무"
        />
        <button
          className="hc-main"
          disabled={busy || !name.trim() || sessions.some((x) => x.name === name.trim())}
          onClick={save}
        >
          현재 세션 저장
        </button>
      </div>
      <details>
        <summary>바로 열 링크 선택 · {ids.length}</summary>
        <Multi items={h.links} value={ids} set={choose} />
      </details>
    </>
  );
}

export function Routes() {
  const h = useCenter(),
    routes = h.settings.routes ?? {};
  const [id, choose] = useState(""),
    [internal, address] = useState(""),
    [mode, change] = useState("auto"),
    [host, setHost] = useState(location.hostname);
  const items = h.links.filter((l) => !l.managed);
  function select(key) {
    choose(key);
    address(routes[key]?.internal || "");
    change(routes[key]?.mode || "auto");
    setHost(routes[key]?.host || location.hostname);
  }
  async function save() {
    const next = { ...routes };
    next[id] = { internal, mode, host };
    if (await h.save({ routes: next })) select("");
  }
  return (
    <details>
      <summary>{tr("내부망 · 외부망 주소 전환")}</summary>
      <small>
        기본 북마크 주소는 외부용으로 유지합니다. 자동 모드는 지정한 호스트 이름으로 독을 열었을 때만 내부
        주소를 사용합니다.
      </small>
      {Object.keys(routes).map((key) => (
        <div key={key} className="hc-row">
          <strong>{items.find((l) => l.id === key)?.name || "삭제된 링크"}</strong>
          <button onClick={() => select(key)}>주소 수정</button>
          <Remove
            label="주소 전환"
            onClick={() =>
              h.save({ routes: Object.fromEntries(Object.entries(routes).filter(([k]) => k !== key)) })
            }
          />
        </div>
      ))}
      <Picker label="주소를 전환할 북마크" items={items} value={id} onChange={select} />
      {id && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label>
            내부 주소
            <input
              type="url"
              value={internal}
              placeholder="https://nas.lan/"
              required
              maxLength={2048}
              onChange={(e) => address(e.target.value)}
            />
          </label>
          <label>
            사용할 주소
            <select value={mode} onChange={(e) => change(e.target.value)}>
              <option value="auto">자동</option>
              <option value="internal">항상 내부</option>
              <option value="external">항상 외부</option>
            </select>
          </label>
          {mode === "auto" && (
            <label>
              내부망에서 독을 여는 호스트 이름
              <input required value={host} placeholder="dock.lan" onChange={(e) => setHost(e.target.value)} />
            </label>
          )}
          <button className="hc-main">주소 저장</button>
        </form>
      )}
    </details>
  );
}

function localTime(offset) {
  const d = new Date(Date.now() + offset * 60000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function Operations() {
  const h = useCenter(),
    s = h.settings,
    deps = s.dependencies ?? [];
  const [source, select] = useState(""),
    [target, pair] = useState("");
  const [service, choose] = useState("all"),
    [start, begin] = useState(() => localTime(0)),
    [end, finish] = useState(() => localTime(60));
  const get = (id) => h.services.find((x) => x.id === id);
  const label = (id) => (id === "all" ? "모든 서비스" : get(id)?.name || "삭제된 연결");
  const from = Date.parse(start) / 1000,
    to = Date.parse(end) / 1000;
  return (
    <>
      <h3>{tr("서비스 운영")}</h3>
      <small>오류가 발생하면 등록한 의존 관계를 따라 영향 범위를 표시합니다.</small>
      {h.services
        .filter((r) => r.error)
        .map((r) => {
          const causes = [...impacted(deps, r.id, true)].filter((k) => get(k)?.error);
          const children = [...impacted(deps, r.id)].filter(get);
          return children.length || causes.length ? (
            <div className="hc-card" key={r.id}>
              <strong>{r.name} · 연결 실패</strong>
              {!!causes.length && <p>먼저 확인할 상위 서비스 · {causes.map(label).join(", ")}</p>}
              {!!children.length && <p>영향 가능 · {children.map(label).join(", ")}</p>}
            </div>
          ) : null;
        })}
      <details>
        <summary>점검 시간 · {s.maintenance?.length || 0}</summary>
        <small>
          기기 현지 시각으로 예약합니다. 측정은 계속하고 연결 알림과 측정 규칙의 Discord 전송을 일시
          중지합니다.
        </small>
        <Rules group="maintenance" label="점검 시간">
          {(r) =>
            label(r.service) +
            " · " +
            new Date(r.start * 1000).toLocaleString(displayLocale()) +
            " – " +
            new Date(r.end * 1000).toLocaleString(displayLocale())
          }
        </Rules>
        <Picker
          label="점검 대상"
          items={[{ id: "all", name: "모든 서비스" }, ...h.services]}
          value={service}
          onChange={choose}
        />
        <div className="hc-pair">
          <label>
            점검 시작
            <DateField type="datetime-local" value={start} onChange={(e) => begin(e.target.value)} />
          </label>
          <label>
            점검 종료
            <DateField type="datetime-local" value={end} onChange={(e) => finish(e.target.value)} />
          </label>
        </div>
        <button
          className="hc-main"
          disabled={!service || !(to > from && to > Date.now() / 1000)}
          onClick={() => h.save({ maintenance: [...s.maintenance, { service, start: from, end: to }] })}
        >
          점검 예약
        </button>
      </details>
      <details>
        <summary>서비스 의존 관계 · {deps.length}</summary>
        <small>상위 서비스에 오류가 발생하면 영향을 받을 수 있는 하위 서비스를 함께 표시합니다.</small>
        <Rules group="dependencies" label="의존 관계">
          {(r) => label(r.source) + " → " + label(r.target)}
        </Rules>
        <div className="hc-pair">
          <Picker label="상위 서비스" items={h.services} value={source} onChange={select} />
          <Picker
            label="의존하는 서비스"
            items={h.services.filter((x) => x.id !== source)}
            value={target}
            onChange={pair}
          />
        </div>
        <button
          className="hc-main"
          disabled={
            !source ||
            !target ||
            source === target ||
            impacted(deps, target).has(source) ||
            deps.some((r) => r.source === source && r.target === target)
          }
          onClick={async () => {
            if (await h.save({ dependencies: [...deps, { source, target }] })) pair("");
          }}
        >
          관계 추가
        </button>
      </details>
      <Comparison />
      <Certificates />
    </>
  );
}
export function Status({ row }) {
  return (
    <b data-bad={row.error}>
      {paused(useCenter().settings, row.id, Date.now() / 1000)
        ? "점검 중"
        : row.error
          ? "오류"
          : row.at
            ? "정상"
            : "미확인"}
    </b>
  );
}

function Certificates() {
  const h = useCenter(),
    [days, set] = useState(30);
  const certs = h.widgets.filter((w) => w.widget_type === "certificate.summary");
  return (
    <details>
      <summary>{tr("인증서 갱신 알림")}</summary>
      <small>
        서비스 연동에서 TLS 인증서 위젯을 추가하세요. 하루에 한 번 확인하고 남은 일수가 기준 이하일 때
        알립니다.
      </small>
      <label>
        만료 전 일수
        <input type="number" min={1} max={365} value={days} onChange={(e) => set(Number(e.target.value))} />
      </label>
      {certs.map((w) => (
        <div className="hc-row" key={w.id}>
          <strong>{w.name}</strong>
          <button
            disabled={
              !Number.isInteger(days) ||
              days < 1 ||
              days > 365 ||
              h.probes.some(
                (p) => p.config.widget === w.id && p.config.field === "days" && p.config.mode === "below",
              )
            }
            onClick={() =>
              h.perform(() =>
                write("probes", {
                  widget: w.id,
                  name: ("인증서 갱신 · " + w.name).slice(0, 80),
                  field: "days",
                  mode: "below",
                  threshold: days,
                  interval: 86400,
                }),
              )
            }
          >
            갱신 알림 추가
          </button>
        </div>
      ))}
    </details>
  );
}

function Comparison() {
  const h = useCenter(),
    catalog = h.board.catalog.data ?? {};
  const [kind, pick] = useState("proxmox"),
    [servers, select] = useState([]),
    [keys, check] = useState(["cpu", "memory", "storage"]);
  const types = Object.keys(fields).filter((k) => Object.keys(connections(catalog, k) ?? {}).length >= 2);
  const options = connections(catalog, kind) ?? {};
  const choices = fields[kind].filter((f) => numericBlock({ ...blank(kind, 0, catalog), field: f[0] }));
  function create() {
    const blocks = servers.flatMap((server, i) =>
      keys.map((key) => {
        const f = choices.find((r) => r[0] === key);
        return {
          ...blank(kind, i, catalog),
          ...metric(f),
          server,
          label: (options[server] + " · " + f[1]).slice(0, 40),
        };
      }),
    );
    h.setPanel("");
    h.board.showWidgets(false);
    h.board.setIntent({
      action: "create",
      picker: {
        bookmark: true,
        seed: {
          id: null,
          title: names[kind] + " 비교",
          widget_type: "custom.canvas",
          config: { columns: keys.length, blocks, window: "1h", refresh_interval: 60 },
          enabled: true,
          schema_version: 1,
          source_id: null,
          integration_id: null,
          layout: { x: 0, y: 0, w: 6, h: 4 },
        },
      },
    });
  }
  return (
    <details>
      <summary>{tr("서버 비교 위젯")}</summary>
      <small>
        같은 서비스의 연결을 2개 이상 등록하세요. 서버와 지표를 조합해 최대 6칸을 만들고 편집기에서
        조정합니다.
      </small>
      <Picker
        label="비교할 서비스"
        items={types.map((id) => ({ id, name: names[id] }))}
        value={types.includes(kind) ? kind : ""}
        onChange={(k) => {
          pick(k || "proxmox");
          select([]);
          check([]);
        }}
      />
      {types.includes(kind) && (
        <>
          <Multi
            items={Object.entries(options).map(([id, name]) => ({ id, name }))}
            value={servers}
            set={select}
            limit={6}
          />
          <Multi items={choices.map(([id, name]) => ({ id, name }))} value={keys} set={check} limit={3} />
          <button
            className="hc-main"
            disabled={
              !catalog["custom.canvas"] ||
              servers.length < 2 ||
              !keys.length ||
              servers.length * keys.length > 6 ||
              !h.board.bookmarks.query.data ||
              h.board.count >= 48
            }
            onClick={create}
          >
            비교 위젯 만들기 · {servers.length * keys.length}/6
          </button>
        </>
      )}
    </details>
  );
}
