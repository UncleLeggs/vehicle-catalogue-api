import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, Vite serves the UI on :5173 and proxies the API calls through to the
// backend on :8080, so the browser talks to one origin and CSP/CORS stay simple.
// In production the same bundle is served by the backend itself (@fastify/static),
// so all these paths are already same-origin and no proxy is involved.
const API = process.env.VITE_API_ORIGIN ?? 'http://localhost:8080';
const proxy = Object.fromEntries(
  ['/v1', '/docs', '/openapi.json', '/metrics', '/health', '/ready'].map((p) => [
    p,
    { target: API, changeOrigin: true },
  ]),
);

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  build: { outDir: 'dist', sourcemap: false },
});
