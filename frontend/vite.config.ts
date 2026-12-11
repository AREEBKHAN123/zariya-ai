import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// `npm run dev` proxies the API to the Python dev server (scripts/dev_server.py on :8787).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { global: "globalThis" }, // amazon-cognito-identity-js expects a Node-style global
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8787", "/local-upload": "http://127.0.0.1:8787" },
  },
  build: { outDir: "dist", sourcemap: false, chunkSizeWarningLimit: 900 },
});
