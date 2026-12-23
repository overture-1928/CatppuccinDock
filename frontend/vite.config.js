import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// code-server strips /proxy/<port>/ on the way in. Vite still needs the
// public base for module URLs, CSS, lazy imports and live updates.
const isProxyBase = base => /^\/proxy\/\d+\/$/.test(base);
const codeServerProxy = {
  name: "dock-code-server",
  config({ base }, { command }) {
    if (command !== "serve" || !isProxyBase(base)) return;
    // code-server can exhaust the shared inotify instance limit.
    return { server: { watch: { usePolling: true, interval: 500 } } };
  },
  configureServer({ config, middlewares, httpServer }) {
    const { base } = config;
    if (!isProxyBase(base)) return;
    function restoreBase(req) {
      if (!req.url.startsWith(base)) req.url = base + req.url.slice(1);
    }
    middlewares.use((req, _res, next) => {
      restoreBase(req);
      if (req.url.startsWith(base + "api/")) req.url = req.url.slice(base.length - 1);
      next();
    });
    httpServer?.prependListener("upgrade", restoreBase);
  },
};

export default defineConfig({
  plugins: [react(), codeServerProxy],
  base: "./",
  build: {
    rolldownOptions: {
      output: { strictExecutionOrder: true, codeSplitting: { groups: [
        { name: "react-runtime", test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, includeDependenciesRecursively: false },
        { name: "grid-layout", test: /[\\/]node_modules[\\/](react-grid-layout|react-draggable|react-resizable|fast-equals|clsx)[\\/]/, includeDependenciesRecursively: false },
        // Keep settings modules out of the eager portal graph so lazy routes stay independent.
      ] } },
    },
    // Preserve the Vite 7 browser targets when upgrading the bundler.
    target: ["chrome107", "edge107", "firefox104", "safari16"],
  },
  server: {
    host: "0.0.0.0",
    allowedHosts: ["code.klore.net"],
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.VITE_API_TARGET || "http://127.0.0.1:8001",
        changeOrigin: true,
      },
    },
  },
});
