/** Two dev players sign in, queue, play a few seconds, one surrenders. Needs the server with DEV_LOGIN=1. */
import WebSocket from 'ws';
const API = process.env.API ?? 'http://localhost:8787';
async function login(name: string) {
  const r = await fetch(`${API}/api/auth/dev?name=${name}&return=${encodeURIComponent(process.env.SITE ?? 'http://localhost:4180')}`, { redirect: 'manual' });
  return r.headers.get('set-cookie')!.split(';')[0]!;
}
const [a, b] = await Promise.all([login('alice_test'), login('bob_test')]);
const me = await (await fetch(`${API}/api/me`, { headers: { cookie: a } })).json();
console.log('me:', JSON.stringify(me));
function client(cookie: string, label: string) {
  const ws = new WebSocket(`${API.replace('http', 'ws')}/ws`, { headers: { cookie } });
  const seen: Record<string, number> = {};
  let last: any = null;
  ws.on('message', (raw) => { const m = JSON.parse(String(raw)); seen[m.t] = (seen[m.t] ?? 0) + 1; if (m.t === 'state') last = m.state; if (m.t === 'start' || m.t === 'end' || m.t === 'error') console.log(label, JSON.stringify(m)); });
  return { ws, seen, get last() { return last; }, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}
const A = client(a, 'A'), B = client(b, 'B');
await new Promise((r) => setTimeout(r, 500));
A.send({ t: 'queue' }); B.send({ t: 'queue' });
await new Promise((r) => setTimeout(r, 500));
A.send({ t: 'cmd', cmd: { t: 'train', unit: 0 } });
A.send({ t: 'cmd', cmd: { t: 'train', unit: 9 } });
B.send({ t: 'cmd', cmd: { t: 'train', unit: 1 } });
await new Promise((r) => setTimeout(r, 3000));
console.log('ticks', A.last.tick, 'units', A.last.units.length, 'gold', A.last.players.map((p: any) => p.gold), 'msgs', JSON.stringify(A.seen));
A.send({ t: 'surrender' });
await new Promise((r) => setTimeout(r, 500));
console.log(JSON.stringify(await (await fetch(`${API}/api/health`)).json()));
A.ws.close(); B.ws.close();
