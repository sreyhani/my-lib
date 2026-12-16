import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // In the dev container "localhost" means IPv6 (::1), but VS Code forwards
    // ports over IPv4, so listen on 127.0.0.1 explicitly.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
});
