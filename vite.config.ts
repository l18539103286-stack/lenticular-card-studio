import { defineConfig } from "vite";

// Use relative base so the same build works under any subpath — including
// GitHub Pages (`/lenticular-card-studio/`), Vercel, Netlify, and local
// `vite preview` at `/`. Set VITE_BASE=/your-repo/ to override.
const base = process.env.VITE_BASE ?? "./";

export default defineConfig({
  base,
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
          // Keep heavy exports in their own chunks — only load on demand
          jszip: ["jszip"],
          utif: ["utif2"],
        },
      },
    },
  },
});
