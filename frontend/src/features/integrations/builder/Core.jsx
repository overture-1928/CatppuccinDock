import { useState } from "react";
import { api } from "../../../shared/lib/api";
import { services } from "../providers";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Records, Choice, choices, field, opt } from "../../apps/collections/Records";
import { apps } from "../../apps/catalog";
import { toggle } from "../bindings/logic";
import { write } from "../../dock/center/useHub";
import { searchSettings } from "../../settings/settingsSearch";
import { appUrl } from "../../../shared/lib/navigation";
import { waveNames } from "../../dock/editor/names";
import { go } from "./deck";

export function CheckList({ name, list, value, change }) {
  const [q, set] = useState("");
  return (
    <details className="wa-wide">
      <summary>
        {name} · {value.length}
      </summary>
      {list.length > 8 && (
        <input placeholder={name + " 검색"} value={q} onChange={(e) => set(e.target.value)} />
      )}
      <div className="un-picks">
        {list
          .filter(([, text]) => text?.toLowerCase().includes(q.toLowerCase()))
          .map(([id, label]) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={value.includes(id)}
                onChange={() => change(toggle(value, id))}
              />
              {label}
            </label>
          ))}
      </div>
      {!list.length && <small>등록된 항목이 없습니다.</small>}
    </details>
  );
}
function Profiles({ h }) {
  const cache = useQueryClient();
  return (
    <Records
      book={h.linkup}
      group="profiles"
      title="서비스"
      seed={{ servers: [], assets: [], widgets: [], preview: false }}
      fields={{ link: field("대표 북마크", choices(h.links)), cluster: opt("클러스터") }}
      editExtra={(v, on) => (
        <>
          {Object.entries({
            servers: ["서버", h.services],
            assets: ["장비", h.extra.assets || []],
            widgets: ["위젯", h.widgets],
          }).map(([k, [label, rows]]) => (
            <CheckList
              key={k}
              name={label}
              list={choices(rows)}
              value={v[k]}
              change={(ids) => {
                on(k, ids);
                if (k === "servers" && !ids.includes(v.primary)) on("primary", "");
              }}
            />
          ))}
          <Choice
            name="대표 서버"
            list={choices(h.services.filter((s) => v.servers.includes(s.id)))}
            value={v.primary}
            onChange={(id) => on("primary", id)}
            empty="첫 번째 서버"
          />
          <label>
            <input type="checkbox" checked={v.preview} onChange={(e) => on("preview", e.target.checked)} />
            마우스를 올리면 페이지 변경 확인
          </label>
        </>
      )}
    >
      {(v) => (
        <>
          <small>
            {v.cluster} · 서버 {v.servers.length} · 장비 {v.assets.length} · 위젯 {v.widgets.length}
          </small>
          <button
            onClick={() =>
              h.perform(async () => {
                await write("pages/" + v.link, {});
                for (const key of [
                  ["dock-page", h.owner, v.link],
                  ["dock-pages", h.owner],
                ])
                  await cache.invalidateQueries({ queryKey: key });
              }, "현재 페이지를 보관했습니다.")
            }
          >
            페이지 새로 보관
          </button>
          <button onClick={() => go(h, "북마크", "북마크 실행과 제어")}>실행 동작</button>
        </>
      )}
    </Records>
  );
}
export function tileNames(h) {
  return (h.board.bookmarks.query.data?.tiles || []).map(({ i }) => [
    i,
    apps.find((a) => a.id === i)?.name || h.widgets.find((w) => "widget-" + w.id === i)?.name || i,
  ]);
}
function Desktop({ h }) {
  const { pref, current, change, desktops, place } = h.deck;
  return (
    <>
      <Choice
        name="사용할 화면"
        value={pref.id || ""}
        onChange={(id) => change({ id })}
        list={[["all", "기본 · 전체 표시"], ...choices(desktops)]}
        empty={"자동 · " + (current?.name || "기본")}
      />
      <label>
        <input type="checkbox" checked={!!pref.gps} onChange={(e) => change({ gps: e.target.checked })} />이
        기기에서 위치 사용
      </label>
      <small>
        위치 조건을 저장할 때 소수점 둘째 자리까지의 좌표가 계정에 저장됩니다. 여러 조건이 맞으면 목록의 첫
        화면을 사용합니다. 앱은 마지막으로 연 앱을 기준으로 합니다.
      </small>
      <Records
        book={h.linkup}
        group="desktops"
        title="데스크톱"
        seed={{ tiles: [], automatic: false,links:[],apps:[] }}
        fields={{
          start: opt("시작", "time"),
          end: opt("종료", "time"),
          app: opt("앱", choices(apps)),
          place: opt("위치"),
          documents:opt("관련 문서 검색어"),
        }}
        editExtra={(v, on) => (
          <>
            <CheckList
              name="오른쪽에 표시할 카드"
              list={tileNames(h)}
              value={v.tiles}
              change={(ids) => on("tiles", ids)}
            />
            <CheckList name="프로젝트 북마크" list={choices(h.links)} value={v.links||[]} change={ids=>on("links",ids)}/>
            <CheckList name="함께 쓸 앱" list={choices(apps)} value={v.apps||[]} change={ids=>on("apps",ids)}/>
            {place && (
              <button type="button" onClick={() => on("place", place)}>
                현재 위치 지정
              </button>
            )}
            <label>
              <input
                type="checkbox"
                checked={v.automatic}
                onChange={(e) => on("automatic", e.target.checked)}
              />
              조건에 따라 자동 전환
            </label>
          </>
        )}
      >
        {(v) => (
          <button onClick={() => change({ id: v.id })}>
            {v.tiles.length}개 표시 · {v.id === current?.id ? "사용 중" : "전환"}
          </button>
        )}
      </Records>
    </>
  );
}
function Filters({ h }) {
  const { pref, profiles, change } = h.deck;
  const clusters = [...new Set(profiles.map((v) => v.cluster).filter(Boolean))];
  return (
    <>
      <Choice
        name="서비스 위젯"
        list={choices(profiles.filter((p) => p.widgets.length))}
        value={pref.profile || ""}
        onChange={(profile) => change({ profile, cluster: "", server: "" })}
        empty="전체"
      />
      <Choice
        name="클러스터"
        value={pref.cluster || ""}
        onChange={(cluster) => change({ cluster, server: "", profile: "" })}
        list={clusters.map((v) => [v, v])}
        empty="전체"
      />
      <Choice
        name="서버"
        value={pref.server || ""}
        onChange={(server) => change({ server, profile: "" })}
        list={choices(
          h.services.filter(
            (s) =>
              !pref.cluster || profiles.some((v) => v.cluster === pref.cluster && v.servers.includes(s.id)),
          ),
        )}
        empty="전체"
      />
      <Choice
        name="조회 구간"
        value={pref.period || ""}
        onChange={(period) => change({ period })}
        list={[
          ["1h", "한 시간"],
          ["24h", "하루"],
          ["6h", "여섯 시간"],
        ]}
        empty="위젯 기본값"
      />
      <small>이 기기의 북마크와 위젯 탭에 적용됩니다. 시간은 구간을 지원하는 차트에 적용됩니다.</small>
      <button onClick={() => change({ profile: "", server: "", cluster: "", period: "" })}>
        필터 초기화
      </button>
    </>
  );
}
function Settings({ h }) {
  const [q, set] = useState("");
  const nav = useQuery({ queryKey: ["bench-nav", h.owner], queryFn: () => api("navigation") });
  const sections = (nav.data?.order || []).map((id) => ({ id, name: services[id]?.name || id }));
  const term = q.trim().toLowerCase();
  return (
    <>
      <input placeholder="설정 또는 기능 검색" value={q} onChange={(e) => set(e.target.value)} />
      {[
        ["fixed", "독 높이 고정"],
        ["focus", "집중 모드"],
        ["captures", "보관한 페이지 미리보기"],
      ]
        .filter(([, n]) => n.includes(term))
        .map(([k, n]) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={k === "captures" ? h.extra.captures !== false : !!h.settings[k]}
              onChange={(e) =>
                k === "captures"
                  ? h.saveExtra({ captures: e.target.checked })
                  : h.save({ [k]: e.target.checked })
              }
            />
            {n}
          </label>
        ))}
      {term && (
        <div className="wa-list">
          {Object.entries(waveNames).flatMap(([panel, rows]) =>
            Object.keys(rows)
              .filter((n) => n.toLowerCase().includes(term))
              .map((n) => (
                <button key={n} onClick={() => go(h, panel, n)}>
                  {panel} · {n}
                </button>
              )),
          )}
          {searchSettings(sections, term).map((v) => (
            <a
              key={v.title + v.section}
              href={appUrl(
                "admin/?section=" +
                  encodeURIComponent(v.section) +
                  (v.anchor ? "&anchor=" + encodeURIComponent(v.anchor) : ""),
              )}
            >
              {v.title}
            </a>
          ))}
        </div>
      )}
    </>
  );
}
export default function Core({ h, title }) {
  if (!h.linkup.data) return <button onClick={() => h.linkup.retry()}>불러오기</button>;
  const Editor = title.includes("서비스")
    ? Profiles
    : title.includes("필터")
      ? Filters
      : title.includes("검색")
        ? Settings
        : Desktop;
  return <Editor h={h} />;
}
