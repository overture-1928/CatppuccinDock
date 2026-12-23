export { SiteList } from "./Sidebar";
export { BarEditor } from "../../apps/collections/Personal";
import { useEffect, useState } from "react";
import { apps } from "../../apps/catalog";
import { centerCommands } from "../../studio/Commands";
import { ancestry, embeddedUrl, removeBranch } from "./tree";

function Select({ label, value, options, change, empty = "선택하세요" }) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value || ""} onChange={(e) => change(e.target.value)}>
        {empty && <option value="">{empty}</option>}
        {options.map(([id, title]) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
      </select>
    </label>
  );
}
const links = (h) => h.links.map((l) => [l.id, l.name]);
function options(h) {
  return [...apps.map((a) => [a.id, a.name]), ...h.widgets.map((w) => ["widget-" + w.id, w.name])];
}
export function PreviewSettings({ h }) {
  const { slot, previews } = h.wave.data;
  const items = options(h),
    placed = h.board.bookmarks.query.data?.tiles || [];
  const [id, pick] = useState(""),
    [to, target] = useState("");
  const rows = Object.entries(previews);
  const label = (key) => items.find(([id]) => id === key)?.[1] || "없는 위젯";
  return (
    <>
      <small>
        북마크에 배치한 위젯 한 칸을 고르세요. 연결한 링크 위에 마우스를 올리거나 키보드로 이동하면 그
        칸에서만 미리 봅니다. 핀으로 고정할 수 있어요.
      </small>
      <Select
        label="미리보기 자리"
        value={slot}
        options={placed.map((t) => [t.i, label(t.i)])}
        empty="사용 안 함"
        change={(v) => h.wave.save({ slot: v || null })}
      />
      {!placed.length && <small>하단 연필 → 북마크에 배치에서 카드를 먼저 추가하세요.</small>}
      <Select
        label="미리 볼 북마크"
        value={id}
        options={links(h)}
        change={(v) => {
          pick(v);
          target(previews[v] || "");
        }}
      />
      <Select
        label="대신 보여줄 위젯"
        value={to}
        options={items.filter(([k]) => k !== slot)}
        change={target}
      />
      <button
        disabled={!id || !to || !slot || to === slot}
        onClick={async () => {
          if (await h.wave.save({ previews: { ...previews, [id]: to } })) {
            pick("");
            target("");
          }
        }}
      >
        미리보기 연결
      </button>
      {rows.map(([k, v]) => (
        <div className="hc-row" key={k}>
          {h.links.find((l) => l.id === k)?.name || "삭제된 링크"} → {label(v)}
          <button
            onClick={() => h.wave.save({ previews: Object.fromEntries(rows.filter((r) => r[0] !== k)) })}
          >
            연결 해제
          </button>
        </div>
      ))}
    </>
  );
}
export function SignalSettings({ h }) {
  const { signals } = h.wave.data;
  return (
    <>
      <small>
        연결된 위젯에서 목록의 한 행이나 VM을 고르면 전달받는 카드까지 경로를 표시합니다. 화면에서 움직임을
        줄인 경우 테두리로만 표시합니다.
      </small>
      <label>
        <input type="checkbox" checked={signals} onChange={() => h.wave.save({ signals: !signals })} />
        데이터 전달 경로 표시
      </label>
      <button
        onClick={() =>
          centerCommands(h)
            .find((c) => c.pin === "배치/위젯 데이터 전달")
            ?.run()
        }
      >
        위젯 데이터 전달 설정
      </button>
    </>
  );
}
export function WebSettings({ h }) {
  const { frames } = h.wave.data;
  const [id, pick] = useState("");
  return (
    <>
      <small>
        링크 옆의 패널 버튼으로 엽니다. 다른 출처의 HTTPS 주소만 허용합니다. 사이트가 내장을 차단하거나
        로그인이 필요하면 새 탭에서 여세요.
      </small>
      <Select
        label="패널을 사용할 링크"
        value={id}
        options={links(h).filter(
          ([k], i) => !frames.includes(k) && embeddedUrl(h.links[i].url, location.origin),
        )}
        change={pick}
      />
      <button
        disabled={!id}
        onClick={async () => {
          if (await h.wave.save({ frames: [...frames, id] })) pick("");
        }}
      >
        웹 패널 연결
      </button>
      {frames.map((k) => (
        <div className="hc-row" key={k}>
          {h.links.find((l) => l.id === k)?.name || "삭제된 링크"}
          <button onClick={() => h.wave.save({ frames: frames.filter((key) => key !== k) })}>
            패널 제거
          </button>
        </div>
      ))}
    </>
  );
}
export function WheelSettings({ h }) {
  const { wheel, trigger } = h.wave.data;
  const items = [
    ["search", "검색"],
    ...links(h).map(([k, v]) => ["link/" + k, v]),
    ...apps.map((a) => ["app/" + a.id, a.name]),
    ...centerCommands(h).map((c) => ["center/" + c.pin, c.section + " · " + c.label]),
  ];
  const [term, search] = useState(""),
    [next, add] = useState("");
  function swap(i, j) {
    const a = wheel.slice();
    [a[i], a[j]] = [a[j], a[i]];
    h.wave.save({ wheel: a });
  }
  return (
    <>
      <small>
        항목을 추가하면 독의 빈 공간에서 퀵 메뉴를 열 수 있어요. Alt + Q로 열고 방향키로 이동합니다. 모두 빼면
        꺼집니다.
      </small>
      <Select
        label="퀵 메뉴 열기"
        empty=""
        value={trigger}
        options={[
          ["middle", "마우스 가운데 버튼"],
          ["right", "마우스 오른쪽 버튼"],
          ["keyboard", "키보드만"],
        ]}
        change={(trigger) => h.wave.save({ trigger })}
      />
      {wheel.map((k, i) => (
        <div key={k} className="hc-row">
          {i + 1} · {items.find((t) => t[0] === k)?.[1] || "사용할 수 없음"}
          <button disabled={!i} onClick={() => swap(i, i - 1)}>
            위로
          </button>
          <button onClick={() => h.wave.save({ wheel: wheel.filter((v) => v !== k) })}>빼기</button>
        </div>
      ))}
      <label>
        빠른 동작 검색
        <input
          value={term}
          onChange={(e) => {
            search(e.target.value);
            add("");
          }}
        />
      </label>
      <Select
        label="빠른 동작"
        change={add}
        value={next}
        options={items.filter(([k, v]) => !wheel.includes(k) && v.toLowerCase().includes(term.toLowerCase()))}
      />
      <button
        disabled={!next || wheel.length >= 8}
        onClick={async () => {
          if (await h.wave.save({ wheel: [...wheel, next] })) {
            add("");
            search("");
          }
        }}
      >
        퀵 메뉴에 추가 ({wheel.length}/8)
      </button>
    </>
  );
}
const defaults = { border: 1, opacity: 100, radius: 5, shadow: 10, spacing: 4, hover: "기본" };
export function Appearance({ h }) {
  const [skin, set] = useState(h.wave.data.skin || defaults);
  const change = (patch) => {
    const value = { ...skin, ...patch };
    set(value);
    h.trySkin(value);
  };
  useEffect(() => () => h.trySkin(undefined), [h.trySkin]);
  return (
    <>
      <small>독 외곽과 오른쪽 링크에만 적용합니다. 저장하기 전에 닫으면 이전 설정으로 돌아갑니다.</small>
      <div
        className="wv-sample"
        style={{
          borderRadius: skin.radius,
          borderWidth: skin.border,
          boxShadow: "0 4px " + skin.shadow + "px #0006",
          background: "color-mix(in srgb,var(--base) " + skin.opacity + "%,transparent)",
          gap: skin.spacing,
        }}
      >
        <b>myself</b>
        <span>GitHub</span>
        <span>Jellyfin</span>
      </div>
      {Object.entries({
        border: ["테두리", 0, 4],
        radius: ["모서리", 0, 32],
        opacity: ["불투명도", 45, 100],
        shadow: ["그림자", 0, 48],
        spacing: ["링크 간격", 0, 12],
      }).map(([key, [name, min, max]]) => (
        <label key={key}>
          {name} · {skin[key]}
          {key === "opacity" ? "%" : "px"}
          <input
            aria-label={name}
            type="range"
            min={min}
            max={max}
            value={skin[key]}
            onChange={(e) => change({ [key]: +e.target.value })}
          />
        </label>
      ))}
      <Select
        label="호버 효과"
        value={skin.hover}
        options={["기본", "강조", "밑줄", "이동"].map((n) => [n, n])}
        empty=""
        change={(hover) => change({ hover })}
      />
      <div className="hc-row">
        <button
          onClick={async () => {
            if (await h.wave.save({ skin: null })) {
              set(defaults);
              h.trySkin(undefined);
            }
          }}
        >
          기본 디자인 복원
        </button>
        <button onClick={() => h.wave.save({ skin })}>독 디자인 저장</button>
      </div>
    </>
  );
}
export function FolderSettings({ h }) {
  const groups = h.page.tabs.flatMap((t) =>
    t.categories.map((g) => ({ ...g, title: t.name + " / " + g.name })),
  );
  const [cat, category] = useState(
    h.page.tabs.find((t) => t.id === h.activeTab)?.categories[0]?.id || groups[0]?.id,
  );
  const [id, pick] = useState(""),
    [name, type] = useState("");
  const { folders } = h.wave.data;
  const rows = folders.filter((f) => f.category === cat);
  const opts = rows.map((f) => [
    f.id,
    ancestry(rows, f.id)
      .map((t) => t.title)
      .join(" / "),
  ]);
  const group = groups.find((g) => g.id === cat),
    active = rows.find((f) => f.id === id);
  const save = (folders) => h.wave.save({ folders });
  function change(patch) {
    return save(folders.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }
  function toggle(key) {
    const checked = active.links.includes(key);
    return save(
      folders.map((f) =>
        f.id === id && !checked
          ? { ...f, links: [...f.links, key] }
          : { ...f, links: f.links.filter((k) => k !== key) },
      ),
    );
  }
  async function create() {
    const k = crypto.randomUUID();
    if (
      await save([...folders, { category: cat, id: k, title: name.trim(), parent: id || null, links: [] }])
    ) {
      pick(k);
      type("");
    }
  }
  return (
    <>
      <small>
        폴더를 고른 뒤 이름을 입력해 그 안에 새 폴더를 만드세요. 체크한 링크는 원래 카테고리에서 폴더로 묶여
        보입니다. 빈 폴더는 편집할 때만 표시됩니다.
      </small>
      <Select
        label="대상 카테고리"
        value={cat}
        options={groups.map((g) => [g.id, g.title])}
        empty=""
        change={(k) => {
          category(k);
          pick("");
        }}
      />
      <Select label="편집할 폴더" value={id} options={opts} empty="카테고리 최상위" change={pick} />
      <label>
        폴더 이름
        <input maxLength={80} value={name} onChange={(e) => type(e.target.value)} />
      </label>
      <div className="hc-row">
        <button disabled={!group || !name.trim() || ancestry(rows, id).length >= 8} onClick={create}>
          {id ? "하위 폴더 만들기" : "폴더 만들기"}
        </button>
        {active && (
          <>
            <button
              disabled={!name.trim()}
              onClick={async () => {
                if (await change({ title: name.trim() })) type("");
              }}
            >
              이름 변경
            </button>
            <button
              onClick={async () => {
                if (await save(removeBranch(folders, id))) pick(active.parent || "");
              }}
            >
              폴더만 삭제
            </button>
          </>
        )}
      </div>
      {active && (
        <>
          <Select
            label="상위 폴더"
            value={active.parent}
            empty="최상위"
            options={opts.filter(([key]) => !ancestry(rows, key).some((f) => f.id === id))}
            change={(v) => change({ parent: v || null })}
          />
          {group?.links.map((l) => {
            const taken = h.settings.folders.some((f) => f.ids.includes(l.id));
            const prev = rows.find((f) => f.links.includes(l.id));
            return (
              <label key={l.id}>
                <input
                  type="checkbox"
                  checked={active.links.includes(l.id)}
                  disabled={taken}
                  onChange={() => toggle(l.id)}
                />
                {l.name}
                {taken
                  ? " · 기존 폴더에서 먼저 해제"
                  : prev && prev.id !== id
                    ? " · " + prev.title + "에서 이동"
                    : ""}
              </label>
            );
          })}
        </>
      )}
      {folders.some((f) => !groups.some((g) => g.id === f.category)) && (
        <button onClick={() => save(folders.filter((f) => groups.some((g) => g.id === f.category)))}>
          삭제한 카테고리의 폴더 설정 정리
        </button>
      )}
    </>
  );
}
