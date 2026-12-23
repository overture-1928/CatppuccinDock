import {ask as askUser} from "../../../shared/core/confirm";
import {Parts} from "../../integrations/builder/Parts"
import {Variants,frame,variant,replaceFrame} from "../../integrations/bindings/Adaptive"
import { useState, lazy, Suspense } from "react";
const DesignHelp = lazy(() => import("../../dock/editor/Advisor"));
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Lock, Unlock, Trash2, PanelsTopLeft } from "lucide-react";
import { blank } from "../../../modules/custom/model";
import { FreeCard, glyphs } from "./FreeCard";
import { Gallery, Styles, ImportSeries, Choice, Numeric } from "../../dock/editor/StudioTools";
import { part, fit, changePage, id, kinds, paints, starter, without } from "../../dock/editor/layout";
const actions = {
  "": "동작 없음",
  next: "다음 화면",
  page: "화면 지정",
  show: "보이기",
  hide: "숨기기",
  toggle: "표시 전환",
  data: "원본 변경",
  refresh: "새로고침",
};
const targeted = ["show", "hide", "toggle", "data"];
const label = (p) => p.label || kinds[p.kind];
async function picture(file) {
  if (!file || file.size > 8000000 || !["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw Error();
  const img = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const ratio = Math.min(1, 480 / img.width, 360 / img.height);
  canvas.width = Math.max(1, img.width * ratio);
  canvas.height = Math.max(1, img.height * ratio);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  for (const quality of [0.83, 0.64, 0.44, 0.26]) {
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if (data.length <= 42000) return data;
  }
  throw Error();
}
export function FreeStudio({ card, set, values, select, refresh }) {
  const [help, showHelp] = useState(false);
  const [current, pick] = useState(""),
    [at, go] = useState(0),
    [testing, test] = useState(false),
    [message, say] = useState("");
  const [size,chooseSize]=useState("medium")
  const root=card.free
  const d=root&&variant(root,size)
  const wrap=free=>free&&replaceFrame(root,size,free)
  const page = d ? Math.min(at, d.pages.length - 1) : 0;
  const layers = d?.parts.filter((p) => p.page === page) || [];
  const p = layers.find((p) => p.id === current) || layers.at(-1);
  function update(free) {
    set({ free:wrap(free) });
    say("");
  }
  function apply(design, blocks = card.blocks) {
    const next = blocks.length
      ? blocks
      : [{ ...blank("number", 0, {}), label: "예시 값", amount: 60, unit: "%" }];
    set({ free: root&&size!=="medium"?wrap(frame(design)):design, blocks: next });
    if (!blocks.length) select(0);
    pick("");
    go(0);
    test(false);
    say(blocks.length ? "" : "첫 지표에 예시 60%를 넣었습니다. 아래 원본 편집기에서 바꿀 수 있습니다.");
  }
  function patch(diff) {
    const parts = d.parts.map((t) => (t.id === p.id ? fit(d, { ...t, ...diff }) : t));
    set({ free: wrap({ ...d, parts }) }, "layer/" + p.id + "/" + Object.keys(diff)[0]);
  }
  function add(part) {
    update({ ...d, parts: [...d.parts, fit(d, part)] });
    pick(part.id);
    test(false);
  }
  function move(delta) {
    const parts = d.parts.slice(),
      idx = parts.indexOf(p),
      to = parts.indexOf(layers[layers.indexOf(p) + delta]);
    if (to < 0) return;
    parts.splice(idx, 1);
    parts.splice(to, 0, p);
    update({ ...d, parts });
  }
  function resize(next) {
    const box = { ...d, ...next };
    update({ ...box, parts: box.parts.map((t) => fit(box, t)) });
  }
  const sources = card.blocks.map((b, i) => [i, i + 1 + " · " + b.label]);
  return (
    <details className="wf-studio">
      <summary>
        <PanelsTopLeft size={15} /> 자유형 위젯 디자이너
      </summary>
      <button type="button" aria-expanded={help} onClick={() => showHelp(!help)}>
        AI 위젯 제작
      </button>
      {help && (
        <Suspense fallback={<small>여는 중…</small>}>
          <DesignHelp
            title="AI 위젯 제작"
            card={card}
            apply={(design) => {
              apply(design);
              go(0);
              test(false);
              showHelp(false);
            }}
          />
        </Suspense>
      )}
      {!d ? (
        <div className="wf-row">
          <small>기존 원본을 자유롭게 배치합니다. 배치를 해제해도 지표는 남습니다.</small>
          <button type="button" onClick={() => apply(starter())}>
            자유 배치 시작
          </button>
        </div>
      ) : (
        <>
          <Variants card={card} size={size} set={free=>set({free})} choose={v=>{chooseSize(v);pick("");go(0);test(false)}}/>
          <div className="wf-row">
            <Numeric name="너비" min={180} value={d.width} on={(width) => resize({ width })} />
            <Numeric name="높이" min={80} max={720} value={d.height} on={(height) => resize({ height })} />
            <button type="button" onClick={() => test(!testing)} aria-pressed={testing}>
              {testing ? "편집 계속" : "동작 시험"}
            </button>
            <button type="button" onClick={() => refresh()}>
              원본 갱신
            </button>
            <button type="button" onClick={() => {chooseSize("medium");update(undefined)}}>
              배치 해제
            </button>
          </div>
          <div className="wf-row">
            {Object.entries(kinds).map(([k, n]) => (
              <button
                type="button"
                disabled={d.parts.length >= 64}
                key={k}
                onClick={() =>
                  add(part(k, 16 + (layers.length % 5) * 12, 15 + (layers.length % 5) * 12, { page }))
                }
              >
                + {n}
              </button>
            ))}
          </div>
          <div className="wf-row">
            <label>
              화면 이름
              <input
                aria-label="화면 이름"
                key={page}
                maxLength={30}
                value={d.pages[page]}
                onChange={(e) =>
                  update({ ...d, pages: d.pages.map((v, i) => (i === page ? e.target.value : v)) })
                }
                onBlur={() => {
                  if (!d.pages[page].trim())
                    update({ ...d, pages: d.pages.map((v, i) => (i === page ? "화면 " + (i + 1) : v)) });
                }}
              />
            </label>
            <button
              type="button"
              disabled={d.pages.length === 8}
              onClick={() => {
                update({ ...d, pages: [...d.pages, "화면 " + (d.pages.length + 1)] });
                go(d.pages.length);
                test(false);
              }}
            >
              화면 추가
            </button>
            <button
              type="button"
              disabled={d.pages.length < 2}
              onClick={async () => {
                if (!layers.length || await askUser("현재 화면의 레이어도 삭제합니다. 계속할까요?")) {
                  update(changePage(d, page));
                  go(0);
                }
              }}
            >
              화면 삭제
            </button>
          </div>
          <div className="wf-area">
            <FreeCard
              key={testing ? "test" : "edit"}
              design={testing&&root.rule?{...frame(d),rule:root.rule}:d}
              card={card}
              values={values}
              editor={testing ? null : { id: p?.id, select: pick, page, navigate: go, update }}
            />
          </div>
          {message && <small role="status">{message}</small>}
          {!testing && (
            <>
              <small>
                끌어서 위치를 바꾸고 오른쪽 아래 핸들로 크기를 조절하세요. 방향키로 1px, Shift로 10px씩
                이동하고 Alt로 크기를 조절합니다.
              </small>
              <div className="wf-controls">
                <nav aria-label="위젯 레이어">
                  {[...layers].reverse().map((layer, i) => (
                    <button
                      type="button"
                      key={layer.id}
                      aria-pressed={p === layer}
                      onClick={() => pick(layer.id)}
                    >
                      {layers.length - i} · {label(layer)} {layer.locked && <Lock size={12} />}
                      {layer.hidden && <EyeOff size={12} />}
                    </button>
                  ))}
                </nav>
                {p && (
                  <div className="wf-settings" key={p.id}>
                    <div className="wf-row">
                      {[
                        [
                          p.locked ? "잠금 해제" : "잠금",
                          p.locked ? Unlock : Lock,
                          () => patch({ locked: !p.locked }),
                        ],
                        [
                          p.hidden ? "레이어 표시" : "레이어 숨기기",
                          p.hidden ? EyeOff : Eye,
                          () => patch({ hidden: !p.hidden }),
                        ],
                        ["맨 앞으로 한 단계", ArrowUp, () => move(1), p === layers.at(-1) || p.locked],
                        ["뒤로 한 단계", ArrowDown, () => move(-1), p === layers[0] || p.locked],
                        [
                          "레이어 복제",
                          Copy,
                          () => add({ ...p, id: id(), x: p.x + 8, y: p.y + 8, locked: false }),
                          d.parts.length >= 64,
                        ],
                        ["레이어 삭제", Trash2, () => update({ ...d, parts: without(d, [p.id]) }), p.locked],
                      ].map(([n, Icon, run, disabled]) => (
                        <button
                          type="button"
                          key={n}
                          title={n}
                          aria-label={n}
                          disabled={!!disabled}
                          onClick={run}
                        >
                          <Icon size={15} />
                        </button>
                      ))}
                    </div>
                    <fieldset disabled={p.locked}>
                      <div className="wf-row">
                        <label>
                          내용
                          <input
                            aria-label="레이어 내용"
                            value={p.label}
                            maxLength={250}
                            onChange={(e) => patch({ label: e.target.value })}
                          />
                        </label>
                        <label>
                          그룹
                          <input
                            aria-label="함께 이동할 그룹"
                            placeholder="같은 이름끼리 이동"
                            maxLength={36}
                            value={p.group}
                            onChange={(e) => patch({ group: e.target.value })}
                          />
                        </label>
                      </div>
                      <div className="wf-row">
                        {Object.entries({
                          x: "X",
                          y: "Y",
                          w: "가로",
                          h: "세로",
                          size: "크기 (0은 공통)",
                        }).map(([k, name]) => (
                          <Numeric
                            key={k}
                            name={name}
                            min={["h", "w"].includes(k) ? 12 : 0}
                            max={k === "size" ? 108 : 1200}
                            value={p[k]}
                            on={(n) => patch({ [k]: n })}
                          />
                        ))}
                      </div>
                      <div className="wf-row">
                        <Choice
                          name="색상"
                          value={p.color}
                          options={paints}
                          on={(color) => patch({ color })}
                        />
                        <Choice
                          name="원본 지표"
                          options={sources}
                          value={p.index}
                          on={(v) => patch({ index: +v, series: [] })}
                        />
                        {p.kind === "icon" && (
                          <Choice
                            name="기호"
                            options={Object.keys(glyphs)}
                            value={p.symbol}
                            on={(symbol) => patch({ symbol })}
                          />
                        )}
                        {p.kind === "bar" && (
                          <Numeric
                            name="최대값"
                            value={p.maxValue}
                            min={1}
                            max={1e12}
                            on={(maxValue) => patch({ maxValue })}
                          />
                        )}
                        {p.kind === "image" && (
                          <input
                            type="file"
                            aria-label="레이어 이미지"
                            accept="image/jpeg,image/webp,image/png"
                            onChange={async (e) => {
                              if (!e.target.files[0]) return;
                              try {
                                patch({ image: await picture(e.target.files[0]) });
                                say("");
                              } catch {
                                say("작은 JPEG, PNG 또는 WebP 파일을 선택하세요.");
                              }
                            }}
                          />
                        )}
                      </div>
                      <div className="wf-row">
                        <label>
                          강조 기준 이상
                          <input
                            aria-label="강조 기준 이상"
                            type="number"
                            step="any"
                            value={p.limit ?? ""}
                            placeholder="없음"
                            onChange={(e) => patch({ limit: e.target.value === "" ? null : +e.target.value })}
                          />
                        </label>
                        <Choice
                          name="강조색"
                          options={paints.slice(1)}
                          value={p.highlight}
                          on={(highlight) => patch({ highlight })}
                        />
                      </div>
                      <div className="wf-row">
                        <Choice
                          name="누를 때"
                          options={Object.entries(actions).filter(
                            ([k]) => d.parts.length > 1 || !targeted.includes(k),
                          )}
                          value={p.action}
                          on={(action) =>
                            patch({
                              action,
                              dest: targeted.includes(action) ? d.parts.find((t) => t.id !== p.id).id : "",
                              to: 0,
                            })
                          }
                        />
                        {targeted.includes(p.action) && (
                          <Choice
                            name="대상 레이어"
                            value={p.dest}
                            options={d.parts
                              .filter((t) => t !== p)
                              .map((t) => [t.id, d.pages[t.page] + " · " + label(t)])}
                            on={(dest) => patch({ dest })}
                          />
                        )}
                        {["data", "page"].includes(p.action) && (
                          <Choice
                            name="변경할 대상"
                            options={p.action === "page" ? d.pages.map((n, i) => [i, n]) : sources}
                            value={p.to}
                            on={(v) => patch({ to: +v })}
                          />
                        )}
                      </div>
                    </fieldset>
                  </div>
                )}
              </div>
            </>
          )}
          <Styles design={d} update={update} /><Parts d={d} page={page} update={update}/>
          <ImportSeries card={card} page={page} apply={apply} />
          <Gallery design={root} load={apply} card={card} values={values} />
        </>
      )}
    </details>
  );
}
