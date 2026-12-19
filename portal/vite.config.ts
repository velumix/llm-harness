import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ command, mode }) => ({
  plugins: [react(), tailwindcss()],
  // GitHub Pages serves under /llm-harness/, local Vite dev serves at /
  base: command === "build" || mode === "production" ? "/llm-harness/" : "/",
  server: {
    // Matches the Pixel 7 Pro daemon's built-in CORS allowlist (http://localhost:8080)
    host: true,
    port: 8080,
    strictPort: true,
  },
  preview: {
    host: true,
    port: 8080,
    strictPort: true,
  },
}));
