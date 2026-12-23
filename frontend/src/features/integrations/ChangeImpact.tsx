import {tr} from "../../shared/lib/locale.js";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { request } from "../../shared/core/api";

export function ChangeImpact({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["impact-preview", id],
    queryFn: ({ signal }) =>
      request("hub/workbench/impact/" + encodeURIComponent(id), z.array(z.string()), { signal }),
    retry: false,
    gcTime: 0,
  });
  if(q.isPending)return <small>연결된 위젯과 자동화를 확인하고 있습니다.</small>;
  if(q.isError)return <button type="button" onClick={()=>q.refetch()}>영향 범위 다시 확인</button>;
  if(!q.data?.length)return <small>연결된 설정이 없습니다.</small>;
  return (
    <details className="pu-card">
      <summary>변경 전 확인 · 연결된 항목 {q.data.length}{tr("개")}</summary>
      {q.data.map((v, i) => (
        <small key={i}>{v}</small>
      ))}
    </details>
  );
}
