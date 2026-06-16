import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // relative paths so it works on GitHub Pages under any path
  server: {
    host: true,
    port: 5173,
    open: false,
  },
  build: {
    target: "es2022",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          // Keep ZIP export in its own chunk — only loads when user clicks export
          jszip: ["jszip"],
        },
      },
    },
  },
});
