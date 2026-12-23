import {ask as askUser} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { apps } from "../../apps/catalog";
import { useCenter, write } from "./useHub";
import { useOps } from "./Desk";
import { Section, QueryState } from "./Bridge";
import { fileData } from "../../workspace/knowledge/Assistant";
import { Picker, Remove, Multi } from "../appearance/Customize";

const date = (t) => new Date(t * 1000).toLocaleString(displayLocale());
export function Versions() {
  const h = useCenter(),
    client = useQueryClient(),
    [key, pick] = useState(h.versionKey || ""),
    [selected, select] = useState("");
  const [kind, id] = key.split("/");
  const q = useQuery({
    queryKey: ["studio-versions", h.owner, key],
    queryFn: () => api("hub/studio/versions/" + key),
    enabled: !!key,
    staleTime: 0,
  });
  const current = useQuery({
    queryKey: ["workspace", h.owner, id],
    queryFn: () => api("workspace/" + id),
    enabled: kind === "app",
  });
  const entries = [
    ...apps.filter((x) => !x.local).map((x) => ({ id: "app/" + x.id, name: "앱 · " + x.name })),
    ...(h.board.dashboard.data?.widgets || []).map((x) => ({
      id: "widget/" + x.id,
      name: "위젯 · " + (x.title || h.board.catalog.data?.[x.widget_type]?.name || x.widget_type),
    })),
  ];
  const v = q.data?.items.find((r) => String(r.at) === selected);
  async function restore() {
    if (!await askUser("현재 내용을 선택한 버전으로 교체할까요?")) return;
    await h.perform(async () => {
      const d = h.board.dashboard.data;
      if (kind === "app") {
        const doc = await api("workspace/" + id, {
          method: "PUT",
          body: JSON.stringify({ revision: current.data.revision, records: v.data }),
        });
        client.setQueryData(["workspace", h.owner, id], doc);
        client.invalidateQueries({ queryKey: ["orbit", h.owner, id] });
      } else {
        await api("dashboard/layout", {
          method: "PUT",
          body: JSON.stringify({
            revision: d.revision,
            widgets: d.widgets.map((w) => (w.id === id ? { ...w, ...v.data } : w)),
          }),
        });
        await h.board.dashboard.refetch();
      }
      select("");
      await q.refetch();
    });
  }
  return (
    <Section name="앱과 위젯 버전 복원" open={!!h.versionKey}>
      <Picker
        label="복원 대상"
        value={key}
        items={entries}
        onChange={(x) => {
          pick(x);
          select("");
          h.viewVersion(x);
        }}
      />
      {key && (
        <>
          <QueryState query={q} />
          {q.data?.items.length ? (
            <Picker
              label="저장 시각"
              items={q.data.items.map((x) => ({
                id: String(x.at),
                name: date(x.at) + (Array.isArray(x.data) ? " · " + x.data.length + "개" : ""),
              }))}
              value={selected}
              onChange={select}
            />
          ) : (
            <small>이전 저장 기록이 없습니다.</small>
          )}
        </>
      )}
      {v && (
        <>
          <pre className="bridge-copy">{JSON.stringify(v.data, null, 2).slice(0, 8000)}</pre>
          <button disabled={kind === "app" && !current.data} onClick={restore}>
            이 버전 복원
          </button>
        </>
      )}
    </Section>
  );
}
function Tabs() {
  const h = useCenter(),
    [title, set] = useState(""),
    groups = h.studio.data.groups,
    tabs = h.tabImport;
  return (
    <>
      <small>
        북마크 메뉴에서 브라우저 확장을 받아 현재 창을 보내세요. 주소의 검색 매개변수와 해시는 제외됩니다.
        여러 탭 복원에는 팝업 허용이 필요합니다.
      </small>
      {tabs && (
        <>
          <input
            maxLength={80}
            placeholder="탭 묶음 이름"
            value={title}
            onChange={(e) => set(e.target.value)}
          />
          <div className="bridge-scroll">
            {tabs.map((t, i) => (
              <div key={i} className="hc-row">
                <small>
                  {t.title} · {t.url}
                </small>
                <Remove label={t.title} onClick={() => h.importTabs(tabs.filter((v) => v !== t))} />
              </div>
            ))}
          </div>
          <button
            disabled={!tabs.length || !title.trim()}
            onClick={async () => {
              if (await h.saveStudio({ groups: [...groups, { name: title, tabs }] })) h.importTabs(null);
            }}
          >
            선택한 탭 저장
          </button>
          <button onClick={() => h.importTabs(null)}>{tr("취소")}</button>
        </>
      )}
      {groups.map((g, i) => (
        <details key={i}>
          <summary>
            {g.name} · {g.tabs.length}{tr("개")}
          </summary>
          <div className="hc-row">
            <button
              onClick={() => g.tabs.forEach((t) => window.open(t.url, "_blank", "noopener,noreferrer"))}
            >
              모두 복원
            </button>
            <Remove
              confirm
              label={g.name}
              onClick={() => h.saveStudio({ groups: groups.filter((t) => t !== g) })}
            />
          </div>
          {g.tabs.map((t, j) => (
            <a className="hc-link" href={t.url} target="_blank" rel="noreferrer" key={j}>
              {t.title || t.url}
            </a>
          ))}
        </details>
      ))}
    </>
  );
}
function Temporary() {
  const h = useCenter(),
    [links, set] = useState(h.temporary?.links.map((l) => l.id) || []),
    [tiles, change] = useState(h.temporary?.tiles.map((t) => t.i) || []);
  const items = [...apps, ...h.widgets.map((x) => ({ ...x, id: "widget-" + x.id }))];
  return (
    <>
      <small>이번 창에서만 사용할 바로가기와 위젯을 선택하세요. 종료하면 원래 배치로 돌아갑니다.</small>
      <div className="hc-pair">
        <Multi items={h.links} value={links} set={set} />
        <Multi items={items} value={tiles} set={change} limit={12} />
      </div>
      <button
        disabled={!links.length && !tiles.length}
        onClick={() => {
          h.setTemporary({
            links: h.links.filter((l) => links.includes(l.id)),
            tiles: tiles.map((i, n) => ({
              i,
              x: (n % 2) * 6,
              y: Math.floor(n / 2) * 4,
              w: tiles.length === 1 ? 12 : 6,
              h: 4,
            })),
          });
          h.setPanel("");
          h.switchSurface("bookmarks");
        }}
      >
        임시 공간 열기
      </button>
      {h.temporary && <button onClick={() => h.setTemporary(null)}>임시 공간 종료</button>}
    </>
  );
}
import {Companion} from "../navigation/Companion"
function Controller() {
  const h = useCenter(),
    [name, set] = useState(h.receiver || "내 PC"),
    [target, pick] = useState(""),
    [app, change] = useState("");
  const device = h.remoteId;
  const q = useQuery({
    queryKey: ["remotes", h.owner, device],
    queryFn: () => write("studio/devices", { device }),
    refetchInterval: 4500,
  });
  const send = (command) =>
    h.perform(
      () => write("studio/devices", { device, target, command, app: command === "app" ? app : "" }),
      "명령을 보냈습니다.",
    );
  return (
    <>
      <div className="hc-row">
        <input
          aria-label="기기 이름"
          value={name}
          maxLength={50}
          onChange={(e) => set(e.target.value)}
          disabled={!!h.receiver}
        />
        <button
          disabled={!name.trim()}
          onClick={() => {
            if (h.receiver) write("studio/devices", { device, leave: true }).catch(() => {});
            h.listen(h.receiver ? "" : name.trim());
          }}
        >
          {h.receiver ? "수신 중지" : "이 창에서 수신 허용"}
        </button>
      </div>
      <small>
        같은 계정으로 로그인한 다른 기기에서 이 창을 제어할 수 있습니다. 탭이 절전 상태이면 수신이 지연될 수
        있습니다.
      </small>
      <Picker label="원격 기기" items={q.data?.devices || []} value={target} onChange={pick} />
      {target && (
        <>
          <div className="hc-row">
            {Object.entries({
              bookmarks: "북마크",
              calendar: "캘린더",
              widgets: "위젯",
              previous: "이전 곡",
              toggle: "재생 / 정지",
              next: "다음 곡",
            }).map(([k, l]) => (
              <button key={k} onClick={() => send(k)}>
                {l}
              </button>
            ))}
          </div>
          <Companion key={target} target={target} clear={()=>pick("")}/>
          <Picker items={apps} label={tr("앱")} value={app} onChange={change} />
          <button disabled={!app} onClick={() => send("app")}>
            {tr("앱 열기")}
          </button>
        </>
      )}
    </>
  );
}
function clipKind(x){
 if(x.image)return "이미지"
 const t=x.text.trim()
 if(/^https?:\/\/\S+$/i.test(t))return "URL"
 if(/^(?:\{|\[)/.test(t)){try{JSON.parse(t);return "JSON"}catch{/* plain text */}}
 if(/(^|\n)\s*(const |let |var |function |def |class |import |SELECT |#include |<\w+[ />]|[\x60]{3})|=>\s*\{|;\s*$/im.test(t))return "코드"
 return "텍스트"
}
function Clipboard() {
  const [category,filter]=useState("전체")
  const h = useCenter(),
    [text, type] = useState(""),
    [file, pick] = useState(null);
  const q = useQuery({
    queryKey: ["shared-clipboard", h.owner],
    queryFn: () => write("studio/clipboard", {}),
    refetchInterval: 8000,
    gcTime: 0,
  });
  const update = (remove) =>
    h.perform(async () => {
      const image = file && !remove ? await fileData(file) : "";
      await write("studio/clipboard", remove ? { remove } : { text, image });
      if (!remove) {
        type("");
        pick(null);
      }
      await q.refetch();
    });
  async function copy(entry) {
    if (!entry.image) return navigator.clipboard.writeText(entry.text);
    const img = new Image();
    img.src = "data:image/jpeg;base64," + entry.image;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d").drawImage(img, 0, 0);
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": await new Promise((done) => c.toBlob(done)) }),
    ]);
  }
  return (
    <>
      <small>직접 보낸 항목만 계정에 24시간 동안 최대 10개 보관합니다.</small>
      <textarea
        placeholder="다른 기기로 보낼 내용"
        maxLength={16000}
        value={text}
        onChange={(e) => type(e.target.value)}
        onPaste={(e) => {
          if (e.clipboardData.files.length) pick(e.clipboardData.files[0]);
        }}
      />
      <input
        key={String(!!file)}
        type="file" aria-label={tr("클립보드로 보낼 이미지")}
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => pick(e.target.files[0])}
      />
      <div className="hc-row">
        <button disabled={!file && !text.trim()} onClick={() => update("")}>
          {file?.name} 보내기
        </button>
        <button onClick={() => q.refetch()}>{tr("새로고침")}</button>
      </div>
      <QueryState query={q} />
      <div className="nx-values">{["전체","URL","코드","JSON","텍스트","이미지"].map(k=><button key={k} aria-pressed={k===category} onClick={()=>filter(k)}>{k}</button>)}</div>
      {q.data?.items.filter(x=>category==="전체"||clipKind(x)===category).map((x) => (
        <div key={x.id} className="hc-card"><small>{clipKind(x)}</small>
          <div className="hc-row">
            <small>{date(x.at)}</small>
            <button onClick={() => h.perform(() => copy(x), "복사했습니다.")}>
              {x.image ? "이미지 복사" : "복사"}
            </button>
            {x.image && x.text && (
              <button onClick={() => h.perform(() => copy({ text: x.text }), "복사했습니다.")}>
                본문 복사
              </button>
            )}
            <Remove label="클립" onClick={() => update(x.id)} />
          </div>
          {x.image && (
            <img alt="공유한 이미지" className="canvas-image" src={"data:image/jpeg;base64," + x.image} />
          )}
          <div className="bridge-copy">{x.text}</div>
        </div>
      ))}
    </>
  );
}
export function Continuity() {
  const h = useCenter();
  return (
    <>
      <Section name="임시 작업 공간">
        <Temporary />
      </Section>
      <Section name="모바일 리모컨">
        <Controller />
      </Section>
      {h.studio.data && (
        <Section name="브라우저 탭 동기화" open={!!h.tabImport}>
          <Tabs />
        </Section>
      )}
      <Section name="기기 간 클립보드">
        <Clipboard />
      </Section>
    </>
  );
}
export function ActivityTrail() {
  const h = useCenter(),
    ops = useOps(),
    [filter, set] = useState("");
  const entries = [
    ...h.events.map((e) => ({ t: e.at, text: e.message, kind: "운영" })),
    ...h.links
      .filter((l) => ops.data?.visited[l.id])
      .map((l) => ({ t: ops.data.visited[l.id], text: l.name, kind: "북마크", open: () => h.inspect(l.id) })),
    ...h.today.tasks.map((t) => ({
      text: t.name,
      kind: t.done ? "완료" : "할 일",
      t: ops.data?.tasks?.[t.id],
    })),
    ...(h.studio.data?.journal.map((j) => ({ kind: "일지", text: j.message, t: j.at })) || []),
  ]
    .filter((x) => x.t && (!filter || x.kind === filter))
    .sort((a, b) => b.t - a.t);
  return (
    <Section name="개인 타임라인">
      <div className="hc-row">
        {["", "운영", "북마크", "할 일", "완료", "일지"].map((k) => (
          <button aria-pressed={k === filter} key={k} onClick={() => set(k)}>
            {k || "전체"}
          </button>
        ))}
      </div>
      <div className="bridge-scroll">
        {entries.map((e, i) => (
          <div className="hc-row" key={i}>
            <small>
              {date(e.t)} · {e.kind}
            </small>
            {e.open ? <button onClick={e.open}>{e.text}</button> : <span>{e.text}</span>}
          </div>
        ))}
      </div>
    </Section>
  );
}
function SharedEntry({ entry, index, room, reload }) {
  const [draft, edit] = useState(null),
    [error, fail] = useState(""),
    [busy, set] = useState(false);
  const conflict = draft && entry.detail !== draft.before;
  const text = draft?.text ?? entry.detail;
  const update = (value) => edit({ text: value, before: draft?.before ?? entry.detail });
  async function save() {
    set(true);
    try {
      await write(
        "rooms/" + room.owner + "/" + room.key,
        {
          title: room.title,
          entries: room.entries.map((e, i) => (i === index ? { ...e, detail: text } : e)),
          revision: room.revision,
        },
        "PUT",
      );
      edit(null);
      fail("");
      await reload();
    } catch (e) {
      fail(e.message);
      await reload();
    } finally {
      set(false);
    }
  }
  const lines = text.split("\n");
  return (
    <div className="hc-card">
      <b>{entry.title}</b>
      {entry.kind === "보드" && (
        <div className="nova-grid">
          {["대기", "진행", "완료"].map((label, n) => (
            <div key={n}>
              <b>{label}</b>
              {lines.map(
                (line, i) =>
                  line &&
                  (line.startsWith("✓ ") ? 2 : line.startsWith("→ ") ? 1 : 0) === n && (
                    <button
                      key={i}
                      disabled={room.role === "view" || busy}
                      onClick={() =>
                        update(
                          lines
                            .map((s, j) => (j === i ? ["→ ", "✓ ", ""][n] + s.replace(/^(✓|→) /, "") : s))
                            .join("\n"),
                        )
                      }
                    >
                      {line}
                    </button>
                  ),
              )}
            </div>
          ))}
        </div>
      )}
      {room.role !== "view" ? (
        <>
          <textarea
            value={text}
            disabled={busy}
            placeholder={
              entry.kind === "보드"
                ? "한 줄에 카드 하나를 입력하고 클릭해 상태를 변경하세요."
                : "함께 편집할 내용"
            }
            onChange={(e) => update(e.target.value)}
            maxLength="2000"
          />
          {conflict && (
            <>
              <small>다른 사람이 저장했습니다. 내용을 합쳐 주세요.</small>
              <div className="bridge-copy">{entry.detail}</div>
              <button onClick={() => edit({ before: entry.detail, text: entry.detail + "\n" + text })}>
                두 버전 합치기
              </button>
            </>
          )}
          {draft && (
            <div className="hc-row">
              <button disabled={busy || conflict || text.length > 2000} onClick={save}>
                공유 변경 저장
              </button>
              <button onClick={() => edit(null)}>원격 버전 사용</button>
            </div>
          )}
        </>
      ) : (
        <div className="bridge-copy">{entry.detail}</div>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
export function LiveSpace({ space, reload }) {
  return (
    <>
      {space.entries.map(
        (e, i) =>
          ["메모", "보드"].includes(e.kind) && (
            <SharedEntry key={i + e.title + e.kind} room={space} entry={e} index={i} reload={reload} />
          ),
      )}
    </>
  );
}
