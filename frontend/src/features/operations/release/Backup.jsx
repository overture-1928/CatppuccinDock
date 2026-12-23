import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { format } from "../../studio/core";
import { Pick } from "../../dock/panels/Shared";
import { QueryState } from "../../dock/center/Bridge";
export function Rehearsal({ file, pw, set }) {
  const h = useCenter(),
    [report, show] = useState(null);
  const check = async () => {
    show(null);
    await h.perform(async () => {
      if (file.size > 24 * 1024 ** 2) throw Error("24 MiB 이하의 백업을 선택하세요.");
      const r = await write("forge/read/rehearse", { document: JSON.parse(await file.text()), password: pw });
      show(r);
      set("");
    });
  };
  return (
    <div className="fg">
      <button disabled={!file || h.busy} onClick={check}>
        PostgreSQL · 객체 저장소 복구 시험
      </button>
      {report && (
        <div className="fg-record" role="status">
          <b>
            {tr("복원")} {report.restoreSeconds}초 · 준비와 정리 포함 {report.elapsed}{tr("초")}
          </b>
          <span>
            {tr("북마크")} {report.bookmarks} {tr("· 위젯")} {report.widgets} · 앱 {report.apps} · 할 일 {report.tasks} · 제한{" "}
            {report.restricted}
          </span>
          <span>
            이미지 {report.media}개 · 계정 파일 {report.files}{tr("개 · 누락")} {report.missing.length}{tr("개")}
          </span>
          {report.missing.map((v, i) => (
            <small key={i}>{v}</small>
          ))}
          {report.cleaned && <small>시험 데이터베이스와 임시 객체 정리 완료</small>}
        </div>
      )}
    </div>
  );
}
export function saveFile(name, object) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(object)], { type: "application/json" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
function RestoreOne({ path }) {
  const h = useCenter();
  const q = useQuery({
    queryKey: ["copy", h.owner, path],
    queryFn: () => api("hub/" + path + "/items"),
    gcTime: 0,
  });
  const [term, change] = useState(""),
    [key, pick] = useState(""),
    [name, set] = useState(""),
    [files, toggle] = useState(false),
    [category, select] = useState("");
  const item = q.data?.items.find((v) => v.key === key);
  const bookmark = key.startsWith("b-");
  return (
    <div className="fg">
      <QueryState query={q} />
      <input placeholder="북마크 또는 위키 검색" value={term} onChange={(e) => change(e.target.value)} />
      <div style={{ maxHeight: 185, overflow: "auto" }} className="fg">
        {q.data?.items
          .filter((v) => (v.title + " " + v.detail).toLowerCase().includes(term.toLowerCase()))
          .map((v) => (
            <button
              className="fg-record"
              key={v.key}
              aria-pressed={key === v.key}
              onClick={() => {
                pick(v.key);
                toggle(false);
                set(v.title.slice(0, 111) + " 복사본");
              }}
            >
              <b>{v.title}</b>
              <small>{v.detail}</small>
            </button>
          ))}
      </div>
      {item && (
        <>
          <label>
            {tr("사본 이름")}
            <input value={name} maxLength={120} onChange={(e) => set(e.target.value)} />
          </label>
          {bookmark && (
            <Pick
              label="붙여넣을 카테고리"
              empty="선택"
              items={q.data.categories}
              value={category}
              set={select}
            />
          )}
          {item.asset && (
            <label>
              <input type="checkbox" checked={files} onChange={(e) => toggle(e.target.checked)} />
              {bookmark ? "아이콘 함께 복원" : "연결된 첨부 버전까지 함께 복원"}
            </label>
          )}
          <button
            disabled={!name.trim() || (bookmark && !category)}
            onClick={() =>
              h.perform(async () => {
                await write(path + "/copy", { item: key, name, category: bookmark ? category : null, files });
                location.reload();
              })
            }
          >
            현재 자료에 사본 추가
          </button>
        </>
      )}
    </div>
  );
}
function Point({ item }) {
  const h = useCenter(),
    [password, set] = useState(""),
    [copy, open] = useState(false),
    [all, toggle] = useState(false);
  const path = "archive/" + item.id;
  const q = useQuery({
    queryKey: ["archive", h.owner, item.id],
    queryFn: () => api("hub/" + path),
    gcTime: 0,
  });
  const missing = q.data?.filter((r) => r.missing) || [];
  return (
    <div className="hc-card">
      <QueryState query={q} />
      {q.data && (
        <>
          <div className="hc-row">
            <strong>
              필요한 객체 {q.data.length}{tr("개 · 누락")} {missing.length}{tr("개")}
            </strong>
            <button onClick={() => toggle(!all)}>{all ? "목록 접기" : "구성 파일 보기"}</button>
            <button onClick={() => q.refetch()}>{tr("다시 검사")}</button>
          </div>
          <div style={{ maxHeight: 155, overflow: "auto" }}>
            {(all ? q.data : missing).map((v, i) => (
              <div key={i}>
                <small>
                  {v.missing ? "누락 · " : ""}
                  {v.kind} · {v.name} · {Math.ceil(v.size / 1024)} KB
                </small>
              </div>
            ))}
          </div>
          {!missing.length && (
            <>
              <div className="hc-row">
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="내려받을 파일 암호 12자 이상"
                  maxLength={128}
                  value={password}
                  onChange={(e) => set(e.target.value)}
                />
                <button
                  disabled={password.trim().length < 12}
                  onClick={() =>
                    h.perform(async () => {
                      saveFile("dock-recovery.json", await write(path + "/download", { password }));
                      set("");
                    })
                  }
                >
                  암호화 백업 저장
                </button>
              </div>
              <button aria-pressed={copy} onClick={() => open(!copy)}>
                한 항목만 꺼내기
              </button>
              {copy && <RestoreOne path={path} />}
            </>
          )}
        </>
      )}
    </div>
  );
}
export function Incremental() {
  const h = useCenter(),
    [id, pick] = useState(""),
    [days, change] = useState(null),
    [keep, retain] = useState(null);
  const q = useQuery({ queryKey: ["archive", h.owner], queryFn: () => api("hub/archive") });
  const d = q.data;
  if (!d) return <QueryState query={q} />;
  if (!d.enabled) return <small>Compose 복구 서비스를 연결하면 증분 백업을 사용할 수 있습니다.</small>;
  const save = (run) =>
    h.perform(async () => {
      const r = await write("archive", { days: days ?? d.days ?? 0, keep: keep ?? d.keep ?? 5, run }, "PUT");
      await q.refetch();
      if (run) pick(r.id);
    });
  return (
    <div className="fg">
      <b>보조 저장소 · 증분 백업</b>
      <small>
        별도 Garage에 이 계정의 배치, 기록, 이미지와 계정 파일을 암호화해 저장합니다. 복원에는 서버 암호화
        키가 필요합니다. 보관 수를 넘긴 시점은 다음 성공 시 목록에서 빠지고 사용하지 않는 파일은 그다음 백업
        때 정리합니다.
      </small>
      <div className="hc-row">
        <label>
          증분 주기
          <select value={days ?? d.days ?? 0} onChange={(e) => change(+e.target.value)}>
            {[0, 1, 7, 30].map((v) => (
              <option key={v} value={v}>
                {v ? v + "일" : "수동"}
              </option>
            ))}
          </select>
        </label>
        <label>
          복구 시점 수
          <input
            type="number"
            min={1}
            max={30}
            value={keep ?? d.keep ?? 5}
            onChange={(e) => retain(+e.target.value)}
          />
        </label>
        <button onClick={() => save(false)}>증분 예약 저장</button>
        <button onClick={() => save(true)}>지금 증분 백업</button>
      </div>
      {d.next > 0 && <small>다음 백업 · {format(d.next)}</small>}
      {d.error && <small role="alert">{d.error}</small>}
      {d.points?.map((v) => (
        <div key={v.id} className="fg">
          <button aria-expanded={id === v.id} onClick={() => pick(id === v.id ? "" : v.id)}>
            {format(v.at)} · 변경 {v.changed}/{v.count}{tr("개 ·")} {Math.ceil(v.bytes / 1024)} KB 전송
          </button>
          {id === v.id && <Point item={v} />}
        </div>
      ))}
    </div>
  );
}
