import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    clearMocks: true
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8000",
      "/health": "http://localhost:8000",
      "/naver": "http://localhost:8000",
      "/posts": "http://localhost:8000",
      "/auth": "http://localhost:8000",
      "/profile": "http://localhost:8000",
      "/jobs": "http://localhost:8000"
    }
  }
});
