import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173 },
  // dist/.vite/manifest.json: scripts/postbuild.mjs reads it to preload the app's code, then deletes it.
  build: { manifest: true },
});
