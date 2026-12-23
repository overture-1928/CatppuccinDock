import { useState } from "react";
import { useCenter, write } from "../center/useHub";
import { useDocument } from "../../operations/services/Services";
import { metricsFor, endpoints, useReading } from "../center/Surface";
import { Pick, Sheet } from "../panels/Shared";
import { linksOf } from "../../bookmarks/sites/sites";
import { binding } from "./Pair";

export function Companion({ target, clear }) {
  const h = useCenter(),
    wiki = useDocument("wiki"),
    [command, set] = useState(""),
    [ref, select] = useState("");
  const items = command === "outline" ? wiki.records : linksOf(h.raw).filter((l) => binding(h, l.id).id);
  return (
    <div className="hz-box">
      <Pick
        label="보조 화면에 보낼 정보"
        items={[
          { id: "outline", name: "위키 문서 목차" },
          { id: "metric", name: "북마크 연결 지표" },
        ]}
        value={command}
        set={(v) => {
          set(v);
          select("");
        }}
        empty="이번에만 표시"
      />
      {command && (
        <Pick
          label={command === "outline" ? "목차를 보낼 문서" : "상세 지표를 보낼 북마크"}
          value={ref}
          set={select}
          items={items}
          empty={items.length ? "선택" : "연결된 항목이 없습니다"}
        />
      )}
      <button
        disabled={!ref || h.busy}
        onClick={async () => {
          if (
            await h.perform(
              () => write("studio/devices", { device: h.remoteId, command, target, ref }),
              "선택 기기로 보냈습니다.",
            )
          )
            clear();
        }}
      >
        보조 화면에서 보기
      </button>
    </div>
  );
}
export function CompanionView({ command, close }) {
  return (
    <Sheet title="보조 화면" close={close}>
      {command.action === "outline" ? <Outline id={command.ref} /> : <Metric id={command.ref} />}
    </Sheet>
  );
}
function Outline({ id }) {
  const doc = useDocument("wiki"),
    page = doc.records.find((r) => r.id === id);
  if (!page) return <small>{doc.isPending ? "목차 확인 중…" : "문서를 찾을 수 없습니다."}</small>;
  const headings = page.body.split("\n").filter((l) => /^#{1,6}\s+\S/.test(l));
  return (
    <>
      <strong>{page.title}</strong>
      {headings.map((line, i) => (
        <p key={i} style={{ paddingLeft: (line.indexOf(" ") - 1) * 12 }}>
          {line.slice(line.indexOf(" ") + 1)}
        </p>
      ))}
      {!headings.length && <small>제목 행이 없는 문서입니다.</small>}
    </>
  );
}
function Metric({ id }) {
  const h = useCenter(),
    l = linksOf(h.raw).find((v) => v.id === id),
    b = binding(h, id);
  const source = l && endpoints(h).find((v) => v.id === b.id);
  const result = useReading(source, b.query);
  return (
    <>
      <b>
        {l?.name} · {source?.name || "연결을 찾을 수 없습니다."}
      </b>
      {source && <button onClick={() => result.refetch()}>최신 값 확인</button>}
      {result.error && <small>{result.error.message}</small>}
      {metricsFor(source).map(([key, name, unit]) => {
        const value = result.data?.metrics?.[key];
        return (
          value != null && (
            <div className="hz-line" key={key}>
              {name}{" "}
              <strong>
                {String(value)}
                {unit}
              </strong>
            </div>
          )
        );
      })}
    </>
  );
}
