import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Only the loopback host/port values are read here; secrets in .env never reach the bundle
// because none of them use the VITE_ prefix.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../..', '');
  const apiTarget = `http://${env.API_HOST || '127.0.0.1'}:${env.API_PORT || '3001'}`;
  return {
    plugins: [react()],
    envDir: '../..',
    server: {
      host: env.WEB_HOST || '127.0.0.1',
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
      proxy: {
        '/api': { target: apiTarget },
        '/socket.io': { target: apiTarget, ws: true },
      },
    },
    // `vite preview` (used by start.ps1) serves the built dashboard with the same proxy.
    preview: {
      host: env.WEB_HOST || '127.0.0.1',
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
      proxy: {
        '/api': { target: apiTarget },
        '/socket.io': { target: apiTarget, ws: true },
      },
    },
  };
});
