import { FailureScreen, Loading, RecoveryScreen } from "./Status";
import {SessionLocale} from "../features/dock/navigation/Locale"
import { lazy, Suspense, useEffect, useState } from "react";
import { Route, Routes, useLocation } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { request, sessionSchema, type Session } from "../shared/core/api";
import { appUrl } from "../shared/lib/navigation.js";
import { api } from "../shared/lib/api";
import { clearDrafts } from "../shared/lib/draftStorage";
import {wallShare,leaveWall} from "../features/dock/navigation/wall"
import { DraftProvider } from "../features/apps/records/drafts";
import { Login } from "./Login";
import { onOtherLogout } from "../shared/lib/accountRequests";
import { SessionSpace } from "./SessionSpace";

const Guest=lazy(()=>import("../features/workspace/personal/Stay").then(m=>({default:m.Guest})));
const Track=lazy(()=>import("../features/workspace/teams/Tickets").then(m=>({default:m.Track})))
const Intake=lazy(()=>import("../features/workspace/teams/Intake").then(m=>({default:m.PublicForm})));
const PublicPage=lazy(()=>import("../features/dock/center/Sharing").then(m=>({default:m.Shared})));
const Admin = lazy(() => import("../features/settings/Admin"));
const Portal = lazy(() => import("./Portal"));

function RedirectHome() {
  useEffect(() => { window.location.replace(appUrl()); }, []);
  return <Loading />;
}

export function App() {
  const client = useQueryClient();
  const [identity,remember] = useState("");
  const [signedOut,markLogout] = useState(false);
  const pinned=wallShare();
  const guest=new URLSearchParams(location.hash.slice(1)).get("guest");
  const ticket=new URLSearchParams(useLocation().hash.slice(1)).get("ticket");
  const form=new URLSearchParams(location.hash.slice(1)).get("form");
  const share=pinned||new URLSearchParams(location.hash.slice(1)).get("share");
  const shared=useQuery({queryKey:["public",share],enabled:!!share,retry:false,queryFn:()=>api("hub/public",{headers:{"X-Dock-Share":share}}),refetchInterval:60000});
  const { data: session, refetch, isError, isPaused } = useQuery({
    queryKey: ["session"],enabled:!share&&!form&&!guest&&!ticket,
    queryFn: ({ signal }) => request("auth/status", sessionSchema, { signal }),
    refetchInterval: query => query.state.data?.authenticated ? 60_000 : false,
    refetchOnWindowFocus: true,
  });
  const current = session?.authenticated ? JSON.stringify([session.username,session.role,session.account_context]) : "";
  const changed = !!(identity && current && identity !== current);
  useEffect(()=>{
    if (!identity && current) remember(current);
    if (changed) clearDrafts();
  },[current,identity,changed]);
  useEffect(() => {
    if (!session?.authenticated || share || form || guest || ticket) return;
    function expired() {
      void client.cancelQueries({queryKey:["session"]});
      client.setQueryData<Session>(["session"], old => old && ({
        ...old, account_context:null, authenticated: false, username: null, role: null, setup_required: false, mfa_required: false,
      }));
      void refetch();
    }
    function resume(event: PageTransitionEvent) {
      if (event.persisted) void refetch();
    }
    const unsubscribe = onOtherLogout(()=>{
      markLogout(true);
      expired();
    });
    window.addEventListener("dock:session-expired", expired);
    window.addEventListener("pageshow", resume);
    return () => {
      unsubscribe();
      window.removeEventListener("dock:session-expired", expired);
      window.removeEventListener("pageshow", resume);
    };
  }, [client, refetch,session?.authenticated,share,form,guest,ticket]);
  useEffect(() => {
    client.removeQueries({ predicate: query => query.queryKey[0] !== "session" && !query.isActive() });
  }, [client, session?.username, session?.role]);
  useEffect(() => {
    if (session && !session.authenticated) clearDrafts();
  }, [session]);
  if(ticket&&!share)return <Suspense fallback={<Loading/>}><Track key={ticket} token={ticket}/></Suspense>;
  if(guest&&!share)return <Suspense fallback={<Loading/>}><Guest key={guest} token={guest}/></Suspense>;
  if(form&&!share)return <Suspense fallback={<Loading/>}><Intake key={form} token={form}/></Suspense>;
  if(share){
    const revoked=pinned && shared.data && !shared.data.wall;
    if(revoked || shared.isError || (!shared.data && shared.isPaused))return <FailureScreen
      title="공유 화면을 불러오지 못했습니다." expired="만료된 방문자 화면입니다."
      error={revoked?{status:410}:shared.error} paused={shared.isPaused} retry={shared.refetch}
      leave={pinned?leaveWall:undefined}/>;
    return shared.data?<Suspense fallback={<Loading/>}><PublicPage key={share} data={shared.data}/></Suspense>:<Loading/>;
  }
  if (!session && (isError || isPaused)) return <FailureScreen title="서버에 연결하지 못했어요." paused={isPaused} retry={refetch}/>;
  if (!session) return <Loading />;
  if (!session.authenticated) return <Login session={session} reason={signedOut ? "다른 탭에서 로그아웃했습니다." : identity ? "세션이 만료되었습니다. 다시 로그인하세요." : ""}
    refresh={()=>{if (identity) window.location.reload(); else void refetch();}}/>;
  if (changed) return <RecoveryScreen changed/>;
  return <SessionSpace key={current} context={session.account_context}><SessionLocale key={session.username} account={session.username}><DraftProvider owner={session.username}><Suspense fallback={<Loading />}>
    <Routes>
      <Route path="/login/*" element={<RedirectHome />} />
      <Route path="/admin/*" element={<Admin key={JSON.stringify([session.username, session.role])} session={session} />} />
      <Route path="*" element={<Portal key={JSON.stringify([session.username, session.role])} session={session}/>} />
    </Routes>
  </Suspense></DraftProvider></SessionLocale></SessionSpace>;
}
