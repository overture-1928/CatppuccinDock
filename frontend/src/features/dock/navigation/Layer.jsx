import BookmarkBatch from "../../bookmarks/BookmarkBatch";
import {tr} from "../../../shared/lib/locale.js";
import {Branches} from "../../operations/release/Branch"
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useCenter } from "../center/useHub";
import { Pick, Sheet } from "../panels/Shared";
import { Editor, Visit } from "../../bookmarks/sites/Sites";
import { linksOf } from "../../bookmarks/sites/sites";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { recorded, origin } from "../../bookmarks/tools/History";
import { newKey } from "../../studio/core";
import { appendRecord } from "../../workspace/knowledge/Assistant";

function refresh(client, owner, app) {
  for (const key of ["workspace", "orbit", "reading", "today", "account-files"])
    client.invalidateQueries({
      queryKey: [key, owner, ...(["workspace", "orbit"].includes(key) ? [app] : [])],
    });
}
function Basket() {
  const h = useCenter(),
    t = h.desk.tray,
    client = useQueryClient();
  const [app, choose] = useState("wiki"),
    [title, name] = useState(t.basket[0]?.title?.slice(0, 150) || ""),
    [group, pick] = useState("독"),
    [status, show] = useState(""),
    [busy, wait] = useState(false);
  async function save() {
    wait(true);
    try {
      if (app === "wiki") {
        const wiki = await api("workspace/wiki");
        if (wiki.records.some((r) => r.title === title.trim()))
          throw Error("사용 중인 위키 제목입니다. 제목을 바꿔 주세요.");
      }
      if (t.basket.some((r) => r.file?.size > 8 * 1024 * 1024))
        throw Error("8 MiB를 넘는 파일을 빼고 다시 시도하세요.");
      if (
        t.basket.reduce(
          (n, r) =>
            n + r.title.length + (r.body?.length || 0) + (r.url?.length || 0) + (r.file ? 256 : 0) + 4,
          0,
        ) > 50000
      )
        throw Error("한 번에 저장할 본문을 5만 자 이내로 줄여 주세요.");
      const lines = [];
      for (const [i, row] of t.basket.entries()) {
        show(i + 1 + " / " + t.basket.length + " · " + row.title);
        if (row.file && !row.remote) {
          const query = new URLSearchParams({ name: row.title.slice(0, 80), album: group.trim() });
          const file = await api("hub/forge/files?" + query, {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: row.file,
          });
          row.remote = file.id;
          client.invalidateQueries({ queryKey: ["account-files", h.owner] });
        }
        lines.push(
          [
            ...new Set([
              row.title,
              row.body,
              row.remote ? appUrl("api/hub/forge/files/" + encodeURIComponent(row.remote)) : row.url,
            ]),
          ]
            .filter(Boolean)
            .join("\n"),
        );
      }
      const body = lines.join("\n\n");
      await appendRecord(app, {
        title: title.trim(),
        body,
        ...(app === "wiki" ? { section: group.trim() } : { project: group.trim(), stage: "대기" }),
      });
      refresh(client, h.owner, app);
      const read = t.basket.map((v) => v.read).filter(Boolean);
      t.clear();
      if (read.length) {
        const once = { ...h.desk.prefs.utility.once };
        for (const id of read) if (once[id]) once[id] = { ...once[id], state: "note" };
        await h.desk.configure({ once });
      }
    } catch (e) {
      show(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet
      title="드래그 보관함"
      close={() => {
        if (!busy) t.close();
      }}
    >
      <div className="hz-scroll">
        {t.basket.map((r, i) => (
          <div className="hz-line" key={i}>
            <span>
              {r.title}
              <small>
                {r.file
                  ? r.remote
                    ? " · 내 파일에 저장됨"
                    : " · " + (r.file.size / 1024).toFixed(1) + " KiB"
                  : r.url}
              </small>
            </span>
            <button
              disabled={busy}
              aria-label={r.title + " 빼기"}
              onClick={() => (t.basket.length === 1 ? t.clear() : t.remove(r))}
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
      <small>
        이 화면에서 모은 자료는 새로고침하면 비워집니다. 저장할 때 첨부 파일은 내 계정에 올리고 다운로드
        주소를 본문에 넣습니다. 파일당 8 MiB까지 가능합니다.
      </small>
      <Pick
        label="보낼 앱"
        items={[
          { id: "wiki", name: "위키 메모" },
          { id: "kanban", name: "칸반 프로젝트" },
        ]}
        value={app}
        set={choose}
      />
      <label>
        {tr("제목")}
        <input value={title} maxLength={180} onChange={(e) => name(e.target.value)} />
      </label>
      <label>
        {app === "wiki" ? "분류" : "프로젝트"}
        <input value={group} maxLength={80} onChange={(e) => pick(e.target.value)} />
      </label>
      <button className="hz-accent" disabled={busy || !title.trim() || !group.trim()} onClick={save}>
        {app === "wiki" ? "메모로 저장" : "대기 카드로 저장"}
      </button>
      <output>{status}</output>
    </Sheet>
  );
}
function WidgetBatch({ kind }) {
  const h = useCenter(),
    d = h.desk,
    t = d.tray,
    rows = (h.board.dashboard.data?.widgets || []).filter((w) => t.widgets.includes(w.id));
  const servers = [...new Set(rows.map(origin).filter(Boolean))],
    [label, edit] = useState("비교 기준");
  const samples = rows.map((w) => recorded(h, w).at(-1)),
    fields = [...new Set(samples.flatMap((s) => Object.keys(s?.[1] || {})))];
  async function save() {
    const marks = { ...d.prefs.marks },
      at = Math.floor(Date.now() / 1000);
    for (const server of servers) marks[newKey()] = { server, at, kind: "기타", label: label.trim() };
    if (await d.save({ marks })) t.select([]);
  }
  return (
    <Sheet title={kind === "compare" ? "위젯 비교" : "기준 설정"} close={t.close}>
      <div className="hz-scroll">
        <table>
          <thead>
            <tr>
              <th>{tr("지표")}</th>
              {rows.map((r, i) => (
                <th key={r.id}>
                  {r.title || h.board.catalog.data?.[r.widget_type]?.name}
                  <br />
                  <small>
                    {samples[i] ? new Date(samples[i][0] * 1000).toLocaleTimeString() : "기록 없음"}
                  </small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fields.map((k) => (
              <tr key={k}>
                <td>{k}</td>
                {samples.map((s, i) => (
                  <td key={i}>{s?.[1]?.[k] ?? "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!fields.length && <small>저장된 지표가 없는 위젯입니다. 연결된 위젯을 선택해 주세요.</small>}
      {kind === "mark" && (
        <>
          <label>
            기준 이름
            <input maxLength={80} value={label} onChange={(e) => edit(e.target.value)} />
          </label>
          <button disabled={!servers.length || d.saving || !label.trim()} onClick={save}>
            연결된 서버 {servers.length}개에 현재 시각 기록
          </button>
        </>
      )}
    </Sheet>
  );
}
function Jobs() {
  const h = useCenter(),
    t = h.desk.tray,
    m = h.forge.media;
  function go(job) {
    t.close();
    if (job.target?.app) return h.openTool(job.target.app);
    if (job.target?.file || (!job.upload && job.status === "완료"))
      h.desk.setBook({ id: job.target?.file || job.id });
    h.forge.setJump({ panel: "자료", section: "파일 · 사진 앨범 · 전자책 · OCR" });
    h.setPanel("자료");
  }
  return (
    <Sheet title={tr("진행 중인 작업")} close={t.close}>
      {[...t.jobs, ...m.queue].map((j) => (
        <div className="hz-box" key={j.id}>
          <div className="hz-line">
            <span>{j.name}</span>
            <button disabled={!["오류", "완료"].includes(j.status)} onClick={() => go(j)}>
              {j.status === "완료" ? "완료 · 결과 보기" : j.status}
            </button>
          </div>
          {(j.error || j.detail) && <small>{j.error || j.detail}</small>}
        </div>
      ))}
      <button
        onClick={() => {
          m.update((old) => old.filter((row) => row.status !== "완료"));
          t.clearJobs();
          t.close();
        }}
      >
        완료 기록 정리
      </button>
    </Sheet>
  );
}
import {LinkedSheet} from "../../bookmarks/sites/Linked"
export default function Layer() {
  const h = useCenter(),
    t = h.desk.tray,
    { kind, id, row } = t.layer;
  if (kind === "linked") return <LinkedSheet {...t.layer} close={t.close}/>
  if (kind === "branches") return <Branches/>
  if (kind === "jobs") return <Jobs />;
  if (kind === "visit") return <Visit row={row} close={t.close} />;
  if (kind === "basket") return <Basket />;
  if (["mark", "compare"].includes(kind)) return <WidgetBatch kind={kind} />;
  const links = linksOf(h.raw),
    link = links.find((v) => v.id === id);
  if (kind === "site")
    return (
      <Sheet title={tr("사이트 바로가기")} close={t.close}>
        {link ? <Editor link={link} close={t.close} /> : <small>삭제된 북마크입니다.</small>}
      </Sheet>
    );
  return <BookmarkBatch kind={kind} links={links} />;
}
