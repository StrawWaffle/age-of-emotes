// Feedback in, admin pages behind the key, the balance report, runs a patch ended.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { describe, expect, test, vi } from 'vitest';

const KEY = 'test-key';
const { createHash } = await import('node:crypto');
vi.stubEnv('ADMIN_KEY_SHA256', createHash('sha256').update(KEY).digest('hex'));
vi.mock('./dgg-profile', async (orig) => ({ ...(await orig<typeof import('./dgg-profile')>()), cachedDggProfile: async () => null }));

const { createSession, SESSION_COOKIE } = await import('./auth');
const { openDb } = await import('./db');
const { adminRoutes } = await import('./admin');
const { feedbackRoutes } = await import('./feedback');
const { vodRoutes } = await import('./vod');
const { vodReport } = await import('./vod-report');
const { VOD_RULES } = await import('../src/sim/vod');

function setup() {
  const db = openDb(mkdtempSync(join(tmpdir(), 'aoe-admin-')));
  const app = new Hono().route('/api/feedback', feedbackRoutes(db)).route('/api/admin', adminRoutes(db)).route('/api/vod', vodRoutes(db));
  return { db, app };
}
const context = { release: 'test', rules: 1, screen: 'vod', round: 3, online: true, phone: false };
const post = (app: Hono, body: unknown, headers: Record<string, string> = {}) =>
  app.request('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4', ...headers }, body: JSON.stringify(body) });

const SF = { 'sec-fetch-site': 'same-origin' };

describe('feedback and admin', () => {
  test('feedback is kept, with the account when signed in, and limited per hour', async () => {
    const { db, app } = setup();
    const cookie = `${SESSION_COOKIE}=${createSession(db, 'dev:alice', 'alice')}`;
    expect((await post(app, { kind: 'emote', text: 'Add PepoDance as a healer', context }, { cookie })).status).toBe(200);
    expect((await post(app, { kind: 'bug', text: 'x', context })).status).toBe(400);
    for (let i = 0; i < 7; i++) expect((await post(app, { kind: 'bug', text: `broken ${i}`, context })).status).toBe(200);
    expect((await post(app, { kind: 'bug', text: 'one more', context })).status).toBe(429);
    const rows = db.prepare('SELECT user_id, kind FROM feedback ORDER BY id').all() as { user_id: string | null; kind: string }[];
    expect(rows[0]).toEqual({ user_id: 'dev:alice', kind: 'emote' });
    expect(rows[1]!.user_id).toBeNull();
  });

  test('admin pages need the key; with it, feedback shows escaped and can be deleted', async () => {
    const { app } = setup();
    await post(app, { kind: 'bug', text: '<script>alert(1)</script> broke', context });
    expect((await app.request('/api/admin')).status).toBe(401);
    const bad = await app.request('/api/admin/login', { method: 'POST', headers: SF, body: new URLSearchParams({ key: 'nope' }) });
    expect(bad.status).toBe(401);
    const ok = await app.request('/api/admin/login', { method: 'POST', headers: SF, body: new URLSearchParams({ key: KEY }) });
    expect(ok.status).toBe(302);
    const cookie = ok.headers.get('set-cookie')!.split(';')[0]!;
    // The cookie is a session token, not the key.
    expect(cookie).not.toContain(KEY);
    expect((await app.request('/api/admin', { headers: { cookie } })).headers.get('x-frame-options')).toBe('DENY');
    const page = await (await app.request('/api/admin', { headers: { cookie } })).text();
    expect(page).toContain('&#60;script&#62;');
    expect(page).not.toContain('<script>alert');
    const id = /feedback\/(\d+)\/delete/.exec(page)![1];
    await app.request(`/api/admin/feedback/${id}/delete`, { method: 'POST', headers: { cookie, ...SF } });
    expect(await (await app.request('/api/admin', { headers: { cookie } })).text()).toContain('Nothing yet');
    expect((await app.request('/api/admin/balance', { headers: { cookie } })).status).toBe(200);
  });

  test('the report counts each emote once per line, and a patch retires old runs', async () => {
    const { db, app } = setup();
    const cookie = `${SESSION_COOKIE}=${createSession(db, 'dev:bob', 'bob')}`;
    const start = (await (await app.request('/api/vod/runs', { method: 'POST', headers: { cookie } })).json()) as { id: string; run: { gold: number; shop: unknown[] } };
    const actions = [0, 1, 2].map((slot) => ({ t: 'buy', offer: 0, slot }));
    expect((await app.request(`/api/vod/runs/${start.id}/turn`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ round: 1, actions }) })).status).toBe(200);
    const r = vodReport(db);
    expect(r.battles.battles).toBe(1);
    expect(r.runs).toMatchObject({ started: 1, players: 1 });
    expect(r.emotes.reduce((n, row) => n + row.all.battles, 0)).toBeLessThanOrEqual(3);
    db.prepare('UPDATE vod_runs SET rules = ?').run(VOD_RULES - 1);
    const cur = (await (await app.request('/api/vod/current', { headers: { cookie } })).json()) as { retired?: { round: number } };
    expect(cur.retired?.round).toBe(2);
  });
  test('the admin can find a player, suspend them (no new runs, off the boards) and lift it', async () => {
    const { db, app } = setup();
    const player = `${SESSION_COOKIE}=${createSession(db, 'dev:carl', 'carl')}`;
    const ok = await app.request('/api/admin/login', { method: 'POST', headers: SF, body: new URLSearchParams({ key: KEY }) });
    const cookie = ok.headers.get('set-cookie')!.split(';')[0]!;
    expect(await (await app.request('/api/admin/players?q=car', { headers: { cookie } })).text()).toContain('/api/admin/players/dev%3Acarl');
    const s = await app.request('/api/admin/players/dev%3Acarl/suspend', { method: 'POST', headers: { cookie, ...SF }, body: new URLSearchParams({ days: '7', reason: 'alts' }) });
    expect(s.status).toBe(302);
    expect(await (await app.request('/api/admin/players/dev%3Acarl', { headers: { cookie } })).text()).toContain('Suspended until');
    const run = await app.request('/api/vod/runs', { method: 'POST', headers: { cookie: player } });
    expect(run.status).toBe(403);
    expect(((await run.json()) as { error: string }).error).toContain('alts');
    // Looking still works.
    expect((await app.request('/api/vod/card', { headers: { cookie: player } })).status).toBe(200);
    // Nobody else can open it without the key.
    expect((await app.request('/api/admin/players/dev%3Acarl/lift', { method: 'POST', headers: SF })).status).toBe(401);
    // Nor can another site (or a sibling page on the shared origin) post with the admin's cookie.
    expect((await app.request('/api/admin/players/dev%3Acarl/lift', { method: 'POST', headers: { cookie, 'sec-fetch-site': 'same-site' } })).status).toBe(403);
    expect((await app.request('/api/admin/players/dev%3Acarl/lift', { method: 'POST', headers: { cookie, origin: 'https://strawwaffle.dev', host: 'localhost' } })).status).toBe(403);
    await app.request('/api/admin/players/dev%3Acarl/lift', { method: 'POST', headers: { cookie, ...SF } });
    expect((await app.request('/api/vod/runs', { method: 'POST', headers: { cookie: player } })).status).toBe(200);
    expect((await app.request('/api/admin/tournaments', { headers: { cookie } })).status).toBe(200);
  });
});
