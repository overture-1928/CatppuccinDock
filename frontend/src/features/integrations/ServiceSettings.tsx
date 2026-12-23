import {ask} from "../../shared/core/confirm";
import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js";
import { ConnectionHint, Retry } from "./Diagnosis";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Pencil, Plus, RotateCw, Trash2 } from "lucide-react";
import { request } from "../../shared/core/api";
import { WidgetLink } from "./WidgetLink";
import { connectionLabels } from "../settings/useConnections";
import { ConnectionForm } from "./ConnectionForm";
import { connection, services, type Server } from "./providers";

export default function ServiceSettings({ provider }: { provider: string }) {
  const root = "integrations/" + provider;
  const service=services[provider];
  const { description, icon: Icon } = service;
  const [confirming,setConfirming] = useState(false);
  const [editing, setEditing] = useState<Server | null>();
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ["services", provider],
    queryFn: ({ signal }) => request(root, z.object({ integrations: z.array(connection) }), { signal }),
  });
  const action = useMutation({
    mutationFn: ({ id, remove }: { id: string; remove?: boolean }) =>
      request(root + "/" + id + (remove ? "" : "/refresh"), z.unknown(), {
        method: remove ? "DELETE" : "POST",
      }),
    onSettled: async () => {
      await Promise.all([
        list.refetch(),
        ...["settings-connections", "catalog", "hub-feed", "dock-operations", "observations"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ]);
    },
  });
  function edit(row: Server | null) {
    action.reset();
    setEditing(row);
  }
  const rows=list.data?.integrations ?? [];
  const busy=action.isPending || confirming;
  async function remove(row:Server) {
    if (busy) return;
    setConfirming(true);
    try {
      const impact = await request("hub/workbench/impact/" + row.id, z.array(z.string())).catch(
        () => ["영향 범위를 확인할 수 없습니다."],
      );
      if (await ask("‘"+row.config.name+"’ 연결을 삭제할까요? 위젯은 남고 연결만 해제됩니다.\n"+impact.join(" · "))) {
        action.mutate({id:row.id,remove:true});
      }
    } finally {
      setConfirming(false);
    }
  }
  return (
    <section className="settings-section service-details">
      <div className="settings-card">
        <div className="card-heading service-header">
          <span className="service-mark"><Icon size={23}/></span>
          <div>
            <h2>{tr("내 연결")} · {rows.length}</h2>
            <p className="settings-description">{description}</p>
          </div>
          <button className="primary-button" disabled={busy} onClick={()=>edit(null)}>
            <Plus size={16}/>{tr("연결 추가")}
          </button>
        </div>
        {editing !== undefined && <ConnectionForm modal provider={provider} row={editing ?? undefined}
          cancel={()=>setEditing(undefined)} done={server=>{
            setEditing(undefined);
            if (server.config.enabled) action.mutate({id:server.id});
          }}/>}
        {list.isPending && <p role="status" className="settings-description">{tr("연결을 불러오는 중…")}</p>}
        {list.error && <div role="alert" className="form-error">
          {list.error.message} <button onClick={()=>list.refetch()} className="secondary-button">{tr("다시 시도")}</button>
        </div>}
        {list.data && !rows.length && <div className="service-start">
          <strong>{tr("첫 연결에 필요한 정보")}</strong>
          <span>{tr("서버 주소")}</span>
          {services[provider].statusPage && <span>{tr("상태 페이지 슬러그")}</span>}
          {services[provider].auth==="basic" && <span>{tr("사용자 이름")}</span>}
          {service.auth!=="none" && <span>{service.secret}
            {services[provider].auth==="optional-bearer"&&" "+tr("(선택)")}</span>}
        </div>}
        {rows.map(row=>{
          const checking=action.isPending && action.variables.id===row.id && !action.variables.remove;
          const state=!row.config.enabled?"disabled":row.error?"error":row.checked_at?"ok":"pending";
          return <article className="service-row" key={row.id} data-settings-anchor={"connection-" + row.id}>
            <div>
              <div className="service-name">
                <strong>{row.config.name}</strong>
                <span role="status" data-state={checking?"pending":state}>
                  {tr(checking?"확인 중…":connectionLabels[state])}
                </span>
              </div>
              <p>{row.config.base_url}</p>
              {state==="error" && <>
                <small>{row.error}</small>
                <ConnectionHint kind={row.diagnosis?.kind} provider={provider}/>
              </>}
              {row.checked_at && <small>{tr("마지막 확인")} · {new Date(row.checked_at * 1000).toLocaleString(displayLocale())}</small>}
              {state==="error" && !!row.diagnosis?.last_good && <small>
                {tr("마지막 정상 조회")} · {new Date(row.diagnosis.last_good * 1000).toLocaleString(displayLocale())}
              </small>}
            </div>
            <div className="inline-actions">
              {row.config.enabled && <WidgetLink provider={provider} id={row.id}/>}
              {row.error && row.config.enabled ? (
                <Retry
                  label={row.config.name + " 연결 확인"}
                  busy={action.isPending && action.variables.id === row.id}
                  disabled={busy}
                  retry={() => action.mutate({ id: row.id })}
                  until={list.dataUpdatedAt + (row.diagnosis?.retry_in || 0) * 1000}
                />
              ) : (
                <button
                  className="icon-button"
                  disabled={!row.config.enabled || busy}
                  aria-label={row.config.name + " 연결 확인"}
                  title={tr("연결 확인")}
                  onClick={() => action.mutate({ id: row.id })}
                >
                  <RotateCw size={16} />
                </button>
              )}
              <button
                className="icon-button"
                aria-label={row.config.name + " 수정"}
                title={tr("연결 수정")} disabled={busy}
                onClick={() => edit(row)}
              >
                <Pencil size={16} />
              </button>
              <button
                className="icon-button danger"
                aria-label={row.config.name + " 삭제"}
                title={tr("연결 삭제")}
                disabled={busy}
                onClick={()=>remove(row)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </article>;
        })}
        {action.error &&
          !list.data?.integrations.some(
            (row) => row.id === action.variables?.id && row.error === action.error.message,
          ) && (
            <p role="alert" className="form-error">
              {action.error.message}
            </p>
          )}
      </div>
    </section>
  );
}
