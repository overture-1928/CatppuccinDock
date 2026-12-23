import {RecordText} from "./records/RecordText";
import {tr} from "../../shared/lib/locale.js";
import {Attachments} from "../operations/inventory/Assets"
import { useMemo, useState } from "react";
import { mentionsWiki } from "../workspace/research/reading";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api } from "../../shared/lib/api.js";
import { downloadText } from "../bookmarks/collections.js";
import {
  useApp,
  Bar,
  Card,
  List,
  Stats,
  Meter,
  Trigger,
  useFilter,
  useMonth,
  title,
  field,
  num,
  opt,
  area,
  dated,
  Tabs,
  Tools,
  CheckRow,
} from "./kit";
import { shift, sum } from "./math";
export default function Study({ id }) {
  const App = { wiki: Wiki, journal: Diary, cards: Flash, library: Books, feeds: Feeds }[id];
  return <App />;
}
function Wiki() {
  const { rows, patch, reading, openForm } = useApp();
  const [items, filters, section, clear] = useFilter(rows, "section", "분류");
  const active=reading.row?.id,select=reading.selectRecord;
  const page = items.find((r) => r.id === active) || items[0];
  const versions = (r) => [r.body, ...r.versions].slice(0, 5);
  const spec = {
    label: "문서 추가",
    fields: [
      title("문서 이름"),
      field("section", "분류", "text", section || "일반"),
      area("body", "본문", true, "# 제목과 [[다른 문서 이름]]을 사용할 수 있어요."),
    ],
    prepare: (r, old) => (old && old.body !== r.body ? { ...r, versions: versions(old) } : r),
    after: (r) => { clear(); select(r.id); },
  };
  const titles = useMemo(() => {
    const byName = new Map();
    for (const doc of rows) {
      for (const name of [doc.title, ...(doc.aliases || [])]) byName.set(name, doc);
    }
    return byName;
  }, [rows]);
  const backlinks = useMemo(() => page && rows.filter(r => r !== page &&
    mentionsWiki(r.body, [page.title, ...(page.aliases || [])])), [page, rows]);
  function createLinked(name) {
    openForm({
      ...spec,
      fields: [
        field("title", "문서 이름", "text", name),
        field("section", "분류", "text", page.section),
        spec.fields[2],
      ],
    });
  }
  function inline(line) {
    return line.split(/(\[\[[^\]]+\]\])/g).map((part, i) => {
      if (i % 2 === 0) return part;
      const name = part.slice(2, -2).trim();
      if (!name || name.length > 200) return part;
      const dest = titles.get(name);
      if (!dest) return (
        <button key={i} className="ws-link ws-new-link" title="연결할 문서 만들기"
          aria-label={name + " 문서 만들기"} onClick={() => createLinked(name)}>
          {name} <span aria-hidden="true">+</span>
        </button>
      );
      return (
        <button
          key={i}
          className="ws-link"
          onClick={() => {
            clear();
            select(dest.id);
          }}
        >
          {dest.title}
        </button>
      );
    });
  }

  return (
    <>
      <Bar spec={spec}>{filters}</Bar>
      <div className="ws-split">
        <div className="ws-menu">
          {items.map((r) => (
            <button key={r.id} onClick={() => select(r.id)} aria-pressed={page === r}>
              {r.title}
            </button>
          ))}
        </div>
        {page ? (
          <Card key={page.id} row={page} spec={spec} sub={page.section}>
            {!!page.aliases?.length&&<details><summary>옛 이름 · {page.aliases.length}{tr("개")}</summary>{page.aliases.map(a=><button key={a} onClick={()=>patch(page,{aliases:page.aliases.filter(v=>v!==a)})}>{a} 별칭 해제</button>)}</details>}
            <Attachments place={"wiki:"+page.id}/>
            <div className="ws-doc">
              {page.body
                .split("\n")
                .map((line, i) =>
                  line.startsWith("# ") ? (
                    <h2 key={i}>{inline(line.slice(2))}</h2>
                  ) : (
                    <p key={i}>{inline(line)}</p>
                  ),
                )}
            </div>
            <details>
              <summary>이 문서를 참조하는 문서 · {backlinks.length}</summary>
              {backlinks.map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    clear();
                    select(r.id);
                  }}
                >
                  {r.title}
                </button>
              ))}
            </details>
            <details>
              <summary>이전 버전 · {page.versions.length}</summary>
              {page.versions.map((body, i) => (
                <section key={i}>
                  <p>{body}</p>
                  <button onClick={() => patch(page, { body, versions: versions(page) })}>
                    이 버전 복원
                  </button>
                </section>
              ))}
            </details>
            <button
              onClick={() => downloadText("# " + page.title + "\n\n" + page.body, "text/markdown", "wiki.md")}
            >
              Markdown 저장
            </button>
          </Card>
        ) : (
          <div className="ws-empty">{rows.length ? "검색이나 분류를 바꿔 보세요." : "문서 안에 [[문서 이름]]을 입력하면 서로 연결됩니다."}</div>
        )}
      </div>
    </>
  );
}
function Diary() {
  const pinnedFilter=useState(false);
  const { rows, today, openForm } = useApp();
  const [month, control, move] = useMonth();
  const entries = rows.filter(r => r.day.startsWith(month));
  const [items, filters, , clear] = useFilter(entries);
  const moods = ["힘듦", "지침", "보통", "좋음", "행복"];
  const spec = {
    label: "일기 쓰기",
    fields: [
      field("day", "날짜", "date", today),
      title("오늘의 제목"),
      field(
        "mood",
        "기분",
        moods.map((m, i) => [String(i + 1), m]),
        "3",
      ),
      area("body", "오늘의 이야기"),
    ],
    prepare: (r) => ({ ...r, mood: +r.mood }),
    after: (r) => move(r.day),
  };
  const days = items.sort(dated("day", true));
  const distinctDays = new Set(days.map(r=>r.day)).size;
  function begin(mood) {
    const fields = spec.fields.map(f => f[0] === "mood" ? field("mood", f[1], f[2], String(mood)) : f);
    openForm({...spec, fields, after:r=>{clear();move(r.day);}});
  }
  return (
    <>
      <Bar spec={spec}>
        {control}
        {filters}
      </Bar>
      {!days.length && (entries.length ?
        <div className="ws-empty">
          <p>{tr("검색과 일치하는 일기가 없습니다.")}</p>
          <button onClick={clear}>{tr("검색어 지우기")}</button>
        </div> :
        <div className="ws-feature journal-start">
          <small>{month} · {tr("이 달에는 작성한 일기가 없어요.")}</small>
          <strong>{tr("오늘 기분은 어때요?")}</strong>
          <div className="journal-moods">
            {moods.map((name,i)=><button key={name} onClick={()=>begin(i+1)}>{tr(name)}</button>)}
          </div>
          <small>{tr("기분을 선택하면 오늘 날짜로 일기장을 열어요.")}</small>
        </div>
      )}
      {!!days.length && <>
      <div className="ws-feature">
        <small>
          {month} · {tr("기록한 날")} {distinctDays}{tr("일")}
        </small>
        <strong>
          {tr("평균")} {(sum(days, (r) => r.mood) / days.length).toFixed(1)} / 5
        </strong>
        <div className="ws-chart">
          {days.map((r) => (
            <a
              key={r.id}
              onClick={event=>{
                const row=document.getElementById("entry-"+r.id);
                if(!row || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
                event.preventDefault();
                if(row.hidden)pinnedFilter[1](false);
                requestAnimationFrame(()=>{
                  row.querySelector(".record-summary[aria-expanded=false]")?.click();
                  row.focus({preventScroll:true});
                  row.scrollIntoView({block:"start"});
                });
              }}
              href={"#entry-" + r.id}
              title={r.day + " " + tr(moods[r.mood - 1])}
              aria-label={r.day + " · " + tr(moods[r.mood - 1]) + " · " + r.title}
              style={{ height: r.mood * 20 + "%" }}
            >
              {+r.day.slice(8)}
            </a>
          ))}
        </div>
      </div>
      <List items={[...days].reverse()} pinnedFilter={pinnedFilter}>
        {(r) => (
          <Card row={r} spec={spec} sub={r.day + " · " + tr(moods[r.mood - 1])}>
            <RecordText>{r.body}</RecordText>
          </Card>
        )}
      </List>
      </>}
    </>
  );
}
function Flash() {
  const { rows, today, patch } = useApp();
  const [items, filters, deck, clear] = useFilter(rows, "deck", "카드 묶음");
  const [shown, reveal] = useState("");
  const spec = {
    label: "암기 카드 추가",
    fields: [title("질문"), area("answer", "정답"), field("deck", "카드 묶음", "text", deck || "기본")],
    defaults: { due: today },
  };
  const due = items.filter((r) => r.due <= today).sort(dated("due", true));
  const card = due[0];
  if (rows.length && !items.length) return <><Bar spec={spec}>{filters}</Bar><List items={items} reset={clear}/></>;
  return (
    <>
      <Bar spec={spec}>{filters}</Bar>
      <div className="ws-feature">
        <small>
          오늘 복습할 카드 {due.length} / {items.length}
        </small>
        <strong>{card?.title || (items.length ? "복습을 마쳤어요" : "질문과 답을 추가하세요")}</strong>
        {card &&
          (shown === card.id ? (
            <>
              <p>{card.answer}</p>
              <div className="ws-actions">
                {["어려움", "기억남", "쉬움"].map((v, i) => {
                  const interval = [1, Math.max(2, card.interval * 2), Math.max(4, card.interval * 3)][i];
                  const n = Math.min(interval, 365);
                  return (
                    <button
                      key={v}
                      onClick={async () => {
                        if (await patch(card, { due: shift(today, n), interval: n })) reveal("");
                      }}
                    >
                      {v} · {n}일 후
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <button className="primary" onClick={() => reveal(card.id)}>
              정답 보기
            </button>
          ))}
      </div>
      <details>
        <summary>카드 관리 · {items.length}</summary>
        <List items={items} reset={clear}>
          {(r) => (
            <Card row={r} spec={spec} sub={r.deck + " · 다음 복습 " + r.due}>
              <RecordText>{r.answer}</RecordText>
              <button onClick={() => patch(r, { due: today, interval: 0 })}>다시 학습</button>
            </Card>
          )}
        </List>
      </details>
    </>
  );
}
function Books() {
  const { rows, patch } = useApp();
  const [items, filters, , clear] = useFilter(rows);
  const [section, set] = useState("전체");
  const spec = {
    label: "책 등록",
    fields: [
      title("책 제목"),
      opt("author", "저자"),
      num("total", "전체 쪽수", 200, 1, 1000000),
      num("page", "읽은 쪽수", 0),
      area("quotes", "독서 메모", false),
    ],
    prepare: (r) => {
      if (r.page > r.total) throw Error("전체 쪽수를 확인하세요.");
      return r;
    },
  };
  const status = (r) => (r.page >= r.total ? "완독" : r.page ? "읽는 중" : "읽을 책");
  return (
    <>
      <Bar spec={spec}>{filters}</Bar>
      {!!items.length && <>
      <Stats
        items={["읽을 책", "읽는 중", "완독"].map((v) => [
          v,
          items.filter((r) => status(r) === v).length + "권",
        ])}
      />
      <Tabs items={["전체", "읽을 책", "읽는 중", "완독"]} value={section} set={set} />
      </>}
      <List grid items={items.filter((r) => section === "전체" || section === status(r))}
        scope={section==="전체"?"":section} reset={()=>{set("전체");clear(true);}}>
        {(r) => (
          <Card row={r} spec={spec} sub={r.author}>
            <Meter label={r.page + " / " + r.total + "쪽"} n={r.page} total={r.total} />
            <BookProgress key={r.page} row={r} />
            <RecordText>{r.quotes}</RecordText>
            <Trigger
              label="문장 수집"
              action={(v) => patch(r, { quotes: (r.quotes + "\n" + r.page + "쪽 · " + v).trim() })}
            />
          </Card>
        )}
      </List>
    </>
  );
}
function BookProgress({ row }) {
  const { patch } = useApp();
  const [page, set] = useState(row.page);
  return (
    <form
      className="ws-inline"
      onSubmit={(e) => {
        e.preventDefault();
        patch(row, { page });
      }}
    >
      <input
        type="range"
        min={0}
        max={row.total}
        aria-label={row.title + " 독서 진도"}
        value={page}
        onChange={(e) => set(+e.target.value)}
      />
      <button disabled={page === row.page}>{page}쪽 저장</button>
    </form>
  );
}
function Feeds() {
  const { rows, owner, reading } = useApp();
  const id=reading.row?.id, select=reading.selectRecord;
  const selected = rows.find((r) => r.id === id) || rows[0];
  const spec = {
    label: "구독 추가",
    fields: [title("피드 이름"), field("url", "공개 RSS 또는 Atom 주소", "url", "", { maxLength: 2048 })],
    after: (r) => select(r.id),
  };
  return (
    <>
      <Bar spec={spec}>
        <small>선택한 구독의 최신 글을 최대 60개 가져옵니다.</small>
      </Bar>
      <div className="ws-split">
        <div className="ws-menu">
          {rows.map((r) => (
            <button key={r.id} aria-pressed={r === selected} onClick={() => select(r.id)}>
              {r.title}
            </button>
          ))}
        </div>
        {selected ? (
          <Reader key={selected.id} feed={selected} owner={owner} spec={spec} />
        ) : (
          <div className="ws-empty">뉴스나 개발 블로그의 피드 URL을 등록하세요.</div>
        )}
      </div>
    </>
  );
}
function Reader({ feed, owner, spec }) {
  const { patch } = useApp(),
    [only, toggle] = useState(false);
  const news = useQuery({
    queryKey: ["rss", owner, feed.id, feed.url],
    queryFn: ({ signal }) => api("workspace/feeds/" + feed.id + "/refresh", { method: "POST", signal }),
    staleTime: 120000,
  });
  const entries = news.data || [],
    unread = entries.filter((e) => !feed.read.includes(e.id));
  function read(ids) {
    return patch(feed, { read: [...new Set([...ids, ...feed.read])].slice(0, 500) });
  }
  return (
    <section>
      <Bar>
        <h2>{feed.title}</h2>
        <Tools row={feed} spec={spec}>
          <button aria-label="피드 갱신" disabled={news.isFetching} onClick={() => news.refetch()}>
            <RefreshCw />
          </button>
        </Tools>
      </Bar>
      {news.isFetching && <p>새 글을 가져오고 있습니다…</p>}
      {news.error && <p role="alert">{news.error.message}</p>}
      <Bar>
        <button aria-pressed={only} onClick={() => toggle(!only)}>
          읽지 않음 {unread.length}
        </button>
        <button disabled={!unread.length} onClick={() => read(entries.map((e) => e.id))}>
          모두 읽음
        </button>
      </Bar>
      <List items={only ? unread : entries} empty="표시할 글이 없습니다.">
        {(r) => (
          <div className="ws-inline">
            <a
              className="ws-link"
              target="_blank"
              rel="noopener noreferrer"
              href={r.url}
              onClick={() => read([r.id])}
            >
              {r.title}
              <small>{r.date}</small>
            </a>
            <CheckRow
              checked={feed.read.includes(r.id)}
              action={() =>
                feed.read.includes(r.id)
                  ? patch(feed, { read: feed.read.filter((id) => id !== r.id) })
                  : read([r.id])
              }
            >
              {tr("읽음")}
            </CheckRow>
          </div>
        )}
      </List>
    </section>
  );
}
