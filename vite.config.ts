import { writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * Dev only: the facing tool (/facing.html) saves its picks into src/client/facing.json
 * and its notes into content/facing-notes.json.
 */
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
            const data = JSON.parse(body) as { facing: Record<string, string>; notes: Record<string, string> };
            const name = (k: string) => /^[A-Za-z0-9_]{1,40}$/.test(k);
            const facing = Object.fromEntries(Object.entries(data.facing)
              .filter(([k, v]) => name(k) && ['right', 'left', 'none'].includes(v))
              .sort(([a], [b]) => a.localeCompare(b)));
            const notes = Object.fromEntries(Object.entries(data.notes)
              .filter(([k, v]) => name(k) && typeof v === 'string' && v.trim())
              .map(([k, v]): [string, string] => [k, v.trim().slice(0, 500)])
              .sort(([a], [b]) => a.localeCompare(b)));
            writeFileSync(new URL('./src/client/facing.json', import.meta.url), `${JSON.stringify(facing, null, 2)}\n`);
            writeFileSync(new URL('./content/facing-notes.json', import.meta.url), `${JSON.stringify(notes, null, 2)}\n`);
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
