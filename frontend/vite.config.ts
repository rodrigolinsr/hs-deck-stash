import { createReadStream } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Supervisor exports DISABLE_HOT_RELOAD=true when the platform sets ENABLE_RELOAD=false.
const hotReloadDisabled = process.env.DISABLE_HOT_RELOAD === "true";
// On a developer machine Vite talks to FastAPI on localhost; Docker Compose
// injects the backend service hostname instead.
const apiProxyTarget = process.env.VITE_API_PROXY_TARGET ?? "http://localhost:8001";

// Pod inotify quota is node-shared and routinely exhausted; native fs.watch EMFILEs at
// boot. Polling is the load-bearing default (set before Vite evaluates the config).
if (!hotReloadDisabled) {
  process.env.CHOKIDAR_USEPOLLING = "true";
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "local-card-art",
      configureServer(server) {
        // Keep the mount outside Vite's public directory and polling watcher.
        server.middlewares.use("/card-art", (req, res) => {
          const file = req.url?.split("?")[0];
          if (!file || !/^\/(tiles|render)\/[A-Za-z0-9_-]+\.png$/.test(file)) {
            res.writeHead(404).end();
            return;
          }
          const image = createReadStream(`/srv/card-art${file}`);
          image.on("error", () => {
            if (res.headersSent) res.destroy();
            else res.writeHead(404, { "Cache-Control": "no-store" }).end();
          });
          image.on("open", () => {
            res.writeHead(200, { "Content-Type": "image/png" });
            image.pipe(res);
          });
        });
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // Every shipped dep, pre-bundled up front. Vite discovers deps lazily, so the first
  // import outside the initial graph would trigger a re-optimize + reload mid-session.
  optimizeDeps: {
    include: [
      "@base-ui/react/button",
      "@base-ui/react/checkbox",
      "@base-ui/react/dialog",
      "@base-ui/react/input",
      "@base-ui/react/menu",
      "@base-ui/react/merge-props",
      "@base-ui/react/popover",
      "@base-ui/react/select",
      "@base-ui/react/tabs",
      "@base-ui/react/use-render",
      "@tanstack/react-query",
      "class-variance-authority",
      "clsx",
      "date-fns",
      "lucide-react",
      "motion/react",
      "next-themes",
      "react",
      "react-day-picker",
      "react-dom/client",
      "react-is",
      "react-router-dom",
      "recharts",
      "sonner",
      "tailwind-merge",
    ],
  },
  server: {
    host: true,
    port: 3000,
    allowedHosts: true,
    // No hmr.clientPort override: Vite infers the WS target from window.location, which
    // is correct on both localhost:3000 (smoke) and the https/:443 preview proxy.
    hmr: !hotReloadDisabled,
    watch: hotReloadDisabled ? null : { usePolling: true, interval: 300 },
    // The /api proxy convention: frontend code calls relative /api/*, never an
    // absolute backend URL. Target is the FastAPI dev server (supervisor: backend).
    proxy: {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
});
