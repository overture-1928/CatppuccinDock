import { Confirm } from "../../dock/editor/Files";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { uid } from "../../apps/kit";
import { Servers, remote, useRemote, QueryState } from "../../dock/center/Bridge";
import { Book, Choice, choices, download } from "../../apps/collections/Records";
import { Review, groups } from "./GitPlan";
const kinds = {
  분산: ["jaeger", "tempo"],
  NetBox: ["netbox"],
  phpIPAM: ["phpipam"],
  LibreNMS: ["librenms"],
  Scrutiny: ["scrutiny"],
  Renovate: ["renovate"],
  Karakeep: ["karakeep"],
  Immich: ["immich"],
  Audiobookshelf: ["audiobookshelf"],
  NocoDB: ["nocodb"],
};
const checked = (list, id) => (list.includes(id) ? list.filter((v) => v !== id) : [...list, id]);
const safe = (url) => (/^https?:\/\//i.test(url) ? url : undefined);
export default function Providers({ title, h }) {
  if (title.startsWith("DIUN")) return <Notices h={h} />;
  return <Servers kinds={kinds[title.split(" ")[0]]}>{(s) => <View h={h} s={s} />}</Servers>;
}
function Notices({ h }) {
  const q = useQuery({
    queryKey: ["diun", h.owner],
    queryFn: () => api("hub/wave/diun"),
    refetchInterval: 30000,
  });
  const [id, choose] = useState("");
  return (
    <div className="wa-stack">
      <small>
        알림에서 수신 웹훅 토큰을 발급한 뒤 DIUN의 Webhook 주소와 Authorization 헤더에 Bearer 토큰을
        설정하세요.
      </small>
      <code>{appUrl("api/hub/wave/diun")}</code>
      <QueryState query={q} />
      <Book h={h} name="atlas">
        {(book) => (
          <>
            <Choice name="업데이트 대상" list={choices(book.data.instances)} value={id} onChange={choose} />
            {q.data?.history.length === 0 && <small>받은 변경 알림이 없습니다.</small>}
            {q.data?.history.map((v, i) => (
              <div className="wa-list" key={i}>
                <b>
                  {v.image} · {v.status}
                </b>
                <small>
                  {v.digest} · {new Date(v.at * 1000).toLocaleString()}
                </small>
                <button
                  disabled={
                    !id ||
                    book.data.releases.some(
                      (x) => x.guest === id && x.note === v.digest && x.image === v.image,
                    )
                  }
                  onClick={() =>
                    book.save({
                      releases: [
                        ...book.data.releases,
                        {
                          id: uid(),
                          guest: id,
                          image: v.image.slice(0, 180),
                          name: v.image.slice(-80),
                          tag: "실행 버전 확인",
                          next: (v.digest || v.status).slice(0, 80),
                          state: "검토",
                          step: book.data.releases.length + 1,
                          note: v.digest,
                        },
                      ],
                    })
                  }
                >
                  업데이트 검토에 추가
                </button>
              </div>
            ))}
          </>
        )}
      </Book>
    </div>
  );
}
function View({ s, h }) {
  const k = s.provider,
    [item, pick] = useState(k === "netbox" ? "장비" : "");
  const q = useRemote(s.id, "inspect", { item }),
    data = q.data;
  return (
    <div className="wa-stack">
      <div className="wf-row">
        {k === "netbox" &&
          ["장비", "IP", "랙", "케이블"].map((v) => (
            <button key={v} aria-pressed={item === v} onClick={() => pick(v)}>
              {v}
            </button>
          ))}
        {item && k !== "netbox" && <button onClick={() => pick("")}>목록으로</button>}
        <button disabled={q.isFetching} onClick={() => q.refetch()}>
          새로고침
        </button>
      </div>
      <QueryState query={q} />
      {data && <Data key={item} h={h} s={s} item={item} pick={pick} data={data} refresh={q.refetch} />}
      {data && !data.items.length && <small>조회된 항목이 없습니다.</small>}
    </div>
  );
}
function Data({ s, h, item, pick, data, refresh }) {
  const k = s.provider,
    a = data.items;
  const [choice, set] = useState(""),
    [ids, mark] = useState([]),
    [confirm, ask] = useState(""),
    [sendLink, chooseLink] = useState(""),
    [query, search] = useState("");
  const filter = (
    <input
      aria-label="결과 검색"
      placeholder="결과에서 검색"
      value={query}
      onChange={(e) => search(e.target.value)}
    />
  );
  const results = a.filter((x) => Object.values(x).join(" ").toLowerCase().includes(query.toLowerCase()));
  if (k === "jaeger" || k === "tempo") {
    if (!item)
      return a.map((r) => (
        <button key={r.id} onClick={() => pick(r.id)}>
          {r.name} · {r.id.slice(0, 12)}
        </button>
      ));
    const total = Math.max(1, ...a.map((v) => v.start + v.duration)),
      slow = Math.max(...a.map((v) => v.duration));
    return (
      <>
        <small>{item} · 지연이 긴 순으로 최대 250개 구간을 시간순으로 표시합니다.</small>
        {a.map((v, i) => (
          <div key={i} data-alert={slow === v.duration}>
            <small>
              {v.service} / {v.name} · {v.duration.toFixed(2)} ms
            </small>
            <div style={{ height: 6, background: "var(--surface0)" }}>
              <div
                style={{
                  background: slow === v.duration ? "var(--red)" : "var(--mauve)",
                  height: 6,
                  marginLeft: (100 * v.start) / total + "%",
                  width: (100 * v.duration) / total + "%",
                  minWidth: 1,
                }}
              />
            </div>
          </div>
        ))}
      </>
    );
  }
  if (k === "netbox" || k === "phpipam")
    return (
      <>
        {filter}
        <small>
          {data.cidr || item} · {results.length} / {data.count}
        </small>
        <Book h={h} name="atlas">
          {(b) => (
            <button
              disabled={!results.length || (k === "netbox" && item !== "장비")}
              onClick={() => {
                if (k === "netbox") {
                  const fresh = results.filter((x) => !b.data.machines.some((m) => m.name === x.name));
                  b.save({
                    machines: [
                      ...b.data.machines,
                      ...fresh.map((x) => ({
                        id: uid(),
                        name: x.name.slice(0, 80),
                        rack: x.rack,
                        role: "기타",
                        cpu: 0,
                        ram: 0,
                        note: x.site,
                      })),
                    ],
                  });
                } else {
                  const net = b.data.nets.find((n) => n.cidr === data.cidr) || {
                    id: uid(),
                    name: s.name,
                    cidr: data.cidr,
                  };
                  const ips = results.filter(
                    (x) => !b.data.ips.some((v) => v.net === net.id && v.ip === x.ip),
                  );
                  b.save({
                    nets: b.data.nets.includes(net) ? b.data.nets : [...b.data.nets, net],
                    ips: [
                      ...b.data.ips,
                      ...ips.map((x) => ({ ...x, id: uid(), net: net.id, name: x.name.slice(0, 80) })),
                    ],
                  });
                }
              }}
            >
              {k === "netbox" ? "장비 인벤토리로 가져오기" : "IP 주소 관리로 가져오기"}
            </button>
          )}
        </Book>
        {results.map((v, i) => (
          <div className="wa-pair" key={i}>
            <b>{v.name}</b>
            {[v.ip, v.status, v.site, v.rack, v.state, v.left, v.right].filter(Boolean).join(" · ")}
          </div>
        ))}
      </>
    );
  if (k === "librenms")
    return (
      <>
        {filter}
        <Choice
          name="장비 ID"
          value={choice}
          onChange={set}
          empty="전체 장비"
          list={[...new Set(a.map((v) => String(v.device)))].map((x) => [x, x])}
        />
        {results
          .filter((x) => !choice || String(x.device) === choice)
          .sort((a, b) => b.rx + b.tx - a.rx - a.tx)
          .map((r, i) => (
            <div className="wa-pair" key={i}>
              <b>
                {r.device} / {r.name} · {r.state}
              </b>
              ↓ {r.rx.toFixed(2)} ↑ {r.tx.toFixed(2)} Mbps
            </div>
          ))}
      </>
    );
  if (k === "scrutiny")
    return (
      <Book h={h} name="baselines">
        {(b) => {
          const base = b.data.sources[s.id];
          return (
            <>
              <button
                onClick={() =>
                  b.save({ sources: { ...b.data.sources, [s.id]: { at: Date.now(), items: a } } })
                }
              >
                현재 상태를 비교 기준으로 저장
              </button>
              {base && <small>{new Date(base.at).toLocaleString()} 대비</small>}
              {a.map((d, i) => {
                const prev = base?.items.find((r) => r.name === d.name);
                const delta = (k) =>
                  prev?.[k] != null && d[k] != null
                    ? " (" + (d[k] - prev[k] > 0 ? "+" : "") + (d[k] - prev[k]) + ")"
                    : "";
                return (
                  <div className="wa-pair" key={i} data-alert={!!d.status}>
                    <b>
                      {d.name} · {d.status ? "경고" : "정상"}
                    </b>
                    {d.temp ?? "—"}°C{delta("temp")} · 마모 {d.wear ?? "—"}%{delta("wear")} · {d.hours ?? "—"}
                    h{delta("hours")}
                  </div>
                );
              })}
            </>
          );
        }}
      </Book>
    );
  if (k === "renovate")
    return (
      <>
        {filter}
        {results.map((v) => (
          <div className="wa-list" key={v.id}>
            <a href={safe(v.url)} rel="noreferrer" target="_blank">
              #{v.id} · {v.name}
            </a>
            <small>
              {v.branch} → {v.base} · {v.at}
            </small>
          </div>
        ))}
      </>
    );
  if (k === "audiobookshelf")
    return (
      <>
        {filter}
        <b>
          최근 100회 중 {results.length}회 · {Math.round(results.reduce((n, v) => n + v.seconds, 0) / 60)}분
        </b>
        {results.map((v, i) => (
          <div className="wa-pair" key={i}>
            {v.name} · {Math.round(v.seconds / 60)}분 <small>{new Date(v.at).toLocaleString()}</small>
          </div>
        ))}
      </>
    );
  if (k === "karakeep") {
    const links = results.filter((v) => safe(v.url) && ids.includes(v.id));
    return (
      <>
        {filter}
        <details>
          <summary>독에서 Karakeep으로 보내기</summary>
          <Choice
            name="보낼 링크"
            value={sendLink}
            list={choices(h.links.filter((v) => safe(v.url)))}
            onChange={chooseLink}
          />
          <Confirm value={confirm} change={ask} />
          {h.links
            .filter((v) => safe(v.url) && sendLink === v.id)
            .map((v) => (
              <div key={v.id}>
                <small>{v.url}</small>
                <button
                  disabled={confirm !== s.name || h.busy || a.some((x) => x.url === v.url)}
                  onClick={() =>
                    h.perform(async () => {
                      await remote(s.id, "publishlink", {
                        revision: data.revision,
                        confirm,
                        item: v.url,
                        question: v.name,
                      });
                      chooseLink("");
                      ask("");
                      refresh();
                    }, "보냈습니다.")
                  }
                >
                  선택한 링크 전송
                </button>
              </div>
            ))}
        </details>
        <Choice name="가져올 카테고리" list={groups(h)} value={choice} onChange={set} />
        {results.map((v) => (
          <div key={v.id}>
            <label>
              <input type="checkbox" checked={ids.includes(v.id)} onChange={() => mark(checked(ids, v.id))} />
              {v.name} · {v.tags.join(", ")}
            </label>
          </div>
        ))}
        <Review
          h={h}
          source={
            choice && links.length
              ? JSON.stringify({
                  bookmarks: links.map((v) => ({ name: v.name.slice(0, 80), url: v.url, category: choice })),
                })
              : ""
          }
        />
      </>
    );
  }
  if (k === "immich")
    return (
      <>
        <Choice name="사진 범위" empty="최근 사진" list={choices(data.albums)} value={item} onChange={pick} />
        {filter}
        <div className="wa-grid">
          {results.map((r) => (
            <button key={r.id} aria-pressed={ids.includes(r.id)} onClick={() => mark(checked(ids, r.id))}>
              <img
                loading="lazy"
                alt={r.name}
                src={appUrl("api/integrations/immich/" + s.id + "/thumbnail/" + r.id)}
                width="74"
                height="74"
                style={{ objectFit: "cover", borderRadius: 8 }}
              />
              {r.day} {r.city} {ids.includes(r.id) ? "✓" : ""}
            </button>
          ))}
        </div>
        <Choice name="추가할 앨범" value={choice} list={choices(data.albums)} onChange={set} />
        <input
          placeholder="관리자 동작 확인 · 연결 이름"
          aria-label="앨범 변경 확인"
          value={confirm}
          onChange={(e) => ask(e.target.value)}
        />
        {["add", "remove"].map((op) => (
          <button
            key={op}
            disabled={!ids.length || confirm !== s.name || !(op === "add" ? choice : item)}
            onClick={() =>
              h.perform(async () => {
                const r = await remote(s.id, "album", {
                  item: op === "add" ? choice : item,
                  context: ids.join(","),
                  revision: data.revision,
                  confirm,
                  question: op,
                });
                mark([]);
                ask("");
                refresh();
                if (r.done !== r.total) throw Error(r.total + "건 중 " + r.done + "건 처리했습니다.");
              }, "앨범을 편집했습니다.")
            }
          >
            {ids.length}장 {op === "add" ? "선택 앨범에 추가" : "현재 앨범에서 제외"}
          </button>
        ))}
      </>
    );
  if (k === "nocodb") {
    const cols = [...new Set(a.flatMap(Object.keys))],
      values = results.map((x) => x[choice]).filter((x) => typeof x === "number");
    return (
      <>
        {filter}
        <small>
          전체 {data.count}행 중 처음 100행을 읽습니다. 위젯 추가에서 NocoDB 현황을 선택할 수 있습니다.
        </small>
        <Choice name="집계 열" value={choice} list={cols.map((k) => [k, k])} onChange={set} />
        {!!values.length && (
          <span>
            {values.length}건 합계 {values.reduce((n, v) => n + v, 0)} · 평균{" "}
            {values.reduce((n, v) => n + v, 0) / values.length}
          </span>
        )}
        <button onClick={() => download("table.json", JSON.stringify(results, null, 2))}>
          선택한 표 저장
        </button>
        <Book h={h} name="prices">
          {(b) => (
            <button
              disabled={!choice || !values.length}
              onClick={() =>
                b.save({
                  prices: [
                    ...b.data.prices,
                    {
                      id: uid(),
                      name: (s.name + " · " + choice).slice(0, 80),
                      goal: 0,
                      history: values
                        .filter((n) => n >= 0)
                        .slice(-100)
                        .map((value, i) => ({ at: Date.now() - values.length + i, value })),
                    },
                  ],
                })
              }
            >
              가격 추적에 숫자 열 복사
            </button>
          )}
        </Book>
        {results.map((r, i) => (
          <div className="wa-pair" key={i}>
            {Object.entries(r).map(([k, v]) => (
              <small key={k}>
                {k} · {String(v)}
              </small>
            ))}
          </div>
        ))}
      </>
    );
  }
  return null;
}
