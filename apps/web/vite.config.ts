import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the web app can reach the API same-origin through this proxy:
// set VITE_API_URL= (empty) to use it. Direct calls to http://localhost:4000 also work.
const apiTarget = process.env.VITE_DEV_API_PROXY ?? 'http://127.0.0.1:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: false,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/healthz': { target: apiTarget, changeOrigin: true },
      '/readyz': { target: apiTarget, changeOrigin: true },
      '/socket.io': { target: apiTarget, changeOrigin: true, ws: true },
    },
  },
  preview: { host: '0.0.0.0', port: 3000 },
  build: { sourcemap: true, target: 'es2022' },
});
