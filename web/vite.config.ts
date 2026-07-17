import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// KASSENSTURZ_API_PORT mirrors the server's PORT env var, so a second,
// isolated instance (QA/verification against a throwaway DB) can run
// alongside the normal one instead of fighting over the port.
const apiPort = process.env.KASSENSTURZ_API_PORT ?? "3178";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // All API calls go through the dev proxy to the local server.
      "/api": {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
});
