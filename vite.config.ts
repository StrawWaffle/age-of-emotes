import { defineConfig } from 'vite';

export default defineConfig({
  // Served at strawwaffle.dev/age-of-emotes/; the API lives on its own host in production.
  base: process.env.BASE_PATH ?? '/',
  server: {
    port: 5180,
    proxy: {
      '/api': 'http://localhost:8787',
      '/ws': { target: 'ws://localhost:8787', ws: true },
    },
  },
});
