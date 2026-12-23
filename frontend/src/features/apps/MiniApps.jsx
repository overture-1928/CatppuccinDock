import {MiniChoose} from "./MiniChoose";
import {searchableRecord} from "./records/records";
import {usePlan} from "../workspace/usePlan";
import {DateField} from "../../shared/ui/DateField";
import {tr} from "../../shared/lib/locale.js";
import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, ChevronLeft, Plus, Minus, RefreshCw, Play, Pause, Check, X, ListFilter, ChevronDown, ChevronUp } from "lucide-react";
import { api } from "../../shared/lib/api";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { CopyText, useApp, uid, duration, stamp } from "./kit";
import {
  onDay,
  lines,
  unique,
  shift,
  sum,
  won,
  splitExpenses,
  scoreOptions,
  ingredient,
  nextDate,
  dependencyChain,
} from "./math";
import { Drawing } from "./Studio";
import { widgetDescriptions } from "./widgetCatalog";

function Empty({ children }) {
  const { app, expand } = useApp();
  return (
    <button className="mini-empty" onClick={expand}>
      <span>{children || widgetDescriptions[app.id]}</span>
      <span>
        {app.name} {tr("열기")} <ChevronRight size={13} />
      </span>
    </button>
  );
}
function Row({ children, styleName="" }) {
  return <div className={"mini-row "+styleName}>{children}</div>;
}
function Quick({ label, submit, children, scope="" }) {
  const [drafts,change]=useState({});
  const text=drafts[scope] || "";
  const composing=useRef(false);
  return (
    <form
      className="mini-row"
      onSubmit={async (e) => {
        e.preventDefault();
        if (composing.current || !text.trim())return;
        if(await submit(text.trim())) change(current=>current[scope]===text ? {...current,[scope]:""} : current);
      }}
    >
      <input
        aria-label={tr(label)}
        placeholder={tr(label)}
        onCompositionStart={()=>{composing.current=true;}}
        onCompositionEnd={()=>{composing.current=false;}}
        onKeyDown={e=>{if(e.nativeEvent.isComposing || e.keyCode===229)e.stopPropagation();}}
        maxLength={200}
        value={text}
        onChange={e=>change({...drafts,[scope]:e.target.value})}
      />
      {children}
      <button aria-label={tr(label)+" "+tr("저장")} disabled={!text.trim()}>
        <Plus size={14} />
      </button>
    </form>
  );
}
function Choose({empty,...props}) {
  return <MiniChoose {...props} blank={<Empty>{empty}</Empty>}/>;
}
function CheckList({ items, done, toggle }) {
  const [remaining,filter]=useState(false);
  if(!items.length)return null;
  const left=items.filter(t=>!done(t));
  const visible=remaining ? left : items;
  return (
    <div className="mini-checklist">
      <div className="mini-count">
        <progress value={items.length-left.length} max={items.length} aria-label={tr("완료")}/>
        <button type="button" aria-label={tr("남은 항목만 보기")} aria-pressed={remaining}
          title={tr(remaining?"모두 보기":"남은 항목만 보기")} onClick={()=>filter(!remaining)}>
          <ListFilter/>{tr("남음")} {left.length}/{items.length}
        </button>
      </div>
      <div className="mini-checks">
        {visible.map((t) => (
          <label key={t.id} title={t.title}>
            <input type="checkbox" checked={done(t)} onChange={() => toggle(t)} />
            <span>{t.title}</span>
          </label>
        ))}
        {!visible.length && <small role="status"><Check size={14}/>{tr("모두 완료했습니다.")}</small>}
      </div>
    </div>
  );
}
const flip = (a, k) => (a.includes(k) ? a.filter((v) => v !== k) : [...a, k]);
const stages = ["대기", "진행", "검토", "완료"];
function Board() {
  const { rows, patch, dateOverride, owner, actualDay } = useApp();
  const {data}=usePlan(owner);
  const [stage, set] = useState("");
  const scoped=rows.filter(r=>!dateOverride || r.due===dateOverride);
  const cards=scoped.filter(r=>!stage || r.stage===stage);
  const full=s=>{
    const max=data?.limits?.[s]?.count;
    return max>0 && rows.filter(r=>r.stage===s).length>=max;
  };
  const filled=new Set(stages.filter(full));
  return (
    <>
      <div className="mini-stages">
        {stages.map((s) => (
          <button key={s} aria-pressed={stage === s} onClick={() => set(stage === s ? "" : s)}>
            {tr(s)} <b>{scoped.filter(r=>r.stage===s).length}</b>
          </button>
        ))}
      </div>
      {cards.map((r) => (
        <Row key={r.id} styleName="mini-kanban">
          <span title={r.title}>{r.title}</span>
          <select aria-label={r.title+" "+tr("단계")} value={r.stage}
            onChange={e=>patch(r,{stage:e.target.value, entered:actualDay})}>
            {stages.map(s=><option key={s} value={s} disabled={s!==r.stage && filled.has(s)}>{tr(s)}</option>)}
          </select>
        </Row>
      ))}
      {!cards.length && <Empty>해당 단계에 카드가 없어요.</Empty>}
    </>
  );
}
function Calendar() {
  const { schedule, today, rows } = useApp();
  const day = schedule.selectedDate || today;
  const items = rows.map((t) => onDay(t, day)).filter(Boolean).sort((a, b) => a.time.localeCompare(b.time));
  return (
    <>
      <Row styleName="mini-calendar">
        <button aria-label="전날" onClick={() => schedule.selectDate(shift(day, -1))}>
          <ChevronLeft />
        </button>
        <DateField
          type="date"
          aria-label="일정 날짜"
          value={day}
          onChange={(e) => schedule.selectDate(e.target.value)}
        />
        <button aria-label="다음 날" onClick={() => schedule.selectDate(shift(day, 1))}>
          <ChevronRight />
        </button>
        <button onClick={() => schedule.selectDate(today)}>{tr("오늘")}</button>
      </Row>
      {items.length ? (
        items.map((t) => (
          <Row key={t.id}>
            <b>{t.time}</b>
            <span>{t.title}</span>
            <small>{t.minutes}{tr("분")}</small>
          </Row>
        ))
      ) : (
        <Empty>이날은 일정이 없어요.</Empty>
      )}
    </>
  );
}
function Habits() {
  const { rows, patch, today, put } = useApp();
  const done = (t) => t.days.includes(today);
  return (
    <>
      <Quick label="새 습관" submit={(title) => put({ title, id: uid(), target: 7, days: [] })} />
      <CheckList items={rows} done={done} toggle={(t) => patch(t, { days: flip(t.days, today) })} />
    </>
  );
}
function Tracker() {
  const { rows, patch, put, today } = useApp();
  const running = rows.find((t) => t.start);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    tick(Date.now());
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  const seconds = (n) => running.seconds + Math.max(0, Math.floor((n - running.start) / 1000));
  return running ? (
    <>
      <small>{running.title}</small>
      <Row>
        <strong>{duration(seconds(now))}</strong>
        <button onClick={() => patch(running, { seconds: seconds(Date.now()), start: 0 })}>
          <Pause />
          {tr("정지")}
        </button>
      </Row>
    </>
  ) : (
    <>
      <Quick
        label="측정할 작업"
        submit={(title) =>
          put({ title, id: uid(), day: today, project: "개인", start: Date.now(), seconds: 0 })
        }
      />
      {rows[0] && (
        <button className="mini-resume" title={rows[0].title} onClick={() => patch(rows[0], { start: Date.now() })}>
          <Play /><span>{rows[0].title}</span>{tr("이어서 측정")}
        </button>
      )}
    </>
  );
}
function Goals() {
  const { rows, patch, today } = useApp();
  return (
    <Choose items={rows} label="목표 선택">
      {(r) => {
        const n = sum(Object.values(r.progress), (v) => v);
        return (
          <Row>
            <progress aria-label={tr("목표 달성률")} max={r.target} value={n} />
            <b>
              {n}/{r.target} {r.unit}
            </b>
            <button
              aria-label="오늘 실적 추가"
              onClick={() => patch(r, { progress: { ...r.progress, [today]: (r.progress[today] || 0) + 1 } })}
            >
              <Plus />
            </button>
          </Row>
        );
      }}
    </Choose>
  );
}
function Lookup() {
  const { app, rows } = useApp();
  const [q, find] = useState("");
  const [limit,show]=useState(8);
  const input=useRef(null);
  const match=textMatcher(q);
  const found=q.trim()?rows.filter(r=>match(searchableRecord(r))):rows;
  function search(value){
    find(value);
    show(8);
  }
  return (
    <>
      <div className="mini-search">
        <input ref={input} type="search" aria-label={app.name+" "+tr("찾기")}
          placeholder={app.name+" "+tr("찾기")} value={q}
          onKeyDown={e=>{
            if(e.key==="Escape" && q && !e.nativeEvent.isComposing && e.keyCode!==229){
              e.preventDefault();e.stopPropagation();search("");
            }
          }}
          onChange={e=>search(e.target.value)}/>
        <small role="status">{found.length}</small>
        {q && <button type="button" aria-label={tr("검색 지우기")} onClick={()=>{search("");input.current.focus();}}><X/></button>}
      </div>
      {!found.length && <small>{tr("검색 결과가 없습니다.")}</small>}
      {found.slice(0,limit).map(r=>app.id==="wiki" ?
        <details className="mini-wiki" key={r.id}>
          <summary title={r.title}>{r.title}</summary>
          {r.section && <small>{r.section}</small>}
          <p>{r.body}</p>
        </details> :
        <Row key={r.id} styleName="mini-result">
          <span title={r.title}>{r.title}</span>
          {app.id==="contacts" ? <>
            {r.phone && <a href={"tel:"+r.phone.replace(/[^\d+]/g,"")}>{r.phone}</a>}
            {r.email && <a title={r.email} href={"mailto:"+encodeURIComponent(r.email)}>{tr("이메일")}</a>}
          </> : <>
            <small>{r.language}</small>
            <CopyText text={r.body}/>
          </>}
        </Row>)}
      {found.length>8 && <button type="button" className="mini-more" onClick={()=>{
        if(limit>=found.length){show(8);input.current.focus();}
        else show(limit+8);
      }}>
        {limit>=found.length ? <><ChevronUp/>{tr("접기")}</> :
          <><ChevronDown/>{tr("더 보기")} · {found.length-limit}</>}
      </button>}
    </>
  );
}
function Journal() {
  const { rows, today, put, patch } = useApp();
  const current = rows.find((t) => t.day === today);
  const [mood, set] = useState(current?.mood || 3);
  return (
    <>
      <Row styleName="mini-mood">
        <small title={current?.title}>{current?.title || tr("오늘의 기분")}</small>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} aria-label={"기분 " + n + "점"} aria-pressed={n === mood} onClick={() => set(n)}>
            {n}
          </button>
        ))}
      </Row>
      <Quick
        label="한 줄 일기" scope={today}
        submit={(body) =>
          current
            ? patch(current, { body: current.body + "\n" + body, mood })
            : put({ title: today, id: uid(), day: today, mood, body })
        }
      />
    </>
  );
}
function Flash() {
  const { rows, patch, today } = useApp();
  const [seen, reveal] = useState("");
  const due = rows.filter((t) => t.due <= today).sort((a, b) => a.due.localeCompare(b.due));
  const r = due[0];
  if (!r) return <Empty>오늘 복습을 마쳤어요.</Empty>;
  const n = Math.min(365, Math.max(2, r.interval * 2));
  return (
    <>
      <div className="mini-card">
        <small>{tr("남은 카드")} {due.length}</small>
        {r.title}
      </div>
      {seen === r.id ? (
        <>
          <p>{r.answer}</p>
          <Row>
            {[1, n].map((interval) => (
              <button key={interval} onClick={() => patch(r, { due: shift(today, interval), interval })}>
                {interval}일 후 복습
              </button>
            ))}
          </Row>
        </>
      ) : (
        <button onClick={() => reveal(r.id)}>정답 보기</button>
      )}
    </>
  );
}
function ReadingProgress({row}) {
  const { patch }=useApp();
  const [editing,edit]=useState(false);
  const trigger=useRef(null);
  function close(){
    edit(false);
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  return <>
    {row.author && <small>{row.author}</small>}
    {editing ?
      <form className="mini-meter-edit" onSubmit={async e=>{
        e.preventDefault();
        const page=e.currentTarget.elements.namedItem("page").valueAsNumber;
        if(page===row.page || await patch(row,{page}))close();
      }} onKeyDown={e=>{
        if(e.key==="Escape"){e.stopPropagation();e.preventDefault();close();}
      }}>
        <input type="number" name="page" required min={0} max={row.total} step={1}
          aria-label={tr("읽은 쪽수")} defaultValue={row.page} autoFocus onFocus={e=>e.target.select()}/>
        <button aria-label={tr("쪽수 저장")} title={tr("쪽수 저장")}><Check/></button>
        <button type="button" aria-label={tr("취소")} onClick={close}><X/></button>
      </form> :
      <Row styleName="mini-pages">
        <progress aria-label={tr("독서 진행률")} max={row.total} value={row.page}/>
        <button className="mini-meter" ref={trigger} title={tr("쪽수 변경")} aria-label={tr("쪽수 변경")}
          onClick={()=>edit(true)}>{row.page}/{row.total}{tr("쪽")}</button>
        <button aria-label={tr("이전 쪽")} disabled={!row.page} onClick={()=>patch(row,{page:row.page-1})}><Minus/></button>
        <button aria-label={tr("다음 쪽")} disabled={row.page>=row.total} onClick={()=>patch(row,{page:row.page+1})}><Plus/></button>
      </Row>
    }
  </>;
}
function Books() {
  const {rows}=useApp();
  return <Choose label="읽는 책" items={rows}>
    {r=><ReadingProgress key={r.id} row={r}/>}
  </Choose>;
}
function Feed({ row }) {
  const { owner, patch } = useApp();
  const query = useQuery({
    queryKey: ["rss", owner, row.id, row.url],
    queryFn: ({ signal }) => api("workspace/feeds/" + row.id + "/refresh", { method: "POST", signal }),
    staleTime: 120000,
    retry: false,
  });
  const items = (query.data || []).filter((t) => !row.read.includes(t.id));
  return (
    <>
      <Row styleName="mini-feed">
        <small role={query.error?"alert":"status"}>{query.isFetching ? "조회 중" : query.error?.message || "읽지 않음 " + items.length}</small>
        <button disabled={query.isFetching} aria-label="피드 갱신" onClick={() => query.refetch()}>
          <RefreshCw />
        </button>
      </Row>
      {items.slice(0, 6).map((t) => (
        <Row key={t.id}>
          <a href={t.url} target="_blank" rel="noreferrer">
            {t.title}
          </a>
          <button
            aria-label={t.title + " 읽음"}
            onClick={() => patch(row, { read: [t.id, ...row.read].slice(0, 500) })}
          >
            <Check />
          </button>
        </Row>
      ))}
    </>
  );
}
function Recipes() {
  const { rows } = useApp();
  const [portions, change]=useState({});
  return (
    <Choose label="요리 선택" items={rows}>
      {(r) => {
        const amount=portions[r.id] || r.servings;
        const set=n=>change({...portions,[r.id]:n});
        return <Row styleName="mini-recipe">
            <small>{amount}인분</small>
            <button aria-label="인분 줄이기" disabled={amount===1} onClick={() => set(amount - 1)}>
              <Minus />
            </button>
            <button aria-label="인분 늘리기" onClick={() => set(amount + 1)}>
              <Plus />
            </button>
            <span>
              {lines(r.ingredients)
                .map((line) => {
                  const t = ingredient(line, amount / r.servings);
                  return t.title + " " + t.quantity;
                })
                .join(" · ")}
            </span>
          </Row>;
      }}
    </Choose>
  );
}
function Shopping() {
  const { rows, put, patch } = useApp();
  return (
    <>
      <Quick
        label="살 물건"
        submit={(title) => put({ id: uid(), title, quantity: "1개", shop: "마트", done: false })}
      />
      <CheckList
        items={[...rows].sort((a, b) => +a.done - +b.done)}
        done={(t) => t.done}
        toggle={(t) => patch(t, { done: !t.done })}
      />
    </>
  );
}
function Travel() {
  const { rows, patch, today } = useApp();
  const r = rows
    .filter((t) => t.day >= today)
    .sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time))[0];
  if (!r) return <Empty>예정된 여행이 없어요.</Empty>;
  return (
    <>
      <Row>
        <b>{r.city}</b>
        <span>{r.title}</span>
        <small>
          {r.day} {r.time}
        </small>
      </Row>
      <CheckList
        items={unique(lines(r.packing)).map((title) => ({ title, id: title }))}
        done={(t) => r.packed.includes(t.id)}
        toggle={(t) => patch(r, { packed: flip(r.packed, t.id) })}
      />
    </>
  );
}
function Stock() {
  const { rows, patch, today } = useApp();
  return (
    <Choose
      label="물품 선택"
      items={[...rows].sort((a, b) => a.quantity - a.minimum - (b.quantity - b.minimum))}
    >
      {(r) => (
        <Row styleName="mini-stock">
          <span>
            {r.location} · {r.quantity < r.minimum ? "재고 부족" : "재고"} {r.quantity}
          </span>
          {[-1, 1].map((n) => (
            <button
              key={n}
              disabled={n + r.quantity < 0}
              onClick={() =>
                patch(r, {
                  quantity: r.quantity + n,
                  history: [
                    today + " · " + (n < 0 ? "출고" : "입고") + " → " + (r.quantity + n),
                    ...r.history,
                  ],
                })
              }
            >
              {n < 0 ? "출고 −" : "입고 +"}
            </button>
          ))}
        </Row>
      )}
    </Choose>
  );
}
import {LedgerTrace} from "../workspace/personal/Breakdown"
function Ledger() {
  const { rows, today, put, dateOverride } = useApp();
  const amount = (kind) =>
    won(
      sum(
        rows.filter((r) => r.kind === kind && (dateOverride?r.day===dateOverride:r.day.slice(0, 7) === today.slice(0, 7))),
        (r) => r.amount,
      ),
    );
  const [value, change] = useState("");
  return (
    <>
      <Row styleName="mini-money">
        <b>수입 {amount("수입")}</b>
        <LedgerTrace rows={rows} month={today.slice(0,7)} items={dateOverride?rows.filter(r=>r.day===dateOverride):undefined}>지출 {amount("지출")}</LedgerTrace>
      </Row>
      <Quick
        label="지출 항목"
        submit={async (title) => {
          if (await put({ id: uid(), title, kind: "지출", day: today, category: "기타", amount: +value })) {
            change("");
            return true;
          }
        }}
      >
        <input
          aria-label="지출 금액"
          type="number"
          min={1}
          max={1e12}
          required
          placeholder="금액"
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      </Quick>
    </>
  );
}
function Bills() {
  const { rows, today, patch } = useApp();
  const next = (r) => nextDate(r.first, today, r.cycle === "연간" ? 12 : 1);
  return [...rows]
    .sort((a, b) => Number(a.paused) - Number(b.paused) || next(a).localeCompare(next(b)))
    .map((r) => (
      <Row key={r.id} styleName="mini-bill">
        <span title={r.title}>{r.title}</span>
        <small>{r.paused ? "중지" : next(r)}</small>
        <b>{won(r.amount)}</b>
        <button onClick={() => patch(r, { paused: !r.paused })}>
          {r.paused ? "집계 재개" : "집계 중지"}
        </button>
      </Row>
    ));
}
function Split() {
  const { rows } = useApp();
  return (
    <Choose label="정산 모임" items={unique(rows.map((t) => t.group)).map((title) => ({ title, id: title }))}>
      {(r) => {
        const text =
          splitExpenses(rows.filter((t) => t.group === r.title))
            .map((t) => t.from + " → " + t.to + " " + won(t.amount))
            .join("\n") || "정산 완료";
        return (
          <Row styleName="mini-notes">
            <span>{text}</span>
            <CopyText text={text} />
          </Row>
        );
      }}
    </Choose>
  );
}
function Meeting() {
  const { rows } = useApp();
  const [actions, set] = useState(false);
  return (
    <Choose label="회의 선택" items={[...rows].sort((a, b) => b.day.localeCompare(a.day))}>
      {(r) => (
        <Row styleName="mini-notes">
          <button onClick={() => set(!actions)} aria-label={tr(actions?"결정 사항 보기":"후속 업무 보기")}>
            {tr(actions?"후속 업무":"결정 사항")}<ChevronRight/>
          </button>
          <span>{(actions ? r.actions : r.decisions) || "기록 없음"}</span>
        </Row>
      )}
    </Choose>
  );
}
function Ranking() {
  const { rows } = useApp();
  return (
    <Choose label="의사결정표 선택" items={rows}>
      {(r) => {
        const { options, criteria } = scoreOptions(r);
        return (
          <>
            <Row>
              {options
                .sort((a, b) => b.score - a.score)
                .slice(0, 3)
                .map((t) => (
                  <span key={t.index}>
                    {t.name} <b>{Math.round(t.score)}점</b>
                  </span>
                ))}
            </Row>
            <details>
              <summary>평가 기준</summary>
              {criteria.map((c) => c.label + " × " + c.weight).join(" · ")}
            </details>
          </>
        );
      }}
    </Choose>
  );
}
function Services() {
  const { rows, links, owner, monitoring } = useApp();
  const { data } = useQuery({
    queryKey: ["reading", owner, "monitoring", "status"],
    queryFn: ({ signal }) => api("bookmark-status", { signal }),
    enabled: monitoring,
    refetchInterval: 60000,
  });
  return rows.map((r) => {
    const link = links.find((t) => t.id === r.link);
    const state = monitoring && data?.[r.link]?.state;
    return (
      <Row key={r.id}>
        <b>{state === "down" ? "응답 없음" : state === "up" ? "정상" : "미확인"}</b>
        <span>
          {dependencyChain(rows, r).map((t) => t.title + " → ")}
          {link ? (
            <a href={link.url} target="_blank" rel="noreferrer">
              {r.title}
            </a>
          ) : (
            r.title
          )}
        </span>
      </Row>
    );
  });
}
function Runs() {
  const { rows, patch, today } = useApp();
  return (
    <Choose label="점검 선택" items={[...rows].sort((a, b) => a.due.localeCompare(b.due))}>
      {(r) => {
        const steps = lines(r.steps).map((title, n) => ({ title, id: String(n) }));
        return (
          <>
            <Row>
              <small>{tr("예정")} {r.due}</small>
              {steps.every((t) => r.checked.includes(t.id)) && (
                <button
                  onClick={() =>
                    patch(r, { history: [today, ...r.history], due: shift(today, r.interval), checked: [] })
                  }
                >
                  점검 완료
                </button>
              )}
            </Row>
            <CheckList
              items={steps}
              done={(t) => r.checked.includes(t.id)}
              toggle={(t) => patch(r, { checked: flip(r.checked, t.id) })}
            />
          </>
        );
      }}
    </Choose>
  );
}
function Incidents() {
  const { rows, patch } = useApp();
  return (
    <Choose label="진행 중인 장애" empty="미해결 장애가 없어요." items={rows.filter((r) => !r.end)}>
      {(r) => (
        <Quick
          label="대응 내용" scope={r.id}
          submit={(v) => patch(r, { history: [...r.history, stamp(Date.now()) + " · " + v] })}
        >
          <b>{r.severity}</b>
        </Quick>
      )}
    </Choose>
  );
}
function BoardPreview() {
  const { rows } = useApp();
  return (
    <div className="mini-board">
      <Choose items={rows} label="보드 선택">
        {(r) => <Drawing row={r} mini />}
      </Choose>
    </div>
  );
}
const views = {
  kanban: Board,
  calendar: Calendar,
  habits: Habits,
  time: Tracker,
  goals: Goals,
  wiki: Lookup,
  journal: Journal,
  cards: Flash,
  library: Books,
  recipes: Recipes,
  shopping: Shopping,
  travel: Travel,
  contacts: Lookup,
  assets: Stock,
  ledger: Ledger,
  subscriptions: Bills,
  split: Split,
  meetings: Meeting,
  decisions: Ranking,
  map: Services,
  runs: Runs,
  incidents: Incidents,
  snippets: Lookup,
  whiteboard: BoardPreview,
};
export default function MiniApps() {
  const { rows, app } = useApp();
  if (!rows.length && !["calendar", "shopping", "habits", "time", "journal", "ledger"].includes(app.id))
    return <Empty />;
  if (app.id === "feeds")
    return (
      <Choose label="구독 선택" items={rows}>
        {(r) => <Feed row={r} />}
      </Choose>
    );
  const View = views[app.id];
  return <View />;
}
