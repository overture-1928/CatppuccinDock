import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { files } from "../../studio/lab/vault";
import { useApp, uid } from "../../apps/kit";
import { useDocument } from "../../dock/insights/Personal";
import { Multi } from "../../dock/appearance/Customize";
import { Pick } from "../../dock/panels/Shared";
const escapeHtml = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const packUrl = (file) =>
  new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok("data:application/octet-stream;base64," + String(reader.result).split(",")[1]);
    reader.onerror = () => fail(Error("첨부를 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
function download(v) {
  const url = URL.createObjectURL(v.file),
    a = document.createElement("a");
  a.href = url;
  a.download = v.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function Pack() {
  const { owner, rows } = useApp();
  const q = useQuery({ queryKey: ["documents", owner], queryFn: () => files(owner) });
  const contacts = useDocument("contacts"),
    all = q.data || [];
  const [id, pick] = useState(""),
    [numbers, choose] = useState([]),
    [attachments, select] = useState({}),
    [extra, set] = useState({}),
    [status, note] = useState(""),
    [busy, wait] = useState(false);
  const trips = [...new Set(rows.map((r) => r.trip))],
    trip = trips.includes(id) ? id : trips[0];
  const dates = [...new Set(rows.filter((v) => v.trip === trip).map((v) => v.day))].sort();
  const line = (day) =>
    rows.filter((v) => v.trip === trip && v.day === day).sort((a, b) => a.time.localeCompare(b.time));
  const people = contacts.rows.filter((v) => numbers.includes(v.id));
  const docs = all.filter((v) => v.source !== "trip" && v.file);
  const needs = dates.flatMap((day) => {
    const issues = [];
    if (!line(day).every((r) => r.city.trim())) issues.push("주소");
    if (!line(day).some((r) => r.body.trim()) && !extra[day]?.trim()) issues.push("교통편");
    if (!docs.some((v) => attachments[day]?.includes(v.id))) issues.push("예약서");
    return issues.length ? [day + " · " + issues.join(", ")] : [];
  });
  async function make() {
    wait(true);
    note("");
    try {
      let bytes = 0;
      const text = [
        '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\'"><title>' +
          escapeHtml(trip) +
          "</title><style>body{font:16px/1.65 system-ui;max-width:46rem;margin:auto;padding:2rem;color:#cdd6f4;background:#181825}article{padding:1rem;background:#242437;border-radius:1rem;margin:1rem 0}p{white-space:pre-wrap}a,h2{color:#a6e3a1}small{color:#bac2de}</style><body><h1>" +
          escapeHtml(trip) +
          "</h1>",
      ];
      for (const day of dates) {
        text.push("<h2>" + day + "</h2>");
        for (const v of line(day))
          text.push(
            "<article><b>" +
              v.time +
              " · " +
              escapeHtml(v.title) +
              "</b><p>" +
              escapeHtml(v.city) +
              "</p><p>" +
              escapeHtml(v.body) +
              "</p></article>",
          );
        text.push("<p>" + escapeHtml(extra[day] || "") + "</p>");
        for (const v of docs.filter((v) => attachments[day]?.includes(v.id))) {
          bytes += v.file.size;
          if (bytes > 12 * 1024 ** 2) throw Error("첨부는 합계 12MB까지 포함하세요.");
          text.push(
            '<p><a download="' +
              escapeHtml(v.name) +
              '" href="' +
              (await packUrl(v.file)) +
              '">' +
              escapeHtml(v.name) +
              " 내려받기</a></p>",
          );
        }
      }
      text.push(
        "<h2>연락처</h2>",
        ...people.map((v) => "<p>" + [v.title, v.phone, v.email].map(escapeHtml).join(" · ") + "</p>"),
        "</body></html>",
      );
      const name = trip.slice(0, 50).replace(/[^\p{L}\p{N} _-]/gu, "_") + ".html";
      const entry = {
        id: uid(),
        source: "trip",
        name,
        file: new File(text, name, { type: "text/html" }),
        album: "여행 꾸러미",
        at: Date.now(),
      };
      await files(owner, "put", entry);
      await q.refetch();
      download(entry);
      note("기기 보관함에 저장했습니다. 내려받은 HTML을 오프라인에서 열 수 있습니다.");
    } catch (e) {
      note(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="hz-box">
      {dates.length > 0 && (
        <>
          <Pick
            label="묶을 여행"
            value={trip}
            set={(v) => {
              pick(v);
              select({});
              set({});
              choose([]);
            }}
            items={trips.map((name) => ({ id: name, name }))}
          />
          <details>
            <summary>필수 연락처 · {people.length}{tr("명")}</summary>
            <Multi
              items={contacts.rows.map((v) => ({ id: v.id, name: v.title }))}
              value={numbers}
              set={choose}
            />
          </details>
          {dates.map((day) => (
            <details key={day}>
              <summary>
                {day} · {line(day).length}개 일정
              </summary>
              {line(day).map((v) => (
                <p key={v.id}>
                  {v.time} · {v.title} · {v.city}
                </p>
              ))}
              <textarea
                placeholder="교통편과 상세 주소"
                value={extra[day] || ""}
                onChange={(e) => set({ ...extra, [day]: e.target.value })}
              />
              <small>기기에 저장한 예약서</small>
              <Multi
                items={docs}
                value={attachments[day] || []}
                set={(ids) => select({ ...attachments, [day]: ids })}
              />
            </details>
          ))}
          <b>출발 전 확인</b>
          {needs.map((v) => (
            <small key={v}>{v} {tr("확인 필요")}</small>
          ))}
          {!people.some((v) => v.phone || v.email) && (
            <small>전화번호나 이메일이 있는 연락처를 선택하세요.</small>
          )}
          <small>
            내려받은 파일에는 선택한 연락처와 첨부가 포함됩니다. 기기 보관함을 정리한 뒤에도 다운로드 사본은
            따로 남습니다.
          </small>
          <button disabled={busy || q.isPending} onClick={make}>
            여행 꾸러미 저장과 내려받기
          </button>
        </>
      )}
      {all
        .filter((v) => v.source === "trip")
        .map((v) => (
          <div key={v.id} className="hz-line">
            <button onClick={() => download(v)}>{v.name} 다시 받기</button>
            <button
              onClick={async () => {
                if (await askUser("이 기기의 여행 꾸러미를 지울까요?")) {
                  await files(owner, "delete", v);
                  await q.refetch();
                }
              }}
            >
              기기 사본 정리
            </button>
          </div>
        ))}
      <small role="status">{status || q.error?.message}</small>
    </div>
  );
}
export function TravelKit() {
  const [open, show] = useState(false);
  return (
    <details className="hz-plan" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>여행용 오프라인 꾸러미</summary>
      {open && <Pack />}
    </details>
  );
}
