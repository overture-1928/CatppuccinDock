import {ask as askUser} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { uid } from "../../apps/kit";
import { useCenter } from "../../dock/center/useHub";
import { Section, Servers, blob, remote, useRemote, QueryState, useGo } from "../../dock/center/Bridge";
import { occurs, onDay, shift } from "../../apps/math";
import { Trend } from "../../integrations/readings";

function usePreview() {
  const [item, set] = useState(null);
  useEffect(
    () => () => {
      if (item?.url) URL.revokeObjectURL(item.url);
    },
    [item],
  );
  return [item, set];
}
function Files({ server }) {
  const h = useCenter(),
    [stack, move] = useState([{}]);
  const path = stack.at(-1),
    q = useRemote(server.id, "files", path);
  const [preview, set] = usePreview();
  const [query, search] = useState("");
  function enter(next) {
    set(null);
    search("");
    move(next);
  }
  async function open(row) {
    if (row.folder) {
      enter([...stack, { bucket: row.bucket || path.bucket || "", item: row.key || "" }]);
      return;
    }
    set(null);
    await h.perform(async () => {
      const data = await blob(server.id, "preview", { bucket: path.bucket || "", item: row.key });
      const image = /\.(png|jpe?g|gif|webp|avif)$/i.test(row.name);
      const text = /\.(txt|log|json|md|csv|js|ts|css|py|html|xml|yaml|yml|toml|ini)$/i.test(row.name);
      const url = URL.createObjectURL(
        image
          ? data.slice(0, data.size, "image/" + row.name.split(".").pop().replace(/^jpg$/i, "jpeg"))
          : data,
      );
      set({ name: row.name, url, image, text: text ? await data.slice(0, 64000).text() : null });
    }, "");
  }
  return (
    <>
      <div className="hc-row">
        <button disabled={stack.length === 1} onClick={() => enter(stack.slice(0, -1))}>
          ← 이전
        </button>
        <b>{[path.bucket, path.item].filter(Boolean).join("/") || "최상위"}</b>
        <button onClick={() => q.refetch()}>{tr("새로고침")}</button>
      </div>
      <input
        aria-label="파일 찾기"
        placeholder="현재 위치에서 찾기"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <button disabled={!q.data?.rows?.some(v=>!v.folder&&v.size<=8*1024**2)} onClick={async ()=>{
 const list=q.data.rows.filter(v=>!v.folder&&v.size<=8*1024**2&&v.name.toLowerCase().includes(query.toLowerCase())).slice(0,30)
 if(!list.length||!await askUser(list.length+"개 파일을 이 브라우저의 내 자료에 저장할까요?"))return
 h.forge.media.update(old=>[...old,...list.map(r=>({id:crypto.randomUUID(),server:server.id,source:server.name,bucket:path.bucket||"",key:r.key,name:r.name,status:"대기"}))])
 h.setPanel("자료")
 }}>현재 목록 → 내 자료 전송 대기열</button>
      <small>최대 8 MiB · 이미지와 텍스트(앞 64 KB) 미리보기</small>
      <QueryState query={q} />
      {preview && (
        <div className="hc-card">
          <div className="hc-row">
            <a className="hc-link" href={preview.url} download={preview.name}>
              {preview.name} ↓
            </a>
            <button onClick={() => set(null)}>{tr("닫기")}</button>
          </div>
          {preview.image ? (
            <img src={preview.url} alt={preview.name} className="bridge-shot" />
          ) : preview.text !== null ? (
            <pre>{preview.text}</pre>
          ) : (
            <small>미리보기를 지원하지 않는 형식입니다.</small>
          )}
        </div>
      )}
      <div className="bridge-scroll">
        {q.data?.rows
          .filter((r) => r.name.toLowerCase().includes(query.toLowerCase()))
          .map((r, i) => (
            <button
              key={i}
              className="hc-row"
              onClick={() => open(r)}
              disabled={r.size > 8 * 1024 * 1024 && !r.folder}
            >
              <span>{r.name}</span>
              <small>{r.folder ? "폴더 ›" : Math.ceil(r.size / 1024) + " KB"}</small>
            </button>
          ))}
        {q.data?.rows.length === 0 && <small>빈 폴더입니다.</small>}
      </div>
      {q.data?.cursor && (
        <button onClick={() => enter([...stack, { ...path, cursor: q.data.cursor }])}>{tr("다음 페이지")}</button>
      )}
      {q.data?.truncated && <small>처음 1,000개만 표시합니다.</small>}
    </>
  );
}

export function Containers({ server }) {
  const h = useCenter(),
    q = useRemote(server.id, "containers", {}, 30000);
  const [logs, set] = useState(null),
    [filter, find] = useState("");
  async function act(row, action) {
    const verb = { start: "시작", stop: "중지", restart: "재시작" }[action];
    if (
      verb &&
      !await askUser(
        server.name +
          "의 " +
          row.name +
          " 컨테이너를 " +
          verb +
          "할까요? 실행 중인 작업에 영향을 줄 수 있습니다.",
      )
    )
      return;
    h.perform(
      async () => {
        const res = await remote(server.id, action, {
          item: row.id,
          confirm: row.name,
          revision: q.data.revision,
        });
        if (verb) await q.refetch();
        else set({ ...row, content: res.content });
      },
      verb ? row.name + " " + verb + " 요청을 처리했습니다." : "",
    );
  }
  return (
    <>
      <small>
        관리자 계정에서 인증된 연결의 제어를 켜면 시작, 중지, 재시작을 사용할 수 있습니다. 로그는
        브라우저에서만 확인합니다.
      </small>
      <div className="hc-row">
        <input
          aria-label="컨테이너 검색"
          value={filter}
          onChange={(e) => find(e.target.value)}
          placeholder="컨테이너 이름"
        />
        <button onClick={() => q.refetch()}>{tr("새로고침")}</button>
      </div>
      <QueryState query={q} />
      {logs && (
        <div className="hc-card">
          <div className="hc-row">
            <strong>{logs.name} · 최근 150줄</strong>
            <button onClick={() => set(null)}>{tr("닫기")}</button>
          </div>
          <pre>{logs.content || "출력 없음"}</pre>
        </div>
      )}
      {q.data?.rows
        .filter((r) => r.name.toLowerCase().includes(filter.toLowerCase()))
        .map((r) => (
          <div className="hc-card" key={r.id}>
            <strong>
              {r.name} · {r.state}
            </strong>
            <small>
              {r.image} · {r.status}
            </small>
            <div className="hc-row">
              <button onClick={() => act(r, "logs")}>로그</button>
              {q.data.controls &&
                (r.state === "running" ? (
                  <>
                    <button onClick={() => act(r, "restart")}>재시작</button>
                    <button onClick={() => act(r, "stop")}>{tr("중지")}</button>
                  </>
                ) : (
                  ["exited", "created"].includes(r.state) && (
                    <button onClick={() => act(r, "start")}>{tr("시작")}</button>
                  )
                ))}
            </div>
          </div>
        ))}
    </>
  );
}
function Cameras({ server }) {
  const h = useCenter(),
    q = useRemote(server.id, "events", {}, 30000),
    [preview, set] = usePreview();
  return (
    <>
      <QueryState query={q} />
      {preview && <img className="bridge-shot" alt={preview.name} src={preview.url} />}
      <div className="bridge-scroll">
        {q.data?.items.map((v) => (
          <button
            key={v.id}
            disabled={!v.has_snapshot}
            onClick={() =>
              h.perform(
                async () =>
                  set({
                    name: v.camera,
                    url: URL.createObjectURL(await blob(server.id, "snapshot", { item: v.id })),
                  }),
                "",
              )
            }
          >
            {v.camera} · {v.label} · {new Date(v.start_time * 1000).toLocaleString(displayLocale())}
            {!v.has_snapshot ? " · 사진 없음" : ""}
          </button>
        ))}
      </div>
    </>
  );
}
function Meals({ server }) {
  const h = useCenter(),
    qc = useQueryClient(),
    [text, set] = useState(""),
    [term, find] = useState("");
  const q = useRemote(server.id, "meals", { item: term });
  async function add(r, list) {
    const id = list ? "shopping" : "recipes";
    if (
      !await askUser(
        r.name +
          "을 " +
          (list ? "장보기에 추가할까요? 구매하지 않은 항목만 가져옵니다." : "레시피북으로 가져올까요?"),
      )
    )
      return;
    h.perform(async () => {
      const path = "workspace/" + id;
      const data = await api(path);
      const rows = await remote(server.id, list ? "groceries" : "recipe", { item: r.id });
      const newItems = (list ? rows.items : [rows]).filter(
        (v) => !data.records.some((o) => o.title === v.title && (!list || (o.shop === v.shop && !o.done))),
      );
      if (!newItems.length) throw Error("새로 가져올 항목이 없습니다.");
      const records = [...newItems.map((v) => ({ ...v, id: uid() })), ...data.records];
      await api(path, { method: "PUT", body: JSON.stringify({ records, revision: data.revision }) });
      await qc.invalidateQueries({ queryKey: ["workspace", h.owner] });
    }, "앱에 추가했습니다.");
  }
  return (
    <>
      <QueryState query={q} />
      <h3>이번 주 식단</h3>
      {q.data?.plans.map((r, i) => (
        <small key={i}>
          {r.date} · {r.title}
        </small>
      ))}
      <h3>장보기 목록</h3>
      {q.data?.lists.map((r) => (
        <button key={r.id} onClick={() => add(r, true)}>
          {r.name} 가져오기
        </button>
      ))}
      <form
        className="hc-row"
        onSubmit={(e) => {
          e.preventDefault();
          find(text);
        }}
      >
        <input aria-label="레시피 이름" value={text} onChange={(e) => set(e.target.value)} />
        <button>레시피 검색</button>
      </form>
      <div className="bridge-scroll">
        {q.data?.recipes.map((r) => (
          <button key={r.id} onClick={() => add(r, false)}>
            {r.name} 가져오기
          </button>
        ))}
      </div>
    </>
  );
}

export function Navidrome({ play }) {
  const h = useCenter(),
    [show, open] = useState(false),
    [error, fail] = useState(""),
    [pending, wait] = useState(false);
  const [text, set] = useState(""),
    [items, list] = useState([]),
    [id, choose] = useState("");
  const servers = h?.services.filter((v) => v.provider === "navidrome") || [];
  if (!servers.length) return null;
  const server = id || servers[0].id;
  const run = async (cb) => {
    wait(true);
    fail("");
    try {
      await cb();
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  };
  return (
    <>
      <button aria-pressed={show} onClick={() => open(!show)}>
        Navidrome
      </button>
      {show && (
        <div className="navidrome-panel">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => list((await remote(server, "songs", { item: text })).items));
            }}
          >
            <select
              aria-label="음악 서버"
              value={server}
              onChange={(e) => {
                choose(e.target.value);
                list([]);
              }}
            >
              {servers.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              aria-label="Navidrome 음악 검색"
              value={text}
              onChange={(e) => set(e.target.value)}
              required
              placeholder="곡 또는 가수 이름"
            />
            <button disabled={pending}>{tr("검색")}</button>
            <button type="button" onClick={() => open(false)}>
              {tr("닫기")}
            </button>
          </form>
          {pending && <small>{tr("불러오는 중…")}</small>}
          {error && <small role="alert">{error}</small>}
          {items.map((t) => (
            <button
              disabled={pending}
              key={t.id}
              onClick={() =>
                run(async () => {
                  const file = await blob(server, "audio", { item: t.id });
                  play({ id: "local-" + uid(), title: t.title, artist: t.artist, file });
                  open(false);
                })
              }
            >
              {t.title} · {t.artist} ▶
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function ConnectedTools() {
  const h = useCenter();
  const available = (...keys) => h.services.some((s) => keys.includes(s.provider));
  return (
    <>
      <Section name="컨테이너 · 상태와 로그">
        <Servers kinds={["docker", "portainer"]}>{(s) => <Containers server={s} />}</Servers>
      </Section>
      {available("frigate") && (
        <Section name="Frigate · 최근 감지">
          <Servers kinds={["frigate"]}>{(s) => <Cameras server={s} />}</Servers>
        </Section>
      )}
      {available("speedtest") && (
        <Section name="인터넷 속도 추이">
          <Servers kinds={["speedtest"]}>{(s) => <Speeds server={s} />}</Servers>
        </Section>
      )}
    </>
  );
}
function Speeds({ server }) {
  const h = useCenter(),
    [rows, set] = useState([]);
  return (
    <>
      <button
        onClick={() =>
          h.perform(
            async () =>
              set(
                (await api("integrations/speedtest/" + server.id + "/refresh", { method: "POST" })).points ||
                  [],
              ),
            "",
          )
        }
      >
        최근 측정 조회
      </button>
      {!!rows.length &&
        [
          ["down", "다운로드 Mbps"],
          ["up", "업로드 Mbps"],
          ["ping", "지연 ms"],
        ].map(([k, n]) => (
          <div key={k}>
            <h3>
              {n} · {rows.at(-1)[k].toFixed(1)}
            </h3>
            <Trend label={n} values={rows.map((v) => v[k])} />
          </div>
        ))}
    </>
  );
}
export function FileTools() {
  const h = useCenter();
  return (
    <>
      <Section name="파일 탐색 · WebDAV · S3">
        <Servers kinds={["webdav", "minio"]}>{(s) => <Files server={s} />}</Servers>
      </Section>
      {h.services.some((v) => v.provider === "mealie") && (
        <Section name="Mealie · 식단과 장보기">
          <Servers kinds={["mealie"]}>{(s) => <Meals server={s} />}</Servers>
        </Section>
      )}
    </>
  );
}
function Notices({ server }) {
  const q = useRemote(server.id, "notifications", {}, 90000);
  return (
    <div className="hc-card">
      <strong>{server.name}</strong>
      <QueryState query={q} />
      {q.data?.items.map((r) => (
        <small key={r.id}>
          {r.at?.slice(0, 10)} · {r.kind} · {r.title}
        </small>
      ))}
      {q.data && !q.data.items.length && <small>새 알림 없음</small>}
    </div>
  );
}
export function Inbox() {
  const h = useCenter(),
    qc = useQueryClient(),
    [show, open] = useState(false);
  const sources = h.services.filter((s) => ["github", "gitea"].includes(s.provider));
  const go = useGo();
  const { items, refetch } = useAgenda(show);
  return (
    <details open={show} onToggle={(e) => open(e.currentTarget.open)}>
      <summary>{tr("통합 알림함 · 일정과 앱, 저장소")}</summary>
      {show && (
        <>
          <button
            onClick={() => {
              refetch();
              qc.invalidateQueries({ queryKey: ["hub-feed", h.owner] });
              qc.invalidateQueries({ queryKey: ["remote", h.owner] });
            }}
          >
            {tr("새로고침")}
          </button>
          {h.services
            .filter((r) => r.error)
            .map((r) => (
              <button key={r.id} onClick={() => h.setPanel("상태", r.id)}>
                {r.name} · 연결 오류
              </button>
            ))}
          {items.map((r) => (
            <button key={r.app + r.id} onClick={() => go(r)}>
              {r.title}
            </button>
          ))}
          {sources.map((s) => (
            <Notices key={s.id} server={s} />
          ))}
          <small>할 일과 시스템 알림은 아래 알림 목록에 표시됩니다.</small>
        </>
      )}
    </details>
  );
}
function useAgenda(enabled) {
  const h = useCenter();
  const q = useQuery({
    queryKey: ["inbox", h.owner, h.date],
    enabled,
    queryFn: async () => {
      const items = [];
      for (const [app, label] of [
        ["calendar", "일정"],
        ["kanban", "칸반"],
        ["goals", "목표"],
      ]) {
        const rows = await api("workspace/" + app).catch(() => ({ records: [] }));
        for (const v of rows.records) {
          const day =
            app === "calendar"
              ? Array.from({ length: 7 }, (_, i) => shift(h.date, i)).find((d) => occurs(v, d))
              : v.day || v.due;
          if (day && day >= h.date && day <= shift(h.date, 6) && v.stage !== "완료")
            items.push({ app, id: v.id, day, title: day + " · " + label + " · " + (app==="calendar" ? onDay(v,day).title : v.title) });
        }
      }
      return items.sort((a, b) => a.title.localeCompare(b.title));
    },
  });
  return { items: q.data ?? [], refetch: q.refetch };
}
