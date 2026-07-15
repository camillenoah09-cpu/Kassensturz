import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // All API calls go through the dev proxy to the local server.
      "/api": {
        target: "http://127.0.0.1:3178",
        changeOrigin: true,
      },
    },
  },
});
