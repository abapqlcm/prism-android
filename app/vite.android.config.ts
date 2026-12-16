import { defineConfig } from "vite";

// Minimal Android frontend build: a static placeholder page (no React app
// bundle yet). The desktop UI keeps its own config (vite.config.ts) and is not
// built for Android until the mobile shell work starts (ANDROID_PORT.md B6).
export default defineConfig({
  plugins: [],
  clearScreen: false,
  build: {
    target: "es2022",
    outDir: "dist-android",
    emptyOutDir: true,
  },
});
