import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { z } from "zod";
import { request } from "../../shared/core/api";
import { bookmarkStatuses, type Bookmark, type StartPage } from "../../shared/core/portal";
import { byAttention, serviceState } from "../../shared/lib/serviceHealth.js";
import type { Status } from "../../shared/ui/ServiceStatus";

const taskSchema = z.object({id:z.string(), name:z.string(), done:z.boolean(), due:z.string().nullable().default(null), important:z.boolean().default(false)});
export type Task = z.infer<typeof taskSchema>;
const todaySchema = z.object({
  tasks: z.array(taskSchema), undo_id:z.string().optional(), imported:z.number().optional(),
  later_saved_at:z.record(z.string(), z.number()).optional(),
  saved: z.array(z.string()), later_revision:z.string().optional(), read_undo_id:z.string().optional(), read_count:z.number().optional(),
});
export type Section = "all" | "tasks" | "later" | "issues";
export type TaskDraft = {name:string; due:string; important:boolean; estimate?:{kind:string; planned:number}};
type Modal = { type:"task"; name:string; due?:string; task?:Task; draft?:TaskDraft } | { type:"service"; id:string };
type Change = { method:"POST" | "PUT" | "DELETE"; path:string; body?:unknown };

export function useToday(owner: string, enabled: boolean, monitoring: boolean, active: boolean,
  page: StartPage, statuses: Record<string, Status>, select: () => void) {
  const [section, setSection] = useState<Section>("all");
  const [readingOrder, sortReading] = useState("recent");
  const [agendaView,setAgendaView] = useState("목록");
  const [selectedDate, selectDate] = useState("");
  useEffect(() => { if (!active) setSection("all"); }, [active]);
  const [undoId, setUndoId] = useState("");
  const [imported, setImported] = useState(0);
  const [readUndo, rememberRead] = useState<{id:string;count:number}>();
  const [draft, rememberDraft] = useState<TaskDraft>();
  const [taskOptions, setTaskOptions] = useState({scope:"",query:"",status:"all",sort:"priority"});
  function resetTasks(scope = "") {
    setTaskOptions(old=>({...old,scope,query:"",status:"all"}));
  }
  const [modal, setModal] = useState<Modal>();
  const client = useQueryClient();
  const queryKey = ["today", owner];
  const today = useQuery({
    queryKey, enabled, queryFn: ({signal}) => request("today?reading_version=true", todaySchema, {signal}),
    refetchOnWindowFocus:true, refetchInterval:active ? 30000 : false,
  });
  // This endpoint reads cached statuses only. Visible rows use the existing visibility observer.
  const checks = useQuery({
    queryKey:["reading", owner, "monitoring", "status"], enabled:enabled && monitoring,
    queryFn:({signal}) => request("bookmark-status", bookmarkStatuses, {signal}), refetchInterval:60000,
  });
  const write = useMutation({
    mutationFn:({method,path,body}:Change) => request("today/" + path, todaySchema, {method,body:JSON.stringify(body)}),
    onSuccess:async result => {
      void client.invalidateQueries({queryKey:["desk",owner]});
      void client.invalidateQueries({queryKey:["timeplan",owner]});
      await client.cancelQueries({queryKey});
      client.setQueryData(queryKey, result);
      if (!result.later_revision) await client.invalidateQueries({queryKey});
      if (result.read_undo_id) {
        rememberRead({id:result.read_undo_id,count:result.read_count??1});
        restoreRead.reset();
      }
      if (result.undo_id) { setUndoId(result.undo_id); setImported(result.imported ?? 0); restore.reset(); }
    },
    onError:() => client.invalidateQueries({queryKey}),
  });
  const restore = useMutation({
    mutationFn: () => request("trash/"+undoId+"/restore", z.object({ok:z.boolean()}), {method:"POST"}),
    onSuccess: async () => {
      void client.invalidateQueries({queryKey:["desk",owner]});
      setUndoId("");
      setImported(0);
      await client.invalidateQueries({queryKey});
    },
  });
  const restoreRead = useMutation({
    mutationFn: (id:string) => request("trash/"+id+"/restore", z.object({ok:z.boolean()}), {method:"POST"}),
    onSuccess: async (_,id) => {
      rememberRead(old=>old?.id===id ? undefined : old);
      await client.invalidateQueries({queryKey});
    },
  });
  const tasks = today.data?.tasks ?? [];
  const saved = today.data?.saved ?? [];
  const locations = new Map<string, string>();
  const byId = new Map<string, Bookmark>();
  if (enabled) for (const tab of page.tabs) for (const group of tab.categories) {
    locations.set(group.id, tab.name+" / "+group.name);
    for (const link of group.links) byId.set(link.id, link);
  }
  const later = saved.flatMap(id => byId.get(id) ?? []);
  const services = Object.entries(monitoring ? checks.data ?? {} : {}).flatMap(([id, cached]) => {
    const link = byId.get(id);
    const fresh = statuses[id];
    const status = fresh && (fresh.checked_at ?? 0) >= (cached.checked_at ?? 0) ? fresh : cached;
    return link ? [{link, location:locations.get(link.category_id) ?? "", ...status}] : [];
  }).sort(byAttention);
  const issues = services.filter(s => ["down","slow"].includes(serviceState(s)));
  function open(next: Section = "all", scope = "") {
    if (next==="tasks") resetTasks(scope);
    setSection(next);
    setModal(undefined);
    select();
  }
  function add(name = "", due = "") {
    write.reset();
    setModal({type:"task",name,due});
  }
  function restoreDraft() {
    if (draft) {
      write.reset();
      setModal({type:"task",name:draft.name,due:draft.due,draft});
    }
  }
  async function saveLaterMany(ids: string[]) {
    const revision = today.data?.later_revision;
    if (!revision || !ids.length || write.isPending) return false;
    try {
      await write.mutateAsync({method:"POST",path:"later/save",body:{ids,revision}});
      return true;
    } catch {
      // The caller keeps the current selection and displays the mutation error.
      return false;
    }
  }
  function readingChange(id: string): Change {
    return {method:saved.includes(id) ? "DELETE" : "PUT", path:"later/" + encodeURIComponent(id) + "?reading_version=true"};
  }
  function toggleSaved(id: string) {
    write.mutate(readingChange(id));
  }
  function toggleSavedAsync(id: string) {
    return write.mutateAsync(readingChange(id));
  }
  function edit(task:Task) {
    write.reset();
    setModal({type:"task",name:task.name,task});
  }
  function saveTask(body:Pick<Task, "name"|"due"|"important">, id?:string) {
    write.mutate({method:id ? "PUT" : "POST",path:id ? "tasks/"+id : "tasks",body}, {
      onSuccess:() => {
        if (!id && modal?.type === "task" && modal.draft) rememberDraft(undefined);
        if (id && active) return setModal(undefined);
        if (section !== "tasks" || !active) selectDate(body.due || "");
        open(active && section==="tasks" ? "tasks" : "all");
      },
    });
  }
  return {
    owner, clock:page.clock, draft, rememberDraft, restoreDraft, taskOptions, setTaskOptions, resetTasks,
    enabled, active, section, selectedDate, selectDate, agendaView, setAgendaView, open, modal, setModal, add, edit, saveTask, write, restore, undoId, imported,
    saved:new Set(saved), savedAt:today.data?.later_saved_at, toggleSaved, toggleSavedAsync, saveLaterMany, tasks, later, services, issues, monitoring,
    readingOrder, sortReading, readUndo, dismissReadUndo:()=>rememberRead(undefined), restoreRead, laterRevision:today.data?.later_revision,
    remaining:tasks.filter(t => !t.done).length, pending:today.isPending, checks,
    error:write.error ?? today.error, retry:today.refetch,
  };
}
export type TodayState = ReturnType<typeof useToday>;
