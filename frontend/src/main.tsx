import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { basePath } from "./shared/lib/navigation.js";
import { initializePwa } from "./shared/lib/pwa.js";
import "./shared/styles/base.css";
import "./shared/styles/controls.css";
import "./shared/styles/brand.css";
import "./shared/styles/components.css";
import "./shared/styles/reorder.css";
import { AppBoundary } from "./app/Status";
import { App } from "./app/App";

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
initializePwa();
createRoot(document.getElementById("app")!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter basename={basePath} useTransitions={false}>
      <AppBoundary><App /></AppBoundary>
    </BrowserRouter>
  </QueryClientProvider>,
);
