import { resolve } from "node:path";
import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

const apiPort = process.env.PORT ?? "3001";

export default defineConfig({
  plugins: [preact()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        // The checker's test page is built only for scripts/code-smoke.mts: CODE_DEV=1 npx vite build
        ...(process.env.CODE_DEV ? { codeDev: resolve(__dirname, "src/code/dev.html") } : {}),
      },
    },
  },
  server: {
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
      "^/a/[^/]+/(manifest\\.webmanifest|icon\\.svg)$": {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
});
