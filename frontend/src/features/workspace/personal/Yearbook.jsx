import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { files } from "../../studio/lab/vault";
import { appUrl } from "../../../shared/lib/navigation";
import { stored } from "../../../shared/core/storage";
import { dayAt } from "../../../shared/lib/planner";
import { useDocument } from "../../dock/insights/Personal";
import { Pick } from "../../dock/panels/Shared";
const monthNames = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
function read(key) {
  try {
    return JSON.parse(stored(key) || "null");
  } catch {
    return null;
  }
}
const href = (app, id) => appUrl("?" + new URLSearchParams({ app, record: id }));
const internal = (kind, id) => appUrl("#" + new URLSearchParams({ ["book-" + kind]: id }));
function useRecords() {
  const h = useCenter(),
    zone = h.page.clock.timezone || "Asia/Seoul";
  const photos = useQuery({ queryKey: ["documents", h.owner], queryFn: () => files(h.owner) });
  const books = useDocument("library"),
    sessions = useDocument("time"),
    journal = useDocument("journal");
  const byDate = (t) => (Number.isFinite(t) && Math.abs(t) < 8.64e15 ? dayAt(t, zone) : "");
  const recent = read("dock:music:recent:" + h.owner),
    listens = read("dock:listens:" + h.owner);
  const list = [
    ...(h.extra.projects || []).map((v) => ({
      id: "proj:" + v.name,
      kind: "프로젝트",
      title: v.name,
      url: internal("project", v.name),
    })),
    ...sessions.rows.map((v) => ({
      id: "time:" + v.id,
      kind: "프로젝트",
      title: [v.project, v.title].filter(Boolean).join(" · "),
      date: v.day,
      url: href("time", v.id),
    })),
    ...(photos.data || [])
      .filter((v) => v.file && /\.(png|jpe?g|webp)$/i.test(v.name))
      .map((v) => ({
        id: "file:" + v.id,
        kind: "사진",
        file: v.file,
        title: v.name,
        date: v.capture?.at || byDate(v.file.lastModified || v.at),
        url: internal("photo", v.id),
      })),
    ...books.rows.map((v) => ({
      id: "book:" + v.id,
      kind: "독서",
      title: v.title,
      detail: [v.author, v.page >= v.total ? "완독" : v.page + "쪽"].filter(Boolean).join(" · "),
      url: href("library", v.id),
    })),
    ...(Array.isArray(recent) ? recent : [])
      .filter((v) => typeof v?.title === "string" && typeof v.id === "string")
      .map((v) => ({
        id: "song:" + v.id,
        kind: "음악",
        title: v.title,
        date: byDate(listens?.[v.id]?.at),
        detail: v.artist || "",
        url: /^[a-zA-Z0-9_-]{11}$/.test(v.id)
          ? "https://www.youtube.com/watch?v=" + v.id
          : href("music", v.id),
      })),
    ...journal.rows.map((v) => ({
      id: "diary:" + v.id,
      kind: "일기",
      title: v.title,
      date: v.day,
      url: href("journal", v.id),
    })),
  ];
  return {
    list,
    today: dayAt(Date.now(), zone),
    error: photos.error?.message || books.message || sessions.message || journal.message,
  };
}
async function photo(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const s = Math.min(1, 1100 / Math.max(bitmap.width, bitmap.height)),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * s));
    canvas.height = Math.max(1, Math.round(bitmap.height * s));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    bitmap.close();
  }
}
function book(year, rows, privateCopy) {
  const doc = document.implementation.createHTMLDocument(year + " · 기록 결산집");
  const add = (parent, tag, value = "") => {
    const el = doc.createElement(tag);
    el.textContent = value;
    parent.append(el);
    return el;
  };
  add(doc.head, "meta").setAttribute("charset", "utf-8");
  const csp = add(doc.head, "meta");
  csp.httpEquiv = "Content-Security-Policy";
  csp.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'";
  add(
    doc.head,
    "style",
    `
 body{margin:auto;color:#333449;background:#faf9f6;max-width:720px;font:16px/1.65 system-ui;padding:6vw}
 header{color:#746091;border-bottom:2px solid;padding-bottom:15px}h1{margin:0;font-size:48px;letter-spacing:-2px}
 h2{color:#477369;font-size:32px}h3{margin:.4em 0}article{break-inside:avoid;overflow-wrap:anywhere;border-top:1px solid #cbc7dd;padding:24px 0}
 img{display:block;border-radius:8px;max-width:100%;max-height:48vh;margin:16px auto}p{white-space:pre-wrap}small,a{color:#705f8b}section+section{break-before:page}
 @media print{body{padding:0;background:white}}@page{margin:18mm}`,
  );
  const cover = add(doc.body, "header");
  add(cover, "small", privateCopy ? "개인판 · 원문 링크 포함" : "공개판");
  add(cover, "h1", year + "년의 기록");
  for (const month of monthNames) {
    const items = rows.filter((r) => r.month === month);
    if (!items.length) continue;
    const page = add(doc.body, "section");
    add(page, "h2", Number(month) + "월");
    for (const row of items) {
      const entry = add(page, "article");
      add(entry, "small", row.kind);
      add(entry, "h3", row.name);
      if (row.image) add(entry, "img").src = row.image;
      if (row.caption) add(entry, "p", row.caption);
      if (privateCopy) {
        const link = add(entry, "a", "원문 열기 ↗");
        link.href = row.url;
        link.rel = "noreferrer noopener";
      }
    }
  }
  return new Blob(["<!doctype html>", doc.documentElement.outerHTML], { type: "text/html;charset=utf-8" });
}
export function Yearbook() {
  const { list, today, error } = useRecords(),
    [year, yearOf] = useState(today.slice(0, 4)),
    [selected, choose] = useState([]),
    [category, filter] = useState(""),
    [term, type] = useState(""),
    [busy, lock] = useState(false),
    [msg, say] = useState("");
  const picked = new Set(selected.map((v) => v.id));
  const available = list.filter(
    (v) =>
      (!v.date || v.date.startsWith(year + "-")) &&
      (!category || v.kind === category) &&
      !picked.has(v.id) &&
      v.title.toLowerCase().includes(term.toLowerCase()),
  );
  const rows = selected.slice().sort((a, b) => a.month.localeCompare(b.month));
  function change(v, patch) {
    choose((old) => old.map((r) => (r.id === v.id ? { ...r, ...patch } : r)));
  }
  async function add(v) {
    lock(true);
    say("");
    try {
      const image = v.file ? await photo(v.file) : "";
      choose((prev) => [
        ...prev,
        {
          id: v.id,
          month: v.date?.slice(5, 7) || "",
          kind: v.kind,
          name: v.file ? "사진" : v.title,
          caption: "",
          url: v.url,
          image,
        },
      ]);
    } catch {
      say("사진을 읽을 수 없습니다. 파일을 확인하세요.");
    } finally {
      lock(false);
    }
  }
  function download(personal) {
    const a = document.createElement("a");
    const url = URL.createObjectURL(book(year, rows, personal));
    a.href = url;
    a.download = year + (personal ? "-personal" : "-public") + ".html";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const disabled = busy || !rows.length || rows.some((v) => !v.name.trim() || !v.month);
  const months = monthNames.map((id) => ({ id, name: Number(id) + "월" }));
  return (
    <div className="dk-body">
      <small>
        이 기기의 사진과 최근 재생, 계정의 프로젝트·작업 시간·책·일기에서 고릅니다. 날짜가 없는 항목은 수록할
        월을 지정하세요. 재생 시점은 마지막 기록 기준입니다.
      </small>
      <div className="hz-line">
        <Pick
          label={tr("결산 연도")}
          items={[
            ...new Set(
              [today, ...list.map((v) => v.date)]
                .filter(Boolean)
                .map((s) => s.slice(0, 4))
                .concat(Array.from({ length: 20 }, (_, i) => String(Number(today.slice(0, 4)) - i))),
            ),
          ]
            .sort()
            .reverse()
            .map((id) => ({ id, name: id }))}
          value={year}
          set={async (v) => {
            if (!selected.length || await askUser("현재 편집 목록을 비우고 연도를 바꿀까요?")) {
              yearOf(v);
              choose([]);
            }
          }}
        />
        <Pick
          label={tr("기록 분류")}
          items={["프로젝트", "사진", "독서", "음악", "일기"].map((id) => ({ id, name: id }))}
          value={category}
          set={filter}
          empty="전체"
        />
      </div>
      <input placeholder={tr("결산에 담을 기록 검색")} value={term} onChange={(e) => type(e.target.value)} />
      <small role="status">{msg || error || "선택 가능 " + available.length + "건 · 최대 60건"}</small>
      <div className="fg" style={{ maxHeight: 210, overflow: "auto" }}>
        {available.map((v) => (
          <button key={v.id} disabled={busy || selected.length >= 60} onClick={() => add(v)}>
            {v.kind} · {v.title} {v.date?.slice(0, 10) || v.detail} ＋
          </button>
        ))}
      </div>
      {!!rows.length && (
        <>
          <b>공개판 미리보기 · {rows.length}{tr("건")}</b>
          <small>
            공개판에는 연도와 월, 분류, 아래 제목·설명과 사진만 포함합니다. 사진은 위치 정보를 제거해 다시
            인코딩합니다. 사진 속 글자와 직접 작성한 내용은 확인하세요. 편집 목록은 창을 닫으면 초기화됩니다.
          </small>
          {rows.map((v) => (
            <section key={v.id} className="hz-box">
              <strong>{v.kind}</strong>
              <Pick
                items={months}
                label={tr("수록 월")}
                value={v.month}
                empty="월 선택"
                set={(month) => change(v, { month })}
              />
              <input
                aria-label={tr("수록 제목")}
                maxLength={240}
                value={v.name}
                onChange={(e) => change(v, { name: e.target.value })}
              />
              {v.image && (
                <img
                  style={{ maxHeight: 190, maxWidth: "100%", objectFit: "contain" }}
                  src={v.image}
                  alt="수록 사진"
                />
              )}
              <textarea
                aria-label={tr("수록 설명")}
                maxLength={1000}
                value={v.caption}
                onChange={(e) => change(v, { caption: e.target.value })}
              />
              <button onClick={() => choose(selected.filter((r) => r.id !== v.id))}>{tr("수록 제외")}</button>
            </section>
          ))}
          <small>
            HTML 파일로 저장합니다. 브라우저 인쇄로 PDF를 만들 수 있습니다. 개인판의 원문은 기존 계정이나 해당
            기기가 필요합니다.
          </small>
          <div className="hz-line">
            <button disabled={disabled} onClick={() => download(true)}>
              {tr("개인판 저장 · 원문 링크 포함")}
            </button>
            <button disabled={disabled} onClick={() => download(false)}>
              {tr("공개판 저장")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
