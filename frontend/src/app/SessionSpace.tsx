import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setApiAccount } from "../shared/lib/api";
import { Loading } from "./Status";

// Every authenticated mount gets its own queries and queued mutations.
// A resumed connection must never replay another account's pending write.
export function SessionSpace({context,children}:{context?:string|null;children:ReactNode}) {
  const [client] = useState(()=>new QueryClient({
    defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}},
  }));
  const [ready,show] = useState(false);
  useLayoutEffect(()=>{
    setApiAccount(context);
    show(true);
  },[context]);
  useEffect(()=>()=>client.clear(),[client]);
  return ready ? <QueryClientProvider client={client}>{children}</QueryClientProvider> : <Loading/>;
}
