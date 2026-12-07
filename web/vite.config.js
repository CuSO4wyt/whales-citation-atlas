import { defineConfig } from "vite";
import { resolve } from "node:path";
export default defineConfig({
  server: { proxy: { "/api": "http://127.0.0.1:8765" } },
  build: {
    rollupOptions: {
      input: {
        workspace: resolve("index.html"),
        preview: resolve("preview.html"),
      },
    },
  },
});
