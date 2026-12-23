import { useState } from "react";
import { uid } from "../kit";
import { Book, Records, Choice, choices, label, field, num, pick, opt } from "./Records";
import { day, dates, week, similar, project } from "./lifeTools";
const dateField = (name) => field(name, "date", false, day());
export default function Personal({ h, title }) {
  const Tool = {
    "개인 지도": MapView,
    "사진 라이브러리": Library,
    "학습 과정 제작": Study,
    "개인 목표 관리": Goals,
    "제품 가격 추적": Prices,
    "배송 통합 관리": Delivery,
  }[title];
  return (
    <Book h={h} name={Tool === Prices ? "prices" : "personal"}>
      {(book) => (
        <div className="wa-stack">
          <Tool book={book} d={book.data} h={h} />
        </div>
      )}
    </Book>
  );
}
function MapView({ book, d }) {
  const [route, pick] = useState(""),
    [id, focus] = useState("");
  const routes = [...new Set(d.places.map((p) => p.route).filter(Boolean))];
  const points = project(
    d.places.filter((p) => !route || route === p.route).sort((a, b) => a.step - b.step || dates(a, b)),
  );
  const current = points.find((x) => x.id === id);
  return (
    <>
      <Choice
        name="여행 경로"
        value={route}
        list={routes.map((x) => [x, x])}
        onChange={pick}
        empty="전체 방문 기록"
      />
      {!!points.length && (
        <>
          <svg viewBox="0 0 480 242" className="wa-chart" aria-label="방문 경로 지도">
            {Array.from({ length: 12 }, (_, i) => (
              <path key={i} stroke="var(--surface0)" d={"M" + i * 40 + " 0v240 M0 " + i * 40 + "h480"} />
            ))}
            {routes.map((r) => (
              <polyline
                key={r}
                points={points
                  .filter((p) => p.route === r)
                  .map((p) => [p.x, p.y].join(","))
                  .join(" ")}
              />
            ))}
            {points.map((p, i) => (
              <g key={p.id} style={{ cursor: "pointer" }} onClick={() => focus(p.id)}>
                <circle cx={p.x} cy={p.y} r={id === p.id ? 9 : 5} />
                <text x={p.x} y={p.y - 13} textAnchor="middle">
                  {i + 1}. {p.name.slice(0, 9)}
                </text>
              </g>
            ))}
            <text x="9" y="18">
              ↑ N
            </text>
          </svg>
          {current && (
            <div className="wa-pair">
              {current.name} · {current.day} · {current.note}
            </div>
          )}
        </>
      )}
      <Records
        book={book}
        group="places"
        title="장소"
        rows={points.map((v) => d.places.find((x) => x.id === v.id))}
        fields={{
          lat: num("위도"),
          lon: num("경도"),
          day: dateField("방문일"),
          route: opt("경로 이름"),
          step: num("방문 순서", points.length + 1),
          photo: opt("라이브러리 사진", choices(d.photos)),
        }}
        seed={{ route }}
      >
        {(v) => {
          const photo = d.photos.find((p) => p.id === v.photo);
          return (
            <>
              <button onClick={() => focus(v.id)}>
                {v.route} · {v.day} · {v.lat}, {v.lon}
              </button>
              {photo && <img width="120" alt={photo.name} src={"data:image/jpeg;base64," + photo.thumb} />}
              <a
                href={
                  "https://www.openstreetmap.org/?mlat=" +
                  v.lat +
                  "&mlon=" +
                  v.lon +
                  "#map=15/" +
                  v.lat +
                  "/" +
                  v.lon
                }
                target="_blank"
                rel="noreferrer"
              >
                지도에서 열기
              </a>
            </>
          );
        }}
      </Records>
    </>
  );
}
async function photo(file) {
  if (!["image/jpeg", "image/webp", "image/png"].includes(file.type) || file.size > 12000000)
    throw Error("12 MB 이하의 JPEG, WebP, PNG를 선택하세요.");
  const img = await createImageBitmap(file);
  const c = document.createElement("canvas"),
    ctx = c.getContext("2d");
  const ratio = Math.min(1, 300 / img.width, 300 / img.height);
  c.width = Math.max(1, img.width * ratio);
  c.height = Math.max(1, img.height * ratio);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const thumb = c.toDataURL("image/jpeg", 0.7).split(",")[1];
  c.width = 9;
  c.height = 8;
  ctx.drawImage(img, 0, 0, 9, 8);
  img.close();
  const data = ctx.getImageData(0, 0, 9, 8).data;
  const lum = (i) => data[i * 4] + data[i * 4 + 1] * 2 + data[i * 4 + 2];
  const signature = Array.from({ length: 64 }, (_, i) => {
    const n = i + Math.floor(i / 8);
    return lum(n) > lum(n + 1) ? "1" : "0";
  }).join("");
  return { name: file.name.slice(-80), day: day(new Date(file.lastModified)), thumb, signature, id: uid() };
}
function Library({ book, d }) {
  const [q, search] = useState(""),
    [match, filter] = useState(""),
    [seed, set] = useState(null),
    [error, warn] = useState("");
  const target = d.photos.find((x) => x.id === match);
  return (
    <>
      <small>
        파일의 수정일을 기본 날짜로 사용하며 축소본만 저장합니다. 비슷한 사진은 밝기 패턴으로 찾습니다.
      </small>
      <input
        aria-label="사진 선택"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={async (e) => {
          warn("");
          try {
            set(await photo(e.target.files[0]));
          } catch {
            warn("사진 파일을 확인하세요.");
          }
        }}
      />
      {error && <small role="alert">{error}</small>}
      {seed && (
        <div className="wa-pair">
          <img src={"data:image/jpeg;base64," + seed.thumb} alt={seed.name} width="100" />
          <button
            onClick={async () => {
              if (await book.save({ photos: [seed, ...d.photos] })) set(null);
            }}
          >
            사진 저장
          </button>
        </div>
      )}
      <input placeholder="날짜, 앨범, 위치" value={q} onChange={(e) => search(e.target.value)} />
      {target && <button onClick={() => filter("")}>{target.name} 유사 사진 · 필터 해제</button>}
      <Records
        book={book}
        group="photos"
        title="사진"
        canAdd={false}
        fields={{ day: dateField("촬영일"), album: opt("앨범"), location: opt("촬영 위치") }}
        rows={d.photos
          .filter(
            (x) =>
              [x.name, x.location, x.day, x.album].join(" ").includes(q) && (!target || similar(target, x)),
          )
          .sort((a, b) => dates(b, a))}
      >
        {(v) => (
          <div className="wa-pair">
            <img loading="lazy" alt={v.name} width="114" src={"data:image/jpeg;base64," + v.thumb} />
            <small>
              {v.day} · {v.album} · {v.location}
            </small>
            <button onClick={() => filter(v.id)}>유사 사진</button>
          </div>
        )}
      </Records>
    </>
  );
}
function History({ v, update }) {
  const [amount, set] = useState("");
  const list = v.history,
    last = list.at(-1),
    values = list.map((x) => x.value),
    min = Math.min(...values),
    max = Math.max(...values);
  return (
    <>
      {last && (
        <>
          <b>
            {last.value.toLocaleString()} · 목표 {v.goal} {last.value <= v.goal ? "✓ 도달" : ""}
          </b>
          {list.length > 1 && (
            <svg className="wa-chart" viewBox="0 0 350 68">
              <polyline
                points={values
                  .map(
                    (n, i) =>
                      6 + (338 * i) / (list.length - 1) + "," + (58 - (48 * (n - min)) / (max - min || 1)),
                  )
                  .join(" ")}
              />
            </svg>
          )}
          <details>
            <summary>
              이력 {list.length}건 · 최저 {min}
            </summary>
            {list
              .slice()
              .reverse()
              .map((r, i) => (
                <div key={i}>
                  {new Date(r.at).toLocaleString()} · {r.value}
                </div>
              ))}
          </details>
        </>
      )}
      <div className="wf-row">
        <input
          type="number"
          aria-label={v.name + " 가격"}
          min="0"
          value={amount}
          onChange={(e) => set(e.target.value)}
        />
        <button
          disabled={amount === "" || Number(amount) < 0}
          onClick={async () => {
            if (await update({ history: [...list.slice(-299), { at: Date.now(), value: Number(amount) }] }))
              set("");
          }}
        >
          가격 기록
        </button>
      </div>
    </>
  );
}
function Prices({ book, h }) {
  return (
    <>
      <small>
        관측 지표를 선택하면 값이 변할 때마다 가격을 기록합니다. 목표 이하가 되면 알림에 표시합니다.
      </small>
      <button onClick={() => book.retry()}>가격 새로고침</button>
      <Records
        book={book}
        group="prices"
        title="제품"
        fields={{
          url: opt("판매처", "url"),
          goal: num("목표 가격"),
          source: opt(
            "가격 지표",
            h.probes.map((p) => [p.id, p.config.name]),
          ),
        }}
      >
        {(v, update) => (
          <>
            {v.url && (
              <a href={v.url} target="_blank" rel="noreferrer">
                판매처
              </a>
            )}
            <History v={v} update={update} />
          </>
        )}
      </Records>
    </>
  );
}
const shipping = pick("배송 단계", "주문|발송|이동 중|배달 중|도착");
function Delivery({ book, d }) {
  const [hide, toggle] = useState(false);
  return (
    <>
      <small>개인 이메일 클라이언트에서 주문 메일을 열어 송장을 가져오거나 직접 입력하세요.</small>
      <button aria-pressed={hide} onClick={() => toggle(!hide)}>
        도착한 주문 숨기기
      </button>
      <Records
        book={book}
        group="parcels"
        title="주문"
        rows={d.parcels.filter((x) => !hide || x.state !== "도착")}
        fields={{
          carrier: opt("배송사"),
          code: opt("송장 번호"),
          eta: dateField("도착 예정일"),
          url: opt("조회 주소", "url"),
        }}
        seed={{ state: "주문" }}
      >
        {(v, change) => (
          <>
            <small data-alert={v.state !== "도착" && v.eta < day()}>
              {v.carrier} · {v.code} · {v.eta} 예정
            </small>
            {v.url && (
              <a href={v.url} target="_blank" rel="noreferrer">
                배송사 조회
              </a>
            )}
            <Choice
              name="배송 단계"
              value={v.state}
              empty=""
              list={shipping.type}
              onChange={(state) =>
                change({ state, steps: [...v.steps.slice(-79), new Date().toLocaleString() + " · " + state] })
              }
            />
            {v.steps.map((s, i) => (
              <small key={i}>{s}</small>
            ))}
          </>
        )}
      </Records>
    </>
  );
}
function Quiz({ v, change }) {
  const [answer, set] = useState(""),
    [wrong, show] = useState(false);
  return (
    <>
      {v.url && (
        <a href={v.url} target="_blank" rel="noreferrer">
          {v.kind} 열기
        </a>
      )}
      {v.note && <p>{v.note}</p>}
      {v.kind === "퀴즈" && !v.done ? (
        <>
          <input value={answer} placeholder="정답 입력" onChange={(e) => set(e.target.value)} />
          <button
            onClick={() => {
              if (answer.trim().toLowerCase() === v.answer.trim().toLowerCase()) change({ done: true });
              else show(true);
            }}
          >
            채점
          </button>
          {wrong && <small>다시 풀어보세요.</small>}
        </>
      ) : (
        <button
          onClick={() => {
            show(false);
            set("");
            change({ done: !v.done });
          }}
        >
          {v.done ? "✓ 완료 · 다시 학습" : "학습 완료"}
        </button>
      )}
    </>
  );
}
function Study({ book, d }) {
  const [id, pickId] = useState("");
  return (
    <>
      <Records book={book} title="과정" group="courses" fields={{ subject: opt("분야") }}>
        {(v) => {
          const lessons = d.lessons.filter((x) => x.course === v.id),
            n = lessons.filter((x) => x.done).length;
          return (
            <>
              <progress max={lessons.length || 1} value={n} />
              <button onClick={() => pickId(v.id)}>
                {v.subject} · {n}/{lessons.length}강 보기
              </button>
            </>
          );
        }}
      </Records>
      <Choice name="현재 과정" list={choices(d.courses)} value={id} onChange={pickId} empty="전체 과정" />
      <Records
        book={book}
        group="lessons"
        title="강의"
        fields={{
          course: field("소속 과정", choices(d.courses)),
          kind: pick("강의 유형", "문서|영상|퀴즈"),
          url: opt("자료 주소", "url"),
          answer: opt("퀴즈 정답"),
        }}
        seed={{ course: id || d.courses[0]?.id || "" }}
        note="강의 내용 또는 질문"
        rows={d.lessons.filter((x) => !id || x.course === id)}
        validate={(v) => (v.kind === "퀴즈" && !v.answer ? "퀴즈 정답을 입력하세요." : "")}
      >
        {(v, change) => <Quiz v={v} change={change} />}
      </Records>
    </>
  );
}
function Goals({ book, d }) {
  const [id, select] = useState(""),
    [start, filter] = useState("");
  const plans = d.months.filter((x) => !id || x.goal === id),
    tasks = d.tasks.filter((x) => plans.some((p) => p.id === x.plan));
  const sum = (arr) => arr.filter((v) => v.done).reduce((n, v) => n + v.result, 0);
  const meter = (total, goal, unit) => (
    <>
      <span>
        {total} / {goal} {unit}
      </span>
      <progress value={total} max={goal || 1} />
    </>
  );
  return (
    <>
      <Records
        book={book}
        title="장기 목표"
        group="goals"
        fields={{ target: num("목표 수치", 100), unit: opt("단위"), day: dateField("마감일") }}
      >
        {(v) => (
          <>
            {meter(
              sum(d.tasks.filter((x) => d.months.some((p) => p.goal === v.id && x.plan === p.id))),
              v.target,
              v.unit,
            )}
            <button onClick={() => select(v.id)}>{v.day} · 월별 계획 보기</button>
          </>
        )}
      </Records>
      <Choice name="목표 선택" value={id} onChange={select} list={choices(d.goals)} empty="모든 목표" />
      <Records
        book={book}
        title="월간 계획"
        group="months"
        fields={{
          goal: field("장기 목표", choices(d.goals)),
          month: field("계획 월", "month", false, day().slice(0, 7)),
          target: num("월 목표", 10),
        }}
        rows={plans}
        seed={{ goal: id || d.goals[0]?.id || "" }}
      >
        {(v) => (
          <>
            <small>
              {label(d.goals, v.goal)} · {v.month}
            </small>
            {meter(sum(tasks.filter((x) => x.plan === v.id)), v.target)}
          </>
        )}
      </Records>
      <Choice
        name="주 시작일"
        value={start}
        list={[...new Set(tasks.map((v) => week(v.day)))].sort().map((x) => [x, x])}
        onChange={filter}
        empty="모든 주"
      />
      <Records
        book={book}
        title="주간 작업"
        group="tasks"
        fields={{
          plan: field("월간 계획", choices(plans)),
          day: dateField("작업일"),
          result: num("실적", 1),
        }}
        rows={tasks.filter((x) => !start || week(x.day) === start).sort(dates)}
      >
        {(v, change) => (
          <button aria-pressed={v.done} onClick={() => change({ done: !v.done })}>
            {v.day} · {v.result} · {v.done ? "완료 취소" : "실적 반영"}
          </button>
        )}
      </Records>
    </>
  );
}
