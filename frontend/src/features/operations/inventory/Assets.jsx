import {ask as askUser} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { useDocument } from "../services/Services";
import { api } from "../../../shared/lib/api";
import { Pick } from "../../dock/panels/Shared";
import { stamp } from "../../dock/panels/logic";
import { newKey } from "../../studio/core";
import { fetchFile } from "../../workspace/transfer/transfer";
const mb = (n) => (n / 1048576).toLocaleString(displayLocale(), { maximumFractionDigits: 4 }) + " MiB";
export function useAssets(owner) {
  const client = useQueryClient(),
    queryKey = ["attachments", owner];
  const q = useQuery({ queryKey, queryFn: () => api("hub/assets"), enabled: !!owner, staleTime: 20000 });
  async function put(id, v) {
    const groups = { ...q.data.groups };
    if (v) groups[id] = v;
    else delete groups[id];
    try {
      client.setQueryData(queryKey, await write("assets", { revision: q.data.revision, groups }, "PUT"));
    } catch (e) {
      await q.refetch();
      throw e;
    }
  }
  return { q, put, rows: Object.entries(q.data?.groups || {}) };
}
export function Attachments({ place }) {
  const h = useCenter(),
    { rows } = useAssets(h?.owner);
  if (!h || h.forge.masked) return null;
  return rows
    .filter(([, g]) => Object.hasOwn(g.places, place))
    .map(([key, g]) => {
      const file = g.places[place] || g.versions.at(-1);
      return (
        <button
          key={key}
          onClick={() =>
            h.perform(async () => {
              const data = await fetchFile(file),
                a = document.createElement("a");
              a.href = URL.createObjectURL(data);
              a.download = g.name;
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            }, "")
          }
        >
          첨부 · {g.name} · {g.places[place] ? "v" + (g.versions.indexOf(file) + 1) : "최신본"}
        </button>
      );
    });
}
function Family({ group, id, put, places, files, free }) {
  const h = useCenter(),
    [place, select] = useState(""),
    [file, choose] = useState("");
  const save = (patch) => h.perform(() => put(id, { ...group, ...patch }));
  function assign(key, value) {
    const next = { ...group.places };
    if (value === "none") delete next[key];
    else next[key] = value || null;
    return save({ places: next });
  }
  return (
    <details className="hz-box">
      <summary>
        {group.name} · {group.versions.length}개 버전 · 연결 {Object.keys(group.places).length}{tr("곳")}
      </summary>
      {group.versions.map((v, i) => (
        <small key={v}>
          v{i + 1} · {files.find((f) => f.id === v)?.name || "파일 없음"}
        </small>
      ))}
      {Object.entries(group.places).map(([k, v]) => (
        <Pick
          key={k}
          label={places.find((p) => p.id === k)?.name || "연결 대상 없음 · " + k}
          set={(value) => assign(k, value)}
          value={v || ""}
          empty="최신본 따라가기"
          items={[
            ...group.versions.map((id, i) => ({ id, name: "v" + (i + 1) + " 유지" })),
            { id: "none", name: "이 위치에서 분리" },
          ]}
        />
      ))}
      <div className="hz-line">
        <Pick
          label="새 첨부 위치"
          value={place}
          set={select}
          items={places.filter((p) => !Object.hasOwn(group.places, p.id))}
          empty="문서나 프로젝트 선택"
        />
        <button
          disabled={!place}
          onClick={async () => {
            if (await assign(place, null)) select("");
          }}
        >
          이 위치에 첨부
        </button>
      </div>
      <div className="hz-line">
        <Pick label="교체할 파일" value={file} set={choose} items={free} empty="계정 파일 선택" />
        <button
          disabled={!file}
          onClick={async () => {
            if (await save({ versions: [...group.versions, file] })) choose("");
          }}
        >
          새 버전으로 교체
        </button>
      </div>
      <small>최신본을 따르는 위치만 바뀝니다. 파일 원본은 보존됩니다.</small>
      <button disabled={!!Object.keys(group.places).length} onClick={() => h.perform(() => put(id, null))}>
        버전 묶음만 해제
      </button>
    </details>
  );
}
export function Assets() {
  const h = useCenter(),
    { rows, put, q } = useAssets(h.owner),
    wiki = useDocument("wiki");
  const account = useQuery({ queryKey: ["account-files", h.owner], queryFn: () => api("hub/forge/files") });
  const files = account.data || [],
    assigned = new Set(rows.flatMap(([, r]) => r.versions));
  const free = files.filter((f) => !assigned.has(f.id) && !f.isolated);
  const [id, pick] = useState("");
  const places = [
    ...wiki.records.map((r) => ({ id: "wiki:" + r.id, name: "위키 · " + r.title })),
    ...(h.extra.projects || []).map((r) => ({ id: "project:" + r.name, name: "프로젝트 · " + r.name })),
  ];
  return (
    <div className="dk-body">
      <small>
        파일 보관함에서 먼저 기기 파일을 계정으로 전송하세요. 한 원본을 여러 위치에 연결할 수 있습니다.
      </small>
      <div className="hz-line">
        <Pick label="첨부 원본" value={id} set={pick} items={free} empty="계정 파일 선택" />
        <button
          disabled={!q.data || !id}
          onClick={() =>
            h.perform(async () => {
              const f = free.find((r) => r.id === id);
              if (f) {
                await put(newKey(), { name: f.name, versions: [id], places: {} });
                pick("");
              }
            })
          }
        >
          원본 등록
        </button>
      </div>
      {rows.map(([id, group]) => (
        <Family key={id} group={group} id={id} put={put} places={places} files={files} free={free} />
      ))}
    </div>
  );
}

export function StoragePanel() {
  const h = useCenter(),
    qc = useQueryClient();
  const q = useQuery({
    queryKey: ["sizes", h.owner],
    queryFn: () => write("assets/usage", {}),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  if (!q.data || q.error)
    return <button onClick={() => q.refetch()}>{q.error ? "검사 다시 시도" : "내 저장소 확인 중…"}</button>;
  const { sizes, days, candidates, limit, wait } = q.data;
  const list = Object.entries(days).sort((a, b) => Number(a[0]) - Number(b[0]));
  const [day, last] = list.at(-1),
    [start, base] = list[0];
  const rate = (last.files - base.files) / (day - start);
  const order = candidates
    .slice()
    .sort(
      (a, b) => Number(!!b.isolated) - Number(!!a.isolated) || (a.unlinked || a.at) - (b.unlinked || b.at),
    );
  async function action(v, remove = false) {
    if (remove && !await askUser(v.name + " 원본을 영구 삭제합니다. 계속할까요?")) return;
    h.perform(async () => {
      if (remove) await write("forge/files/" + v.id, undefined, "DELETE");
      else await write("assets/" + v.id + "/isolate?restore=" + !!v.isolated, {});
      await Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ["account-files", h.owner] })]);
    });
  }
  return (
    <div className="dk-body">
      <div className="hz-line">
        <b>내 저장량 약 {mb(last.total)}</b>
        <button disabled={q.isFetching} onClick={() => q.refetch()}>
          {tr("다시 검사")}
        </button>
      </div>
      <small>논리 크기 기준 · 데이터베이스와 암호화에 필요한 별도 공간은 제외합니다.</small>
      {Object.entries(sizes).map(([name, size]) => (
        <div className="hz-line" key={name}>
          {name} <meter value={size} min={0} max={last.total || 1} />
          {mb(size)}
        </div>
      ))}
      <strong>
        계정 파일 {mb(last.files)} / {mb(limit)}
      </strong>
      {last.files >= limit * 0.8 && (
        <b role="status">파일 한도에 가까워졌습니다. 오래된 미참조 파일부터 확인하세요.</b>
      )}
      <small>
        {day === start
          ? "서로 다른 날에 검사하면 파일 증가량을 계산합니다."
          : rate > 0
            ? "하루 평균 " +
              mb(rate) +
              " 증가 · 현재 속도라면 약 " +
              Math.max(0, Math.ceil((limit - last.files) / rate)) +
              "일 뒤 파일 한도 도달"
            : "관측 기간에 파일 용량이 늘지 않았습니다."}
      </small>
      <details>
        <summary>일별 기록 · {list.length}{tr("일")}</summary>
        {list.reverse().map(([n, v]) => (
          <p key={n}>
            {new Date(n * 86400000).toISOString().slice(0, 10)} UTC · 전체 {mb(v.total)} · 파일 {mb(v.files)}
          </p>
        ))}
      </details>
      <b>미참조 파일 · 최대 {mb(order.reduce((s, v) => (v.in_use ? s : s + v.size), 0))} 확보 가능</b>
      <small>
        문서와 버전, 휴지통과 저장 기록에서 파일 ID를 확인합니다. 격리하면 보관함에서 숨겨지고 7일 뒤 직접
        삭제할 수 있습니다.
      </small>
      {order.map((v) => (
        <div key={v.id} className="hz-box">
          <strong>
            {v.name} · {mb(v.size)}
          </strong>
          <small>
            {v.unlinked ? "마지막 연결 해제 " + stamp(v.unlinked) : "연결 기록 없음 · 업로드 " + stamp(v.at)}
          </small>
          {v.isolated && (
            <small>
              {v.in_use
                ? "다시 참조됨 · 복구 권장"
                : "격리 중 · " + stamp(v.isolated + wait) + " 이후 삭제 가능"}
            </small>
          )}
          <div className="hz-line">
            <button disabled={h.busy} onClick={() => action(v)}>
              {v.isolated ? "격리 해제" : "7일 격리"}
            </button>
            {v.isolated && !v.in_use && v.isolated + wait <= Date.now() / 1000 && (
              <button onClick={() => action(v, true)}>{tr("영구 삭제")}</button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
