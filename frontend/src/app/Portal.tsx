import {Loading,FailureScreen} from "./Status";
import {StartupBoundary} from "../features/dock/navigation/Startup"
import { useSearchParams } from "react-router";
import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { portal } from "../shared/core/portal";
import { request, type Session } from "../shared/core/api";
import { catalogOptions } from "../features/widgets/catalog";

const Home = lazy(() => import("./Home"));

export default function Portal({ session }: { session: Session }) {
  const [params] = useSearchParams();
  const app = params.get("app");
  const owner = JSON.stringify([session.username, session.role]);
  const catalog = useQuery(catalogOptions(owner));
  const page = useQuery({
    queryKey: ["portal", owner],
    queryFn: ({ signal }) => request("portal", portal, { signal }),
  });
  if (page.isError || (!page.data && page.isPaused)) return <FailureScreen
    title="홈을 불러오지 못했습니다." paused={page.isPaused} retry={page.refetch}/>;
  const loading = <Loading label="홈을 불러오는 중이에요"/>;
  if (!page.data) return loading;
  const modules = new Set(Object.values(catalog.data ?? {}).map(item => item.module));
  if (app && catalog.isPending) return loading;
  return <StartupBoundary><Suspense fallback={loading}>
    <Home initial={page.data} username={session.username!} owner={owner} modules={modules}/>
  </Suspense></StartupBoundary>;
}
