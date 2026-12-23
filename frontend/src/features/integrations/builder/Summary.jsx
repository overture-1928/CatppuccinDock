import { useQuery } from "@tanstack/react-query";
import { write } from "../../dock/center/useHub";
import {useState} from "react"
import Feed from "../../operations/control/Feed";
import {Documents} from "../../operations/control/Space";
import { go } from "./deck";
function ServiceLogs({server,term}){
 const [open,set]=useState(false)
 return open?<Feed config={{server,question:term}}/>:<button onClick={()=>set(true)}>{term} 관련 로그 조회</button>
}
function Change({ id, h }) {
  const q = useQuery({
    queryKey: ["un-preview", h.owner, id],
    queryFn: () => write("pages/" + id + "/compare", {}),
    retry: false,
    staleTime: 60000,
  });
  return (
    <small>
      {q.isError
        ? "페이지를 보관한 후 변경 여부를 확인할 수 있습니다."
        : q.data
          ? q.data.changed
            ? "변경됨 · " +
              (q.data.lines.find((l) => l.startsWith("+") && !l.startsWith("+++")) || "내용 삭제").slice(
                0,
                70,
              )
            : "보관한 내용과 동일"
          : "변경 확인 중…"}
    </small>
  );
}
export default function Summary({ h, id, compact, close }) {
  const p = h.linkup.data?.profiles.find((v) => v.link === id);
  if (!p) return null;
  const services = h.services.filter((s) => p.servers.includes(s.id));
  const devices = (h.extra.assets || []).filter((s) => p.assets.includes(s.id));
  const widgets = (h.board.dashboard.data?.widgets || []).filter((w) => p.widgets.includes(w.id));
  return (
    <div className="un-summary">
      <strong>{[p.name, p.cluster].filter(Boolean).join(" · ")}</strong>
      {services.slice(0, compact ? 2 : 32).map((s) => {
        const v =
          s.name +
          " · " +
          (s.error
            ? "연결 오류"
            : Object.entries(s.metrics || {})
                .slice(0, 2)
                .map(([k, v]) => k + " " + v)
                .join(" · ") || s.provider);
        return compact ? (
          <small key={s.id}>{v}</small>
        ) : (
          <button
            key={s.id}
            onClick={() => {
              close();
              h.setPanel("상태", s.id);
            }}
          >
            {v}
          </button>
        );
      })}
      {devices.length > 0 && <small>{devices.map((v) => v.name).join(" · ")}</small>}
      {p.preview && h.extra.captures !== false && compact && <Change h={h} id={id} />}
      {!compact && (
        <>
          {p.note && <small>{p.note}</small>}
          {h.monitors.filter(m=>m.links?.includes(id)).map(m=><small key={m.id}>상태 · {m.state}</small>)}
          {h.events.filter(e=>[p.name,...services.map(s=>s.name)].some(k=>e.message.toLowerCase().includes(k.toLowerCase()))).slice(0,6).map(e=><small key={e.id}>{new Date(e.at*1000).toLocaleString()} · {e.message}</small>)}
          {services.filter(s=>["victorialogs","opensearch"].includes(s.provider)).map(s=><details key={s.id}><summary>{s.name} · 로그</summary><ServiceLogs server={s.id} term={p.name}/></details>)}
          <Documents term={p.name}/>
          {widgets.length > 0 && (
            <button
              onClick={() => {
                close();
                h.deck.change({ server: "", cluster: "", profile: p.id });
                h.switchSurface("widgets");
              }}
            >
              위젯 · {widgets.map((w) => w.title || w.widget_type).join(" · ")}
            </button>
          )}
          <button
            onClick={() => {
              close();
              h.chooseServer(p.primary || p.servers[0] || "");
              go(h, "운영", "실시간 인프라 토폴로지");
            }}
          >
            연관 서비스 보기
          </button>
        </>
      )}
    </div>
  );
}
