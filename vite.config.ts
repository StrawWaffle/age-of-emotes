import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import posthog from '@posthog/rollup-plugin';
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

/**
 * Dev only: the versions sorter (/versions.html). Serves the first frames that
 * scripts/versions_catalog.py cut into .cache/versions, and saves the verdicts into
 * content/emote-versions.json.
 */
function versionsTool(): Plugin {
  return {
    name: 'versions-tool',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/versions-img/', (req, res) => {
        const id = /^\/?([0-9a-f]{13})\.png$/.exec(req.url ?? '')?.[1];
        const file = id && new URL(`./.cache/versions/${id}.png`, import.meta.url);
        if (!file || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
        res.setHeader('Content-Type', 'image/png');
        res.end(readFileSync(file));
      });
      server.middlewares.use('/__dev/versions', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
          try {
            const data = JSON.parse(body) as Record<string, { verdict?: string; team?: string; note?: string }>;
            const clean: Record<string, { verdict?: string; team?: string; note?: string }> = {};
            for (const [k, v] of Object.entries(data).sort(([a], [b]) => a.localeCompare(b))) {
              if (!/^[0-9a-f]{13}$/.test(k)) continue;
              const e: { verdict?: string; team?: string; note?: string } = {};
              if (['same', 'own', 'skip'].includes(v.verdict ?? '')) e.verdict = v.verdict;
              if (['yee', 'pepe', 'neither'].includes(v.team ?? '')) e.team = v.team;
              if (typeof v.note === 'string' && v.note.trim()) e.note = v.note.trim().slice(0, 500);
              if (Object.keys(e).length) clean[k] = e;
            }
            writeFileSync(new URL('./content/emote-versions.json', import.meta.url), `${JSON.stringify(clean, null, 1)}\n`);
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

/**
 * The site build's version: 0.1.<build number> from the Forgejo workflow (VITE_BUILD),
 * with the commit. The page shows it in the menu and compares it with version.json,
 * which this writes next to the page, to see when a newer build is out (src/client/update.ts).
 */
const VERSION = process.env.VITE_BUILD ? `0.1.${process.env.VITE_BUILD}` : 'dev';
const COMMIT = (process.env.VITE_RELEASE ?? '').slice(0, 7);
function versionFile(): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ version: VERSION, commit: COMMIT, built: new Date().toISOString() })}\n` });
    },
  };
}

/**
 * Source maps go to PostHog so an error report reads as TypeScript, and are deleted
 * from dist once uploaded so the site doesn't serve them. Needs the personal API key
 * and project id (the Forgejo site workflow has both); without them the build keeps
 * its maps in dist, which is what a local build wants.
 */
const personalApiKey = process.env.POSTHOG_PERSONAL_API_KEY;
const projectId = process.env.POSTHOG_PROJECT_ID;
const uploadSourceMaps = personalApiKey && projectId
  ? [posthog({
    personalApiKey,
    projectId,
    host: process.env.VITE_POSTHOG_HOST || 'https://eu.i.posthog.com',
    sourcemaps: { releaseName: 'age-of-emotes-web', releaseVersion: process.env.VITE_RELEASE, deleteAfterUpload: true },
  })]
  : [];

export default defineConfig({
  // Served at strawwaffle.dev/age-of-emotes/; the API lives on its own host in production.
  base: process.env.BASE_PATH ?? '/',
  plugins: [facingTool(), versionsTool(), versionFile(), ...uploadSourceMaps],
  define: { __VERSION__: JSON.stringify(VERSION), __COMMIT__: JSON.stringify(COMMIT) },
  build: { sourcemap: true },
  server: {
    port: 5180,
    proxy: {
      // API_PORT: when 8787 is taken locally, run the server elsewhere and point the proxy there.
      '/api': `http://localhost:${process.env.API_PORT ?? 8787}`,
      '/ws': { target: `ws://localhost:${process.env.API_PORT ?? 8787}`, ws: true },
    },
  },
});
