import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js";
import { useState, useEffect, useRef } from "react";
import { ArrowUp, ArrowDown } from "lucide-react";
import { downloadText, csv } from "../bookmarks/collections.js";
import { useApp, Bar, Tools, uid, Bars, CopyText } from "./kit";
import { LocalFile } from "./LocalFile";
import { changes, parseSheet, aggregate, readText } from "./files";
export default function Studio({ id }) {
  const App = { whiteboard: Boards, data: Data, diff: Diff, images: Images }[id];
  return <App />;
}
function Boards() {
  const { rows, put } = useApp();
  const [active, set] = useState("");
  const [title, name] = useState("");
  const selected = rows.find((r) => r.id === active) || rows[0];
  async function add(e) {
    e.preventDefault();
    const row = { id: uid(), title: title.trim(), shapes: [] };
    if (row.title && (await put(row))) {
      name("");
      set(row.id);
    }
  }
  return (
    <>
      <form className="ws-inline" onSubmit={add}>
        <input
          required
          aria-label="보드 이름"
          placeholder="보드 이름"
          maxLength={200}
          value={title}
          onChange={(e) => name(e.target.value)}
        />
        <button className="primary">보드 만들기</button>
      </form>
      {selected ? (
        <>
          <Bar>
            <select aria-label="보드 선택" value={selected.id} onChange={(e) => set(e.target.value)}>
              {rows.map((r) => (
                <option value={r.id} key={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
            <Tools row={selected} />
          </Bar>
          <Drawing key={selected.id} row={selected} />
        </>
      ) : (
        <p className="ws-empty">새 보드를 만들어 마우스나 터치로 그리세요.</p>
      )}
    </>
  );
}
function Shape({ shape: s }) {
  const { kind, points: p, color } = s;
  const [x, y, x2, y2] = p,
    angle = Math.atan2(y2 - y, x2 - x);
  if (kind === "text")
    return (
      <text x={x} y={y} fontFamily="sans-serif" fontSize="25" fill={color}>
        {s.text}
      </text>
    );
  const box = { x: Math.min(x, x2), y: Math.min(y, y2), width: Math.abs(x - x2), height: Math.abs(y - y2) };
  const side = (a) => x2 - 16 * Math.cos(angle + a) + "," + (y2 - 16 * Math.sin(angle + a));
  return (
    <g stroke={color} fill="none" strokeLinecap="round" strokeWidth="3">
      {kind === "pen" ? (
        <polyline points={p.join(" ")} />
      ) : kind === "circle" ? (
        <ellipse cx={(x + x2) / 2} cy={(y + y2) / 2} rx={box.width / 2} ry={box.height / 2} />
      ) : kind === "box" ? (
        <rect {...box} rx="10" />
      ) : (
        <>
          <line x1={x} y1={y} x2={x2} y2={y2} />
          <polyline points={side(0.5) + " " + x2 + "," + y2 + " " + side(-0.5)} />
        </>
      )}
    </g>
  );
}
export function Drawing({ row, mini = false }) {
  const { patch, notify, busy } = useApp();
  const svg = useRef(null),
    draft = useRef(null);
  const [preview, show] = useState(null),
    [kind, choose] = useState("pen"),
    [color, pick] = useState("#cba6f7"),
    [text, set] = useState("");
  function point(e) {
    const b = svg.current.getBoundingClientRect();
    return [
      Math.round(Math.max(0, Math.min(1000, ((e.clientX - b.left) * 1000) / b.width))),
      Math.round(Math.max(0, Math.min(560, ((e.clientY - b.top) * 560) / b.height))),
    ];
  }
  function start(e) {
    if (!e.isPrimary || e.button !== 0 || busy) return;
    if (kind === "text" && !text.trim()) {
      notify("먼저 글자를 입력하세요.", true);
      return;
    }
    svg.current.setPointerCapture(e.pointerId);
    const p = point(e);
    draft.current = { kind, color, points: [...p, ...p], text };
    show(draft.current);
  }
  function move(e) {
    if (!draft.current || !e.isPrimary) return;
    const p = draft.current.points;
    if (p.length >= 4000) return;
    draft.current = { ...draft.current, points: [...(kind === "pen" ? p : p.slice(0, 2)), ...point(e)] };
    show(draft.current);
  }
  function clear() {
    draft.current = null;
    show(null);
  }
  function end(e) {
    if (!draft.current || !e.isPrimary) return;
    move(e);
    patch(row, { shapes: [...row.shapes, draft.current] });
    clear();
  }
  function download() {
    const clone = svg.current.cloneNode(true);
    clone.setAttribute("width", "1000");
    clone.setAttribute("height", "560");
    downloadText(new XMLSerializer().serializeToString(clone), "image/svg+xml", "board.svg");
  }
  return (
    <>
      {!mini && (
        <Bar>
          {Object.entries({ pen: "펜", box: "사각형", circle: "타원", arrow: "화살표", text: "글자" }).map(
            ([k, label]) => (
              <button key={k} aria-pressed={kind === k} onClick={() => choose(k)}>
                {label}
              </button>
            ),
          )}
          <input type="color" aria-label="그리기 색" value={color} onChange={(e) => pick(e.target.value)} />
          {kind === "text" && (
            <input
              aria-label="그릴 글자"
              placeholder="입력 후 보드를 누르세요"
              maxLength={200}
              value={text}
              onChange={(e) => set(e.target.value)}
            />
          )}
        </Bar>
      )}
      <svg
        role="img"
        aria-label="그리기 영역"
        className="ws-board-canvas"
        ref={svg}
        viewBox="0 0 1000 560"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={clear}
      >
        <rect width="1000" height="560" fill="#181825" />
        {row.shapes.map((shape, i) => (
          <Shape key={i} shape={shape} />
        ))}
        {preview && <Shape shape={preview} />}
      </svg>
      {!mini && (
        <Bar>
          <small>도형 {row.shapes.length} / 500</small>
          <button
            disabled={!row.shapes.length}
            onClick={() => patch(row, { shapes: row.shapes.slice(0, -1) })}
          >
            마지막 지우기
          </button>
          <button onClick={download}>SVG 저장</button>
        </Bar>
      )}
    </>
  );
}
// Keep the real file input focusable and accept native file drops.
function Data() {
  const { notify, compact } = useApp();
  const [input, set] = useState(""),
    [sep, delimiter] = useState(","),
    [sheet, load] = useState(null);
  const [column, choose] = useState(0);
  const filePicker = <LocalFile label="표 파일" accept=".txt,.csv,.tsv" value={input}
    clear={() => { set(""); load(null); choose(0); }}
    read={async file => {
      const raw = await readText(file);
      const separator = raw.split("\n")[0].includes("\t") ? "\t" : ",";
      const parsed = compact ? parseSheet(raw, separator) : null;
      set(raw);
      delimiter(separator);
      choose(0);
      load(parsed);
      return raw;
    }}
  />;
  if (compact)
    return (
      <>
        {filePicker}
        {sheet ? (
          <div className="mini-row mini-data">
            <select aria-label="통계 열" value={column} onChange={(e) => choose(+e.target.value)}>
              {sheet[0].map((name, i) => (
                <option key={i} value={i}>
                  {name}
                </option>
              ))}
            </select>
            <small>
              {sheet.length - 1}행 · 고유 값 {new Set(sheet.slice(1).map((r) => r[column])).size}{tr("개")}
            </small>
          </div>
        ) : (
          <small>{tr("CSV 또는 TSV의 행과 열별 고유 값 집계")}</small>
        )}
      </>
    );
  function parse() {
    try {
      load(parseSheet(input, sep));
    } catch (e) {
      notify(e.message, true);
    }
  }
  return (
    <>
      <Bar>
        {filePicker}
        <select
          aria-label="열 구분"
          value={sep}
          onChange={(e) => {
            delimiter(e.target.value);
            load(null);
          }}
        >
          <option value=",">쉼표</option>
          <option value={"\t"}>{tr("탭")}</option>
          <option value=";">세미콜론</option>
        </select>
        <button className="primary" disabled={!input} onClick={parse}>
          표 분석
        </button>
      </Bar>
      <textarea
        rows={4}
        value={input}
        aria-label="CSV 원문"
        maxLength={2000000}
        placeholder={"분류,금액\n도서,15000\n도서,12000\n교통,3000"}
        onChange={(e) => {
          set(e.target.value);
          load(null);
        }}
      />
      {sheet && <Table sheet={sheet} />}
    </>
  );
}
function Table({ sheet }) {
  const [header, ...rows] = sheet;
  const [query, set] = useState(""),
    [sort, order] = useState(null),
    [group, by] = useState(0),
    [column, choose] = useState(Math.min(1, header.length - 1)),
    [mode, select] = useState("건수"),
    [page, go] = useState(0);
  const filtered = rows.filter(
    (row) => !query || row.some((v) => v.toLowerCase().includes(query.toLowerCase())),
  );
  if (sort)
    filtered.sort((a, b) => sort.direction * a[sort.i].localeCompare(b[sort.i], "ko", { numeric: true }));
  const options = header.map((v, i) => (
    <option key={i} value={i}>
      {v}
    </option>
  ));
  const totals = aggregate(filtered, group, column, mode);
  return (
    <>
      <Bar>
        <input
          type="search"
          aria-label="표 검색"
          placeholder="표 검색"
          value={query}
          onChange={(e) => {
            set(e.target.value);
            go(0);
          }}
        />
        <select aria-label="그룹" value={group} onChange={(e) => by(+e.target.value)}>
          {options}
        </select>
        <select aria-label="값" value={column} onChange={(e) => choose(+e.target.value)}>
          {options}
        </select>
        <select aria-label="계산" value={mode} onChange={(e) => select(e.target.value)}>
          {["건수", "합계", "평균"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Bar>
      <h2>
        {header[group]}별 {mode} · 상위 10개
      </h2>
      <Bars items={totals.slice(0, 10)} format={(n) => n.toLocaleString(displayLocale())} />
      {!totals.length && <small>현재 조건으로 집계할 수 있는 값이 없습니다.</small>}
      <Bar>
        <small>
          {filtered.length}{tr("행 ·")} {page + 1}{tr("쪽")}
        </small>
        <button disabled={!page} onClick={() => go(page - 1)}>
          {tr("이전")}
        </button>
        <button disabled={(page + 1) * 50 >= filtered.length} onClick={() => go(page + 1)}>
          {tr("다음")}
        </button>
        <button onClick={() => downloadText(csv([header, ...filtered]), "text/csv", "table.csv")}>
          필터 결과 저장
        </button>
        <button
          onClick={() => downloadText(csv([[header[group], mode], ...totals]), "text/csv", "report.csv")}
        >
          집계표 저장
        </button>
      </Bar>
      <div className="ws-table">
        <table>
          <thead>
            <tr>
              {header.map((v, i) => (
                <th key={i}>
                  <button
                    onClick={() => {
                      order({ i, direction: sort?.i === i ? -sort.direction : 1 });
                      go(0);
                    }}
                  >
                    {v}
                    {sort?.i === i && (sort.direction === 1 ? <ArrowUp /> : <ArrowDown />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(page * 50, page * 50 + 50).map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Diff() {
  const [left, setLeft] = useState(""),
    [right, setRight] = useState(""),
    [blocks, show] = useState([]),
    [selected, select] = useState({});
  const { notify, compact } = useApp();
  function input(name, value, update) {
    function change(v) {
      update(v);
      show([]);
      select({});
    }
    return (
      <div>
        <label>
          {name}
          <textarea rows={10} maxLength={100000} value={value} onChange={(e) => change(e.target.value)} />
        </label>
        <LocalFile label={name + " 파일"} value={value} clear={() => change("")}
          read={async file => {
            const text = await readText(file, 102400);
            change(text);
            return text;
          }}
        />
      </div>
    );
  }
  if (compact)
    return (
      <>
        <div className="mini-row">
          {input("원본", left, setLeft)}
          {input("수정본", right, setRight)}
        </div>
        <div className="mini-row">
          <button
            onClick={() => {
              try {
                show(changes(left, right));
                select({});
              } catch (e) {
                notify(e.message, true);
              }
            }}
          >
            비교
          </button>
          {blocks.length > 0 && (
            <small>
              {tr("추가")} {blocks.reduce((n, b) => n + (b.equal ? 0 : b.right.length), 0)}줄 · 삭제{" "}
              {blocks.reduce((n, b) => n + (b.equal ? 0 : b.left.length), 0)}줄
            </small>
          )}
        </div>
      </>
    );
  const merged = blocks.flatMap((b, i) => (selected[i] ? b.right : b.left)).join("\n");
  return (
    <>
      <div className="ws-grid">
        {input("원본", left, setLeft)}
        {input("수정본", right, setRight)}
      </div>
      <Bar>
        <button
          className="primary"
          onClick={() => {
            try {
              show(changes(left, right));
              select({});
            } catch (e) {
              notify(e.message, true);
            }
          }}
        >
          {tr("문서 비교")}
        </button>
        {!!blocks.length && (
          <>
            <small>변경 구간 {blocks.filter((b) => !b.equal).length}{tr("곳")}</small>
            <button onClick={() => select(Object.fromEntries(blocks.map((_, i) => [i, true])))}>
              전체 적용
            </button>
          </>
        )}
      </Bar>
      {blocks.map((b, i) =>
        b.equal ? (
          <pre key={i}>{b.left.join("\n")}</pre>
        ) : (
          <div className="ws-card" key={i}>
            <pre className="warn">{b.left.map((line) => "− " + line).join("\n")}</pre>
            <pre style={{ color: "var(--green)" }}>{b.right.map((line) => "+ " + line).join("\n")}</pre>
            <button aria-pressed={!!selected[i]} onClick={() => select({ ...selected, [i]: !selected[i] })}>
              {selected[i] ? "원본 유지로 변경" : "수정본 적용"}
            </button>
          </div>
        ),
      )}
      {!!blocks.length && (
        <>
          <label>
            병합 결과
            <textarea rows={6} value={merged} readOnly />
          </label>
          <Bar>
            <CopyText text={merged} />
            <button onClick={() => downloadText(merged, "text/plain", "merged.txt")}>병합 파일 저장</button>
          </Bar>
        </>
      )}
    </>
  );
}
function Images() {
  const { notify, compact } = useApp();
  const [pic, set] = useState(null),
    [width, size] = useState(800),
    [angle, turn] = useState(0),
    [format, type] = useState("image/png"),
    [rect, crop] = useState([0, 0, 100, 100]);
  const canvas = useRef(null);
  const [x, y, w, h] = rect;
  const height = pic ? Math.max(1, Math.round((width * pic.height * h) / (pic.width * w))) : 1;
  const valid =
    width >= 1 &&
    width <= 4096 &&
    height <= 4096 &&
    x + w <= 100 &&
    y + h <= 100 &&
    w >= 1 &&
    h >= 1 &&
    x >= 0 &&
    y >= 0;
  useEffect(() => () => pic?.close(), [pic]);
  useEffect(() => {
    if (!pic || !valid) return;
    const el = canvas.current;
    el.width = angle % 180 ? height : width;
    el.height = angle % 180 ? width : height;
    const ctx = el.getContext("2d");
    if (format === "image/jpeg") {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, el.width, el.height);
    }
    ctx.translate(el.width / 2, el.height / 2);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.drawImage(
      pic,
      (x * pic.width) / 100,
      (y * pic.height) / 100,
      (w * pic.width) / 100,
      (h * pic.height) / 100,
      -width / 2,
      -height / 2,
      width,
      height,
    );
  }, [pic, valid, width, height, angle, x, y, w, h, format, compact]);
  async function open(f) {
    try {
      if (f.size > 16 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(f.type))
        throw Error();
      const p = await createImageBitmap(f);
      if (p.width * p.height > 32000000) {
        p.close();
        throw Error();
      }
      set(p);
      crop([0, 0, 100, 100]);
      turn(0);
      size(Math.min(p.width, 3000, Math.max(1, Math.floor((4096 * p.width) / p.height))));
      return p;
    } catch {
      throw Error("PNG, JPEG, WebP 파일을 확인하세요. 최대 16 MiB, 3,200만 화소입니다.");
    }
  }
  function download() {
    canvas.current.toBlob(
      (blob) => {
        if (!blob) return notify("파일을 만들지 못했습니다.", true);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "image." + blob.type.split("/")[1];
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      },
      format,
      0.9,
    );
  }
  const filePicker = <LocalFile label="이미지 파일" formats="PNG · JPEG · WebP  /  16 MiB" accept="image/png,image/jpeg,image/webp"
    value={pic} clear={() => set(null)} read={open}/>;
  if (compact)
    return (
      <>
        {filePicker}
        {pic ? (
          <div className="mini-row mini-convert">
            <canvas hidden={!valid} ref={canvas} className="mini-image" />
            <input
              aria-label="이미지 너비"
              type="number"
              min={1}
              max={4096}
              value={width}
              onChange={(e) => size(+e.target.value)}
            />
            <select aria-label="이미지 형식" value={format} onChange={(e) => type(e.target.value)}>
              {["png", "jpeg", "webp"].map((v) => (
                <option key={v} value={"image/" + v}>
                  {v.toUpperCase()}
                </option>
              ))}
            </select>
            <button disabled={!valid} onClick={download}>
              {tr("저장")}
            </button>
          </div>
        ) : (
          <small>{tr("PNG · JPEG · WebP 크기와 형식 변환")}</small>
        )}
      </>
    );
  return (
    <>
      <Bar>
        {filePicker}
      </Bar>
      {pic && (
        <>
          <div className="ws-params">
            {["왼쪽 시작 (%)", "위 시작 (%)", "너비 (%)", "높이 (%)"].map((label, i) => (
              <label key={label}>
                {label}
                <input
                  type="number"
                  min={i < 2 ? 0 : 1}
                  max="100"
                  value={rect[i]}
                  onChange={(e) => crop(rect.map((n, j) => (j === i ? +e.target.value : n)))}
                />
              </label>
            ))}
            <label>
              회전 전 너비 (px)
              <input
                type="number"
                value={width}
                min="1"
                max="4096"
                onChange={(e) => size(Math.floor(+e.target.value))}
              />
            </label>
          </div>
          <Bar>
            <button onClick={() => crop([0, 0, 100, 100])}>자르기 초기화</button>
            <button onClick={() => turn((angle + 90) % 360)}>90° 회전</button>
            <select aria-label="이미지 형식" value={format} onChange={(e) => type(e.target.value)}>
              {["png", "jpeg", "webp"].map((v) => (
                <option key={v} value={"image/" + v}>
                  {v.toUpperCase()}
                </option>
              ))}
            </select>
            <button className="primary" disabled={!valid} onClick={download}>
              이미지 저장
            </button>
          </Bar>
          {valid ? (
            <small>
              {angle % 180 ? height : width} × {angle % 180 ? width : height} px · {angle}°
            </small>
          ) : (
            <p role="alert">잘라낼 영역은 원본 안에, 결과는 가로와 세로 각각 4,096px 이내로 맞추세요.</p>
          )}
          <canvas hidden={!valid} ref={canvas} className="ws-preview" />
        </>
      )}
    </>
  );
}
