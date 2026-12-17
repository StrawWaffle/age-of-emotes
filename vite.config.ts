import { writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Dev only: the facing tool (/facing.html) saves its picks into src/client/facing.json. */
function facingTool(): Plugin {
  return {
    name: 'facing-tool',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/facing', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
          try {
            const data = JSON.parse(body) as Record<string, string>;
            const clean = Object.fromEntries(Object.entries(data)
              .filter(([k, v]) => /^[A-Za-z0-9_]{1,40}$/.test(k) && ['right', 'left', 'none'].includes(v))
              .sort(([a], [b]) => a.localeCompare(b)));
            writeFileSync(new URL('./src/client/facing.json', import.meta.url), `${JSON.stringify(clean, null, 2)}\n`);
            res.end('ok');
          } catch {
            res.statusCode = 400;
            res.end('bad json');
          }
        });
      });
    },
  };
}

export default defineConfig({
  // Served at strawwaffle.dev/age-of-emotes/; the API lives on its own host in production.
  base: process.env.BASE_PATH ?? '/',
  plugins: [facingTool()],
  server: {
    port: 5180,
    proxy: {
      '/api': 'http://localhost:8787',
      '/ws': { target: 'ws://localhost:8787', ws: true },
    },
  },
});
