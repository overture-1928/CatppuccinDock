import {DateField, FormInput} from "../../shared/ui/DateField";
import {ask as askUser, inform} from "../../shared/core/confirm";
import {Examples,exampleStep} from "../workspace/transfer/Bundles"
import {AppTrace} from "../workspace/personal/Breakdown"
import {tr} from "../../shared/lib/locale.js"
import {
  Preview,
  Condition,
  draftStore,
  EditableFields,
  cleaned,
  errors,
  Related,
} from "../widgets/templates/FormDesigner";
import { migrate, simple } from "../widgets/templates/forms";
import { Assigned } from "../workspace/teams/Intake";
import { AppTools, History, Rollup, Shared, impact, removeColumn } from "./AppTools";
import { useState } from "react";
import { ArrowLeft, Plus, Trash2, PanelsTopLeft, ListFilter, Pencil, PlusCircle } from "lucide-react";
import { useCenter } from "../dock/center/useHub";
import { calculate } from "../../modules/custom/formula";
import { newKey, recordName, values, pin } from "./core";

const kinds = {
  text: "텍스트",
  number: "숫자",
  date: "날짜",
  select: "선택",
  image: "이미지",
  check: "체크",
  link: "다른 앱",
  formula: "계산식",
  rollup: "연결 기록 집계",
};
const views = { table: "표", cards: "카드", kanban: "칸반", calendar: "달력" };
const field = (name = "이름", type = "text", option = "") => ({ id: newKey(), name, type, option });
export const make = (
  name = "새 앱",
  fields = [field(), field("상태", "select", "대기,진행,완료"), field("기한", "date")],
) => ({ id: newKey(), name, fields, view: "table", rows: [] });
export function fromProposal(data) {
  if (!Array.isArray(data.fields) || !data.fields.length) return;
  return make(
    String(data.name || "추천 앱").slice(0, 80),
    data.fields
      .slice(0, 16)
      .map((x) =>
        field(
          String(x?.name || "항목").slice(0, 80),
          Object.hasOwn(kinds, x?.type) ? x.type : "text",
          String(x?.option || "").slice(0, 200),
        ),
      ),
  );
}
function Structure({ app, commit, back, existing }) {
  const h = useCenter(),
    [draft, change] = useState(app);
  const fs = draft.fields;
  const [merge, join] = useState({ from: "", to: "", sep: " · " });
  const preview = migrate(app, draft, merge);
  const set = (patch) => change({ ...draft, ...patch });
  const modify = (id, patch) => set({ fields: fs.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const invalid = fs.find(
    (f, i) =>
      !f.name.trim() ||
      (f.when && !fs.slice(0, i).some((x) => simple(x) && x.id === f.when)) ||
      (f.type === "formula" && calculate(f.option, Array(i).fill(1), true) === undefined) ||
      (["select", "link", "rollup"].includes(f.type) && !f.option),
  );
  const removed = app.fields.filter((f) => !fs.some((i) => i.id === f.id));
  const submit = async () => {
    if (removed.length && app.rows.length && !await askUser("제거한 열의 기존 값도 삭제됩니다. 계속할까요?"))
      return;
    commit({ ...draft, rows: preview.rows });
  };
  return (
    <div className="fg">
      <div className="hc-row">
        <button onClick={back}>
          <ArrowLeft size={14} />
          {tr("취소")}
        </button>
        <strong>{existing ? tr("구조 편집") : tr("앱 만들기")}</strong>
      </div>
      <div className="fg-pair">
        <label>
          앱 이름
          <input maxLength={80} value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label>
          기본 보기
          <select value={draft.view} onChange={(e) => set({ view: e.target.value })}>
            {Object.entries(views).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small>
        계산식은 앞의 숫자 열 A~F와 사칙연산을 사용합니다. 칸반은 첫 선택 또는 체크 열, 달력은 첫 날짜 열을
        사용합니다.
      </small>
      {fs.map((f, i) => (
        <div className="fg-field" key={f.id}>
          <b>{String.fromCharCode(65 + i)}</b>
          <input
            aria-label={i + 1 + "번째 열 이름"}
            maxLength={80}
            value={f.name}
            onChange={(e) => modify(f.id, { name: e.target.value })}
          />
          <select
            aria-label={i + 1 + "번째 열 형식"}
            value={f.type}
            onChange={(e) =>
              modify(f.id, { type: e.target.value, option: "", when: null, equals: "", required: false })
            }
          >
            {Object.entries(kinds).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button
            disabled={fs.length === 1}
            aria-label={f.name + " 열 삭제"}
            onClick={async () => {
              const fields = removeColumn(fs, f);
              if (fields) set({ fields });
              else await inform("계산식에서 참조 중인 열입니다. 해당 식을 먼저 수정하세요.");
            }}
          >
            <Trash2 size={14} />
          </button>
          {["formula", "select"].includes(f.type) && (
            <input
              aria-label={f.name + " 옵션"}
              maxLength={200}
              value={f.option}
              placeholder={f.type === "formula" ? "A * B" : "대기,진행,완료"}
              onChange={(e) => modify(f.id, { option: e.target.value })}
            />
          )}
          {f.type === "rollup" && (
            <Rollup app={app} value={f.option} set={(option) => modify(f.id, { option })} />
          )}
          {f.type === "link" && (
            <select
              aria-label="연결할 앱"
              value={f.option}
              onChange={(e) => modify(f.id, { option: e.target.value })}
            >
              <option value="">연결할 앱 선택</option>
              {h.forge.desk.apps
                .filter((a) => a.id !== app.id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          )}
        </div>
      ))}
      <details>
        <summary>입력 폼 디자인</summary>
        {fs
          .filter((x) => !["formula", "rollup"].includes(x.type))
          .map((x) => (
            <div className="hc-row" key={x.id}>
              <strong>{x.name}</strong>
              <Condition fields={fs} f={x} patch={(p) => modify(x.id, p)} />
              <input
                placeholder="입력 도움말"
                maxLength={100}
                value={x.hint || ""}
                onChange={(e) => modify(x.id, { hint: e.target.value })}
              />
              {Object.entries({ required: "필수", hidden: "숨김", wide: "한 줄로" }).map(([k, v]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={!!x[k]}
                    onChange={(e) =>
                      modify(x.id, {
                        [k]: e.target.checked,
                        ...(k === "hidden" && e.target.checked ? { required: false } : {}),
                      })
                    }
                  />
                  {v}
                </label>
              ))}
            </div>
          ))}
      </details>
      <Preview app={app} draft={draft} merge={merge} set={join} preview={preview} />
      <div className="hc-row">
        <button disabled={fs.length >= 16} onClick={() => set({ fields: [...fs, field("새 열")] })}>
          <Plus size={14} />열 추가
        </button>
        <button
          className="hc-main"
          disabled={
            !!invalid ||
            !draft.name.trim() ||
            !!preview.issues.length ||
            (!!merge.from && !fs.some((f) => f.id === merge.to && f.type === "text"))
          }
          onClick={submit}
        >
          구조 저장
        </button>
        {invalid && <small>{invalid.name} 항목을 확인하세요.</small>}
      </div>
    </div>
  );
}
async function thumbnail(file) {
  const image = await createImageBitmap(file);
  const c = document.createElement("canvas"),
    s = Math.min(1, 460 / Math.max(image.width, image.height));
  c.width = image.width * s;
  c.height = image.height * s;
  c.getContext("2d").drawImage(image, 0, 0, c.width, c.height);
  image.close();
  return c.toDataURL("image/jpeg", 0.65);
}
export function Cell({ f, value, set, all, label }) {
  const props = { value, onChange: (e) => set(e.target.value) };
  if (["formula", "rollup"].includes(f.type)) return <b>{label}</b>;
  if (f.type === "check")
    return (
      <input type="checkbox" checked={value === "1"} onChange={(e) => set(e.target.checked ? "1" : "0")} />
    );
  if (f.type === "image")
    return (
      <>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            if (e.target.files[0])
              try {
                set(await thumbnail(e.target.files[0]));
              } catch {
                await inform("이미지를 확인하세요.");
              }
          }}
        />
        {value && <img src={value} alt="선택 이미지" width={80} onClick={() => set("")} />}
      </>
    );
  if (["link", "select"].includes(f.type)) {
    const a = all.find((v) => v.id === f.option);
    return (
      <select {...props}>
        <option value="">{tr("선택 안 함")}</option>
        {f.type === "link"
          ? a?.rows.map((r) => (
              <option key={r.id} value={r.id}>
                {recordName(r, a)}
              </option>
            ))
          : f.option.split(",").map((v, i) => <option key={i}>{v}</option>)}
      </select>
    );
  }
  return <FormInput {...props} maxLength={4000} type={f.type} step="any" />;
}
function Records({ app, all, commit, edit, back, remove, shared }) {
  const h = useCenter(),
    [entry, set] = useState(null),
    [q, filter] = useState(""),
    [steps,record]=useState(null),
    [month, when] = useState(h.date.slice(0, 7));
  const store = draftStore(h.owner, app);
  const saved = shared ? null : store.get();
  const data = app.rows
    .map((r) => ({ r, cells: values(app, r, all) }))
    .filter(
      (i) =>
        i.cells.some((c) => c.f.type !== "image" && c.label.toLowerCase().includes(q.toLowerCase())) || !q,
    );
  const save = async (rows) => {
    if (await commit({ ...app, rows })) {
      const savedRow=entry&&rows.find(v=>v.id===entry.id)
      if(steps&&savedRow&&!shared&&steps.length<20){
        const step=exampleStep(app,savedRow)
        if(step)record([...steps,step])
      }
      if (!shared && entry && saved?.id === entry.id) store.clear();
      set(null);
    }
  };
  const create = (v = {}) => set({ id: newKey(), values: v });
  if (entry) {
    const item = cleaned(app, entry);
    const existing = app.rows.some((r) => r.id === entry.id);
    return (
      <div className="fg">
        <div className="hc-row">
          <button onClick={() => set(null)}>
            <ArrowLeft size={13} />
            {app.name}
          </button>
          <strong>{existing ? "기록 편집" : tr("기록 추가")}</strong>
        </div>
        <EditableFields app={app} entry={entry} all={all} set={set} Cell={Cell} />
        {existing && !shared && <Related app={app} entry={entry} all={all} Cell={Cell} />}
        {!existing && !shared && (
          <div className="hc-row">
            <button
              onClick={async () => {
                if (store.save(entry)) set(null);
                else await inform("이 탭의 저장 공간을 확인하세요.");
              }}
            >
              이 탭에 임시 저장
            </button>
            <small>탭을 닫으면 임시 답변이 사라집니다.</small>
          </div>
        )}
        <div className="hc-row">
          {existing && (
            <button
              onClick={async () =>
                await askUser(
                  "이 기록을 삭제할까요? " +
                    all
                      .flatMap((a) =>
                        a.fields
                          .filter(
                            (f) =>
                              f.type === "link" &&
                              f.option === app.id &&
                              a.rows.some((r) => r.values[f.id] === entry.id),
                          )
                          .map((f) => a.name + " · " + f.name + " 연결이 끊깁니다."),
                      )
                      .join(" "),
                ) && save(app.rows.filter((r) => r.id !== entry.id))
              }
            >
              {tr("기록 삭제")}
            </button>
          )}
          <button
            className="hc-main"
            disabled={errors(app, entry)}
            onClick={() =>
              save(existing ? app.rows.map((r) => (r.id === entry.id ? item : r)) : [item, ...app.rows])
            }
          >
            {tr("기록 저장")}
          </button>
        </div>
      </div>
    );
  }
  const stage = app.fields.find((f) => ["select", "check"].includes(f.type)),
    day = app.fields.find((f) => f.type === "date");
  const card = ({ r, cells }) => (
    <button
      className="fg-record"
      key={r.id}
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/forge", r.id)}
      onClick={() => set(r)}
    >
      {cells.map(({ f, label }) =>
        f.type === "image" ? (
          label && <img key={f.id} width={64} src={label} alt={f.name} />
        ) : (
          <span key={f.id}>
            <small>{f.name}</small>
            {label || "—"}
          </span>
        ),
      )}
    </button>
  );
  const field = app.view === "calendar" ? day : stage;
  const [y, m] = month.split("-").map(Number);
  function column(v, title) {
    const other = field.type === "check" ? "0" : "";
    return (
      <section
        key={v}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const id = e.dataTransfer.getData("text/forge");
          if (id)
            save(app.rows.map((r) => (r.id === id ? { ...r, values: { ...r.values, [field.id]: v } } : r)));
        }}
      >
        <button onClick={() => create({ [field.id]: v })}>
          {title} <Plus size={11} />
        </button>
        {data
          .filter(({ r }) => (r.values[field.id] || other) === v)
          .map((item) =>
            app.view === "calendar" ? (
              <button
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/forge", item.r.id)}
                key={item.r.id}
                onClick={() => set(item.r)}
              >
                {recordName(item.r, app)}
              </button>
            ) : (
              card(item)
            ),
          )}
      </section>
    );
  }
  return (
    <div className="fg">
      <div className="hc-row">
        <button onClick={back}>
          <ArrowLeft size={13} />
          {tr("목록")}
        </button>
        <strong>{app.name}</strong>
        {!shared && (
          <>
            <button onClick={edit}>
              <Pencil size={13} />
              {tr("구조 편집")}
            </button>
            <button onClick={() => pin(h, q, app.id, app.name)}>
              <PanelsTopLeft size={13} />
              {tr("북마크에 배치")}
            </button>
            <button onClick={remove}>앱 삭제</button>
          </>
        )}
      </div>
      {!shared && <AppTools app={app} commit={commit} data={data} />}
      <div className="hc-row">
        {!shared &&
          Object.entries(views).map(([k, v]) => (
            <button key={k} aria-pressed={app.view === k} onClick={() => commit({ ...app, view: k })}>
              {v}
            </button>
          ))}
        {saved && <button onClick={() => set(saved)}>임시 답변 이어 쓰기</button>}
        <button className="hc-main" onClick={() => create()}>
          <Plus size={14} />
          {tr("기록 추가")}
        </button>
      </div>
      {!shared&&<Examples app={app} commit={commit} steps={steps} record={record}/>}
      <div className="hc-row">
        <ListFilter size={14} />
        <input placeholder="기록 필터" value={q} onChange={(e) => filter(e.target.value)} />
        <b>{data.length}{tr("건")}</b>
        {app.fields.map(
          (f, i) =>
            ["number", "rollup", "formula"].includes(f.type) && (
              <AppTrace key={f.id} app={app} field={f} column={i} data={data} all={all} edit={set}/>
            ),
        )}
      </div>
      {app.view === "table" ? (
        <div className="fg-scroll">
          <table>
            <thead>
              <tr>
                {app.fields.map((f) => (
                  <th key={f.id}>{f.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map(({ r, cells }) => (
                <tr key={r.id}>
                  {cells.map(({ f, label }) => (
                    <td key={f.id}>
                      <button onClick={() => set(r)}>
                        {f.type === "image" && label ? (
                          <img width={48} src={label} alt={f.name} />
                        ) : (
                          label || "—"
                        )}
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : app.view === "cards" ? (
        <div className="fg-pair">{data.map(card)}</div>
      ) : !field ? (
        <small>구조 편집에서 {app.view === "calendar" ? "날짜" : "선택 또는 체크"} 열을 추가하세요.</small>
      ) : app.view === "kanban" ? (
        <div className="fg-board">
          {stage.type === "check"
            ? [column("0", "미완료"), column("1", "완료")]
            : ["", ...stage.option.split(",")].map((v) => column(v, v || "미분류"))}
        </div>
      ) : (
        <>
          <DateField type="month" value={month} onChange={(e) => e.target.value && when(e.target.value)} />
          <div className="fg-scroll">
            <div className="fg-month">
              {[..."일월화수목금토"].map((v) => (
                <small key={v}>{v}</small>
              ))}
              {Array.from({ length: new Date(y, m - 1, 1).getDay() }, (_, i) => (
                <i key={i} />
              ))}
              {Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) =>
                column(month + "-" + String(i + 1).padStart(2, "0"), i + 1),
              )}
            </div>
          </div>
          {column("", "날짜 없음")}
        </>
      )}
      {!data.length && <small>기록 추가를 눌러 첫 항목을 작성하세요.</small>}
    </div>
  );
}
export function Builder() {
  const h = useCenter(),
    f = h.forge,
    [draft, build] = useState(f.draft?.kind === "app" ? f.draft.value : null);
  if (!f.desk) return <small>{f.deskError?.message || "불러오는 중…"}</small>;
  const all = f.desk.apps,
    a = all.find((a) => a.id === f.selected);
  const finish = () => {
    build(null);
    f.suggest(null);
  };
  const commit = async (v) => {
    const ok = await f.save({
      apps: all.some((a) => a.id === v.id) ? all.map((a) => (a.id === v.id ? v : a)) : [...all, v],
    });
    if (ok) {
      finish();
      f.setSelected(v.id);
    }
    return ok;
  };
  if (draft)
    return (
      <Structure app={draft} commit={commit} back={finish} existing={all.some((i) => i.id === draft.id)} />
    );
  if (a)
    return (
      <Records
        key={a.id}
        app={a}
        all={all}
        commit={commit}
        back={() => f.setSelected("")}
        edit={() => build(a)}
        remove={async () => {
          if (
            await askUser(a.name + " 앱과 기록을 삭제할까요? 공유도 종료됩니다.\n" + impact(h, a.id).join(" · ")) &&
            (await f.save({ apps: all.filter((v) => v !== a) }))
          )
            f.setSelected("");
        }}
      />
    );
  return (
    <div className="fg">
      <div className="hc-row">
        <strong>{tr("내 앱 ·")} {all.length}</strong>
        <button className="hc-main" onClick={() => build(make())}>
          <PlusCircle size={15} />{tr("앱 만들기")}
        </button>
        <button
          onClick={() => h.askAI({ mode: "app", question: "홈서버 장비와 비용을 기록할 앱을 설계해 줘" })}
        >
          AI로 설계
        </button>
      </div>
      <Assigned />
      <Shared Records={Records} />
      <History />
      <div className="fg-pair">
        {all.map((v) => (
          <button className="fg-record" key={v.id} onClick={() => f.setSelected(v.id)}>
            <strong>{v.name}</strong>
            <small>
              {views[v.view]} · 열 {v.fields.length}개 · 기록 {v.rows.length}{tr("개")}
            </small>
          </button>
        ))}
      </div>
      <small>예시로 시작</small>
      <div className="hc-row">
        <button
          onClick={() =>
            build(
              make("장비 대장", [
                field("장비"),
                field("단가", "number"),
                field("수량", "number"),
                field("금액", "formula", "B*C"),
                field("구입일", "date"),
              ]),
            )
          }
        >
          장비 대장
        </button>
        <button
          onClick={() =>
            build(
              make("운동 기록", [
                field("운동"),
                field("시간(분)", "number"),
                field("운동일", "date"),
                field("달성", "check"),
              ]),
            )
          }
        >
          운동 기록
        </button>
      </div>
    </div>
  );
}
