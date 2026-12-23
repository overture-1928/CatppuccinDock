import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { Records, field, opt, choices, pick, Choice } from "../../apps/collections/Records";
import { frequency, toggle, runtime, supported, groups } from "./logic";
import { inventory } from "./runtime";
import { extraFields } from "../../../modules/sources/list";
import { QueryState } from "../../dock/center/Bridge";

export function Target({ h, id, change }) {
  const server = h.services.find((s) => s.id === id);
  const q = useQuery({
    queryKey: ["run-inventory", h.owner, id],
    queryFn: () => inventory(server),
    enabled: !!server,
    staleTime: 10000,
  });
  if (!server) return null;
  return (
    <div className="wa-wide">
      <QueryState query={q} />
      <Choice
        name="실행 대상 선택"
        value=""
        list={(q.data?.rows || []).map((v) => [v.id, v.name + " · " + v.state])}
        onChange={(v) => change("target", v)}
      />
      {q.data && !q.data.controls && <small>조회 전용 · 실행하려면 관리자 제어를 허용하세요.</small>}
    </div>
  );
}
const menuItems = {
  북마크: ["열기", "주소 복사", "미니 제어판", "이름 복사", "검색", "상태 확인", "서비스 경로"],
  카테고리: ["전체 주소 복사", "이름 복사", "검색", "상태 확인"],
  위젯: ["새로고침", "위젯 탭", "이름 복사", "검색", "상태 확인"],
};
function Menus({ h }) {
  const items = { 북마크: h.links, 카테고리: groups(h), 위젯: h.widgets };
  return (
    <Records
      book={h.linkup}
      title="우클릭 메뉴"
      group="menus"
      seed={{ actions: [], target: "" }}
      fields={{ kind: pick("대상 종류", "북마크|카테고리|위젯") }}
      note=""
      validate={(d) =>
        !items[d.kind].some((r) => r.id === d.target) ||
        !d.actions.length ||
        d.actions.some((k) => !menuItems[d.kind].includes(k))
          ? "대상과 명령을 다시 선택하세요."
          : null
      }
      editExtra={(d, on) => (
        <div className="wa-stack wa-wide">
          <Choice
            name="적용 대상"
            value={d.target}
            list={choices(items[d.kind])}
            onChange={(v) => {
              on("target", v);
              on("actions", []);
            }}
          />
          <small>누른 순서대로 표시됩니다. Shift와 우클릭으로 기본 메뉴를 쓸 수 있습니다.</small>
          <div className="wf-row">
            {menuItems[d.kind].map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={d.actions.includes(k)}
                onClick={() => on("actions", toggle(d.actions, k))}
              >
                {d.actions.includes(k) ? d.actions.indexOf(k) + 1 + " · " : ""}
                {k}
              </button>
            ))}
          </div>
        </div>
      )}
    >
      {(v) => (
        <small>
          {items[v.kind].find((r) => r.id === v.target)?.name || "대상 없음"} · {v.actions.join(" › ")}
        </small>
      )}
    </Records>
  );
}
function Popular({ h }) {
  const [days, set] = useState("30"),
    [low, filter] = useState(false);
  const q = useQuery({
    queryKey: ["usage", h.owner],
    queryFn: () => api("hub/personal/usage"),
    refetchInterval: 60000,
  });
  const rows = frequency(h, q.data, +days);
  return (
    <div className="wa-list">
      <QueryState query={q} />
      <label>
        <input
          type="checkbox"
          checked={!!h.extra.usage}
          onChange={(e) => h.saveExtra({ usage: e.target.checked })}
        />{" "}
        사용 통계 수집
      </label>
      {!h.extra.usage && <small>수집을 켠 시점부터 사용량을 집계합니다.</small>}
      <Choice
        name="집계 기간"
        list={["1", "7", "30"].map((d) => [d, d + "일"])}
        value={days}
        onChange={set}
        empty=""
      />
      <label>
        <input type="checkbox" checked={low} onChange={(e) => filter(e.target.checked)} />한 번 이하로 사용한
        항목만
      </label>
      {rows
        .filter((r) => !low || r.count <= 1)
        .map((r) => (
          <div className="lk-line" key={r.type + r.id}>
            <b>{r.name}</b>
            <small>
              {r.type} · {r.count}회 ·{" "}
              {r.last ? new Date(r.last * 3600000).toLocaleDateString() : "기록 없음"}
            </small>
            <meter min="0" max={rows[0]?.count || 1} value={r.count} />
          </div>
        ))}
    </div>
  );
}
export default function Bindings({ h, title }) {
  if (title.startsWith("서비스")) return <Popular h={h} />;
  if (!h.linkup.data) return <button onClick={() => h.linkup.retry()}>다시 불러오기</button>;
  if (title.startsWith("우클릭")) return <Menus h={h} />;
  return (
    <>
      <small>
        연결한 링크를 길게 누르면 상태와 제어판이 열립니다. 드롭 파일은 1 MiB까지 전송 전 확인합니다.
      </small>
      <Records
        book={h.linkup}
        group="bindings"
        title="북마크 동작"
        seed={{ auto: false }}
        fields={{
          link: field("대상 북마크", choices(h.links)),
          server: opt("실행 서버", choices(runtime(h))),
          target: opt("컨테이너 이름 또는 게스트 ID"),
          drop: opt("파일 드롭", choices(supported(h, "immich", "stirlingpdf", "webdav", "minio"))),
          bucket: opt("MinIO 버킷"),
          metric: opt("배지 연결", choices(h.services)),
          field: opt("배지 지표 키"),
          unit: opt("단위"),
        }}
        validate={(d) =>
          d.auto && !(d.server && d.target)
            ? "실행 서버와 대상을 지정하세요."
            : h.linkup.data.bindings.some((b) => b.link === d.link && b.id !== d.id)
              ? "이 북마크의 기존 동작을 수정하세요."
              : null
        }
        editExtra={(d, on) => {
          const s = h.services.find((r) => r.id === d.metric),
            keys = [
              ...new Set([
                ...Object.keys(s?.metrics || {}),
                ...(extraFields[s?.provider] || []).map((a) => a[0]),
                ...(s?.provider === "github" ? ["reviews"] : []),
              ]),
            ];
          return (
            <>
              <Target h={h} id={d.server} change={on} />
              {s && (
                <Choice
                  name="배지 지표 선택"
                  value={d.field}
                  list={keys.map((k) => [
                    k,
                    (extraFields[s.provider]?.find((a) => a[0] === k)?.[1] || k) +
                      " · " +
                      (s.metrics?.[k] ?? "—"),
                  ])}
                  onChange={(v) => on("field", v)}
                />
              )}
              <label className="wa-wide">
                <input type="checkbox" checked={d.auto} onChange={(e) => on("auto", e.target.checked)} />
                클릭 시 중지된 대상 기동 후 열기
              </label>
              <small className="wa-wide">
                연결된 가용성 감시가 있으면 정상 응답까지 기다립니다. Proxmox는 실행 확인 문구를 요구합니다.
              </small>
            </>
          );
        }}
      >
        {(v) => (
          <small>
            {h.links.find((r) => r.id === v.link)?.name || "대상 없음"} ·{" "}
            {v.auto ? "자동 기동" : "길게 눌러 제어"} {v.field} {v.drop && " · 파일 드롭"}
          </small>
        )}
      </Records>
    </>
  );
}
