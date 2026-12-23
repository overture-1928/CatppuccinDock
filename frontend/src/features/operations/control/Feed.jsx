import { useRemote, QueryState } from "../../dock/center/Bridge";
export const sources = [
  "flux",
  "argocd",
  "harbor",
  "tailscale",
  "cloudflare",
  "otelcollector",
  "opensearch",
  "victorialogs",
];
export function Lines({ rows = [], small = false }) {
  return (
    <div className="wa-stack" style={{ overflow: "auto", maxHeight: small ? 94 : 360 }}>
      {rows.length ? (
        <small>
          {rows.length}건 · 오류 관련 {rows.filter((v) => /error|fail|degraded|fatal/i.test(v)).length}건
        </small>
      ) : (
        <small>표시할 항목 없음</small>
      )}
      {rows.slice(0, small ? 2 : 200).map((v, i) => (
        <div
          style={{ overflowWrap: "anywhere", borderBottom: "1px solid var(--border)", paddingBlock: 5 }}
          key={i}
        >
          {v}
        </div>
      ))}
    </div>
  );
}
export default function Feed({ config, small = false }) {
  const { server, question = "", item = "", minutes = 60 } = config;
  const q = useRemote(server, "inventory_detail", { question, item, minutes }, 60000);
  return (
    <>
      <QueryState query={q} />
      {q.data && <Lines rows={q.data.rows} small={small} />}
    </>
  );
}
