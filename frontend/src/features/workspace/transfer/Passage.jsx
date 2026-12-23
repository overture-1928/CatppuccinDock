import {inform, ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter, write } from "../../dock/center/useHub";
import { QueryState } from "../../dock/center/Bridge";
import { Multi } from "../../dock/appearance/Customize";
import { apps } from "../../apps/catalog";
import { format } from "../../studio/core";
import { saveFile } from "../../operations/release/Backup";
const labels = {
  link: "북마크",
  widget: "위젯",
  custom: "내 앱",
  ...Object.fromEntries(apps.map((a) => [a.id, a.name])),
};
function Inspect({ id }) {
  const h = useCenter(),
    path = "bundles/" + id;
  const q = useQuery({ queryKey: ["undo-group", h.owner, id], queryFn: () => api("hub/" + path) });
  const [ids, set] = useState([]),
    [term, filter] = useState("");
  const rows = (q.data || [])
    .map((v) => ({
      ...v,
      name: [labels[v.kind] || v.kind, v.before + " → " + v.after, v.fields.join(", ")].join(" · "),
    }))
    .filter((v) => v.name.toLowerCase().includes(term.toLowerCase()));
  const ready = rows.filter((r) => !r.reason);
  const rollback = () =>
    h.perform(async () => {
      const result = await write(path, { ids });
      await inform(result.restored + "건 복원 · 이후 변경 " + result.skipped + "건 유지");
      location.reload();
    });
  return (
    <div className="fg">
      <QueryState query={q} />
      <div className="hc-row">
        <input
          value={term}
          placeholder="변경 내역 검색"
          onChange={(e) => {
            filter(e.target.value);
            set([]);
          }}
        />
        <button onClick={() => set(ready.map((r) => r.id))}>복원 가능 항목 전체 선택</button>
        <button onClick={() => set([])}>{tr("선택 해제")}</button>
      </div>
      <Multi value={ids} set={set} items={ready} limit={25000} />
      <div style={{ overflow: "auto", maxHeight: 160 }}>
        {rows
          .filter((r) => r.reason)
          .map((r) => (
            <div key={r.id}>
              <small>
                {r.reason} · {r.name}
              </small>
            </div>
          ))}
      </div>
      <button
        disabled={!ids.length}
        onClick={async () => await askUser("선택한 항목을 되돌릴까요? 이후 변경한 항목은 그대로 둡니다.") && rollback()}
      >
        {tr("선택한")} {ids.length}건 되돌리기
      </button>
    </div>
  );
}
export function Bundles() {
  const h = useCenter(),
    [id, pick] = useState("");
  const q = useQuery({ queryKey: ["undo-groups", h.owner], queryFn: () => api("hub/bundles") });
  return (
    <div className="fg">
      <QueryState query={q} />
      <small>
        최근 가져오기와 북마크 일괄 변경 8건을 보관합니다. 공유 링크, 빈 탭·분류, 서비스 인증정보와 개인
        설정은 변경하지 않습니다.
      </small>
      {!q.data?.length && <small>기록된 변경이 없습니다.</small>}
      {q.data?.map((b) => (
        <div key={b.id} className="fg">
          <button aria-expanded={id === b.id} onClick={() => pick(id === b.id ? "" : b.id)}>
            {format(b.at)} · {b.title} · {b.count}{tr("건")}
          </button>
          {id === b.id && <Inspect id={b.id} />}
        </div>
      ))}
    </div>
  );
}
function Pack({ data }) {
  const h = useCenter(),
    [target, to] = useState(""),
    [password, set] = useState(""),
    [values, change] = useState({ tabs: [], apps: [], custom: [], servers: [] });
  const pack = () =>
    h.perform(async () => {
      saveFile("dock-transfer.json", await write("passage/pack", { ...values, password, target }));
      set("");
    });
  return (
    <div className="fg">
      <small>
        현재 계정의 선택한 내용만 암호화합니다. 계정마다 파일을 따로 만드세요. 공유 링크와 업로드 이미지는
        제외하며 서비스는 종류와 이름만 기록합니다.
      </small>
      <input
        placeholder="대상 포털의 계정 이름"
        maxLength={64}
        value={target}
        onChange={(e) => to(e.target.value)}
      />
      {Object.entries({ tabs: "탭", apps: "앱 기록", custom: "내 앱", servers: "다시 연결할 서비스" }).map(
        ([k, title]) => (
          <details key={k}>
            <summary>
              {title} · {values[k].length}{tr("개")}
            </summary>
            <Multi
              items={data[k].map((x) => ({
                ...x,
                name: x.name || (labels[x.id] || x.id) + " · " + x.count + "건",
              }))}
              value={values[k]}
              limit={100}
              set={(list) => change({ ...values, [k]: list })}
            />
          </details>
        ),
      )}
      <input
        type="password"
        autoComplete="new-password"
        placeholder="이전 파일 암호 12자 이상"
        value={password}
        maxLength={128}
        onChange={(e) => set(e.target.value)}
      />
      <button
        disabled={
          password.trim().length < 12 || !target.trim() || !Object.values(values).some((v) => v.length)
        }
        onClick={pack}
      >
        암호화 이전 파일 만들기
      </button>
    </div>
  );
}
function OpenPackage() {
  const h = useCenter(),
    [file, choose] = useState(null),
    [password, set] = useState(""),
    [conflicts, resolve] = useState("copy"),
    [suffix, tag] = useState("이전"),
    [plan, review] = useState(null);
  const preview = () =>
    h.perform(async () => {
      if (file.size > 15 * 1024 ** 2) throw Error("이전 파일 크기를 확인하세요.");
      review(
        await write("passage/preview", {
          document: JSON.parse(await file.text()),
          password,
          conflicts,
          suffix,
        }),
      );
      set("");
    });
  const apply = () =>
    h.perform(async () => {
      const r = await write("passage/apply/" + plan.id, {});
      await inform("북마크 " + r.added + "개 추가 · 같은 주소 " + r.duplicates + "개 유지");
      location.reload();
    });
  return (
    <div className="fg">
      <input
        aria-label="포털 이전 파일"
        type="file"
        accept=".json"
        onChange={(e) => {
          choose(e.target.files[0]);
          review(null);
        }}
      />
      <input
        placeholder="이전 파일 비밀번호"
        type="password"
        maxLength={128}
        value={password}
        onChange={(e) => set(e.target.value)}
      />
      <label>
        같은 이름과 기록 키
        <select
          value={conflicts}
          onChange={(e) => {
            resolve(e.target.value);
            review(null);
          }}
        >
          <option value="copy">이름을 바꿔 복사</option>
          <option value="merge">같은 탭에 합치고 기존 기록 유지</option>
        </select>
      </label>
      <label>
        이름이 겹칠 때 붙일 말
        <input
          value={suffix}
          maxLength={30}
          onChange={(e) => {
            tag(e.target.value);
            review(null);
          }}
        />
      </label>
      <button disabled={password.trim().length < 12 || !file || !suffix.trim()} onClick={preview}>
        이전 미리보기
      </button>
      {plan && (
        <div className="hc-card">
          <strong>
            {plan.account} → {plan.target}
          </strong>
          <span>
            앱 기록 {plan.records}건 · 탭 {plan.tabs.join(", ") || "없음"} · 내 앱{" "}
            {plan.custom.join(", ") || "없음"}
          </span>
          {Object.entries(plan.changes)
            .filter(([, n]) => n)
            .map(([k, n]) => (
              <small key={k}>
                {k} · {n}{tr("건")}
              </small>
            ))}
          <small>이미 있는 주소는 유지합니다. 이전 파일의 공유 권한과 자동화는 가져오지 않습니다.</small>
          {plan.servers.map((s, i) => (
            <small key={i}>
              서비스 연동에서 인증정보 다시 입력 · {s.provider} / {s.name}
            </small>
          ))}
          <button onClick={async () => await askUser("선택한 자료를 현재 계정에 추가할까요?") && apply()}>
            이 계정으로 이전
          </button>
        </div>
      )}
    </div>
  );
}
export function Passage() {
  const h = useCenter(),
    q = useQuery({ queryKey: ["passage", h.owner], queryFn: () => api("hub/passage") }),
    [mode, toggle] = useState("export");
  if (!q.data) return <QueryState query={q} />;
  return (
    <div className="fg">
      <div className="hc-row">
        <b>{q.data.account}</b>
        <button aria-pressed={mode === "export"} onClick={() => toggle("export")}>
          보내기
        </button>
        <button aria-pressed={mode === "import"} onClick={() => toggle("import")}>
          받기
        </button>
      </div>
      {mode === "export" ? <Pack data={q.data} /> : <OpenPackage />}
    </div>
  );
}
