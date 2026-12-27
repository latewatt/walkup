import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

const apiPort = process.env.PORT ?? "3001";

export default defineConfig({
  plugins: [preact()],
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
