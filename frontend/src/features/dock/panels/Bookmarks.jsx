import {DateField} from "../../../shared/ui/DateField";
import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { ListFilter } from "lucide-react";
import { useCenter } from "../center/useHub";
import { recordBookmarkVisit } from "../../bookmarks/bookmarkActivity";
import { newKey } from "../../studio/core";
import { Sheet, Pick } from "./Shared";
import { allLinks, localStamp, matching, stamp } from "./logic";

export function SmartButton() {
  const h = useCenter();
  if (!h?.desk?.prefs) return null;
  return (
    <button
      className="shelf-manage"
      title={tr("스마트 목록 · 임시 링크 · 리마인더")}
      aria-label={tr("스마트 목록")}
      onClick={() => {
        h.desk.refresh();
        h.desk.show({ mode: "스마트 목록" });
      }}
    >
      <ListFilter size={14} />
    </button>
  );
}
export function BookmarkSheet() {
  const h = useCenter(),
    screen = h.desk.screen;
  if (!screen || !h.desk.prefs) return null;
  return (
    <Sheet title="북마크 모음" close={() => h.desk.show(null)}>
      <Lists initial={screen} />
    </Sheet>
  );
}
const blank = { name: "", tag: "", term: "", state: "all", favorite: false, visits: 0 };
export function Lists({ initial = {} }) {
  const h = useCenter(),
    d = h.desk,
    p = d.prefs;
  const [mode, change] = useState(initial.mode || "스마트 목록"),
    [id, select] = useState(""),
    [edit, set] = useState(blank),
    [link, pick] = useState(initial.link?.id || ""),
    [label, type] = useState(initial.link?.name || "");
  const links = allLinks(h.page),
    patch = (v) => set({ ...edit, ...v }),
    rule = edit;
  const result = matching(rule, links, d.visits, h.statuses);
  const choose = (k) => {
    select(k);
    set(p.groups[k] || blank);
  };
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget,
      fields = Object.fromEntries(new FormData(form));
    if (mode === "임시 링크") {
      if (
        await d.put("links", newKey(), {
          name: fields.name,
          url: fields.url,
          until: Math.floor(Date.now() / 1000) + Number(fields.hours) * 3600,
        })
      )
        form.reset();
    } else if (mode === "리마인더") {
      if (
        await d.put("reminders", newKey(), {
          bookmark: link || null,
          label,
          at: Math.floor(Date.parse(fields.at) / 1000),
        })
      ) {
        pick("");
        type("");
      }
    } else {
      const key = id || newKey();
      if (await d.put("groups", key, edit)) select(key);
    }
  }
  return (
    <div className="dk-body">
      <div className="dk-row">
        {["스마트 목록", "임시 링크", "리마인더"].map((k) => (
          <button key={k} aria-pressed={mode === k} onClick={() => change(k)}>
            {k}
          </button>
        ))}
      </div>
      <form className="dk-body" key={mode} onSubmit={submit}>
        {mode === "스마트 목록" ? (
          <>
            <div className="dk-row">
              <Pick
                label={tr("카테고리")}
                empty="새 스마트 카테고리"
                items={Object.entries(p.groups).map(([id, r]) => ({ id, ...r }))}
                value={id}
                set={choose}
              />
              {id && (
                <button
                  type="button"
                  onClick={async () => {
                    if (await d.put("groups", id, null)) choose("");
                  }}
                >
                  조건 삭제
                </button>
              )}
            </div>
            <details open={!id}>
              <summary>조건 설정</summary>
              <div className="dk-grid">
                <label>
                  {tr("목록 이름")}
                  <input
                    required
                    maxLength={80}
                    value={edit.name}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                </label>
                <label>
                  이름 또는 주소
                  <input
                    maxLength={100}
                    value={edit.term}
                    onChange={(e) => patch({ term: e.target.value })}
                  />
                </label>
                <label>
                  {tr("태그")}
                  <SuggestInput
                    maxLength={80}
                    items={links.flatMap(l=>l.tags || [])}
                    value={edit.tag}
                    onValueChange={next => patch({ tag: next })}
                  />
                </label>
                <label>
                  {tr("최소 방문 횟수")}
                  <input
                    type="number"
                    min="0"
                    max="10000000"
                    value={edit.visits}
                    onChange={(e) => patch({ visits: Number(e.target.value) })}
                  />
                </label>
                <label>
                  {tr("서비스 상태")}
                  <select value={edit.state} onChange={(e) => patch({ state: e.target.value })}>
                    {Object.entries({ all: "전체", up: "온라인", down: "응답 없음", unknown: "미확인" }).map(
                      ([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={edit.favorite}
                    onChange={(e) => patch({ favorite: e.target.checked })}
                  />
                  즐겨찾기만
                </label>
              </div>
              <button disabled={d.saving}>{tr("조건 저장")}</button>
            </details>
            <small>일치하는 북마크 {result.length}{tr("개")}</small>
            <div className="dk-list">
              {result.map((l) => (
                <a
                  key={l.id}
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => recordBookmarkVisit(l.id)}
                >
                  {l.name}{" "}
                  <small>
                    {l.location} · {d.visits[l.id]?.[0] || 0}{tr("회")}
                  </small>
                </a>
              ))}
            </div>
          </>
        ) : mode === "임시 링크" ? (
          <>
            <label>
              {tr("제목")}
              <input name="name" required maxLength={80} />
            </label>
            <label>
              웹 주소
              <input type="url" name="url" placeholder="https://" required maxLength={2048} />
            </label>
            <label>
              보관 기간
              <select name="hours">
                <option value="24">{tr("하루")}</option>
                <option value="1">한 시간</option>
                <option value="168">일주일</option>
                <option value="720">30일</option>
              </select>
            </label>
            <button disabled={d.saving}>임시 링크 추가</button>
            {Object.entries(p.links)
              .filter(([, v]) => v.until * 1000 > Date.now())
              .map(([k, v]) => (
                <div className="dk-row" key={k}>
                  <a href={v.url} target="_blank" rel="noreferrer">
                    {v.name}
                  </a>
                  <small>{stamp(v.until)}까지</small>
                  <button type="button" onClick={() => d.put("links", k, null)}>
                    {tr("삭제")}
                  </button>
                </div>
              ))}
          </>
        ) : (
          <>
            <Pick
              label="연결할 북마크"
              empty="일반 알림"
              items={links}
              value={link}
              set={(k) => {
                pick(k);
                type(links.find((l) => l.id === k)?.name.slice(0, 80) || "");
              }}
            />
            <label>
              알림 내용
              <input value={label} onChange={(e) => type(e.target.value)} required maxLength={80} />
            </label>
            <label>
              알림 시각 · 기기 시간
              <DateField
                type="datetime-local"
                name="at"
                defaultValue={localStamp(Date.now() + 3600000)}
                min={localStamp(Date.now() + 60000)}
                required
              />
            </label>
            <button disabled={d.saving}>{tr("리마인더 예약")}</button>
            {Object.entries(p.reminders)
              .sort((a, b) => a[1].at - b[1].at)
              .map(([k, v]) => (
                <div key={k} className="dk-row">
                  <span>{v.label}</span>
                  <small>{stamp(v.at)}</small>
                  <button type="button" onClick={() => d.put("reminders", k, null)}>
                    {tr("예약 취소")}
                  </button>
                </div>
              ))}
          </>
        )}
      </form>
    </div>
  );
}
