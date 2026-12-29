// load.mjs <url> <players> <seconds> <out.json> [rate multiplier] : the same calls at the same moments, whatever answers them
import { writeFileSync } from 'fs';
import http from 'http';
const [, , url, n, secs, out, rate = '1'] = process.argv;
const N = +n, S = +secs, R = +rate;
let seed = 11; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const agent = new http.Agent({ keepAlive: true, maxSockets: 1000 });
const got = []; let inFlight = 0;
function post(kind, path, args) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ path, args, format: 'json' }), start = performance.now(); inFlight++;
    const done = (ok, value, why) => { inFlight--; got.push({ kind, ms: performance.now() - start, ok, why, bytes: value?.length }); resolve(ok ? JSON.parse(value).value : null); };
    const req = http.request(url + '/api/' + kind.api, { method: 'POST', agent, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
      const parts = []; res.on('data', (d) => parts.push(d)).on('end', () => { const text = Buffer.concat(parts).toString(); let j; try { j = JSON.parse(text); } catch {} 
        done(j?.status === 'success', text, j?.status === 'success' ? undefined : (j?.errorMessage ?? `${res.statusCode} ${text}`).slice(0, 160) + (j?.errorData ? ` ${JSON.stringify(j.errorData)}`.slice(0, 160) : '')); });
    });
    req.on('error', (e) => done(false, '', e.message)); req.setTimeout(20000, () => req.destroy(new Error('20 s'))); req.end(body);
  });
}
const K = { look: { api: 'query', name: 'look' }, listen: { api: 'mutation', name: 'listen' }, move: { api: 'mutation', name: 'move' } };
const near = [[16, 28], [17, 26], [19, 27], [20, 28], [15, 23], [18, 29], [14, 28], [12, 30], [17, 31], [18, 25], [22, 27]];
const contract = '0.4.32', begin = performance.now(), jobs = []; let pushes = 0, live = 0;
const at = (ms, f) => jobs.push(new Promise((r) => setTimeout(() => Promise.resolve(f()).then(r), Math.max(0, begin + ms - performance.now()))));
const sockets = [];
for (let i = 0; i < N; i++) {
  const token = `load-${i}`, listener = `w-${i}`; let after, world, n = 0;
  const ws = new WebSocket(url.replace('http', 'ws') + '/api/1.51.1/sync'); sockets.push(ws);
  ws.onopen = () => { ws.send(JSON.stringify({ type: 'Connect', sessionId: crypto.randomUUID(), connectionCount: 0, lastCloseReason: 'InitialConnect', clientTs: Date.now() })); ws.send(JSON.stringify({ type: 'ModifyQuerySet', baseVersion: 0, newVersion: 1, modifications: [{ type: 'Add', queryId: 0, udfPath: 'news:latest', args: [{ token }] }] })); };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'Transition' && m.modifications?.length) { if (pushes++ < N) live++; } };
  let req = 0; const keep = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'Mutation', requestId: req++, udfPath: 'news:keep', args: [{ token, listener }] })), 2000); ws.stop = () => { clearInterval(keep); ws.close(); };
  for (let t = rnd() * 10000 / R; t < S * 1000; t += 10000 / R) at(t, () => post(K.look, 'town:look', { token, contract }));
  for (let t = rnd() * 7500 / R; t < S * 1000; t += 7500 / R) at(t, async () => { const r = await post(K.listen, 'town:listen', { token, contract, listener, follow: true, observe: true, pausable: true, ...(n++ ? { renew: true } : { replace: true }), ...(after !== undefined ? { after, afterWorld: world } : {}) }); if (r?.upTo !== undefined && r.events?.length) { after = r.upTo; world = r.worldId; } });
  for (let t = rnd() * 10000 / R; t < S * 1000; t += 10000 / R) { const [x, y] = near[Math.floor(rnd() * near.length)], dx = Math.floor(rnd() * 5) - 2, dy = Math.floor(rnd() * 5) - 2; at(t, () => post(K.move, 'town:move', { token, contract, x: x + dx, y: y + dy })); }
}
await Promise.all(jobs);
sockets.forEach((w) => w.stop());
const q = (a, p) => a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1) : null;
const res = { players: N, seconds: S, pushes };
for (const k of ['look', 'listen', 'move']) { const a = got.filter((g) => g.kind.name === k), ms = a.map((g) => g.ms).sort((x, y) => x - y); res[k] = { n: a.length, p50: q(ms, .5), p95: q(ms, .95), max: q(ms, 1), late: a.filter((g) => !g.ok || g.ms > 1000).length, failed: a.filter((g) => !g.ok).length, kb: +(a.reduce((s, g) => s + (g.bytes ?? 0), 0) / a.length / 1024).toFixed(1) }; }
const w = (s) => s.includes('timed out') ? 'timed out at 1 s' : s.includes('Optimistic') ? 'conflict' : s.replace(/Request ID: \w+/, '');
res.why = Object.entries(got.filter((g) => !g.ok).reduce((c, g) => (c[w(g.why)] = (c[w(g.why)] ?? 0) + 1, c), {}));
writeFileSync(out, JSON.stringify(res)); console.log(JSON.stringify(res)); process.exit(0);
