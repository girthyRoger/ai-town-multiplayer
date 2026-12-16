#!/usr/bin/env node
// A local stand-in for Cloudflare Access, for trying player sign-in (bead town-3e9) on this machine.
// For local runs only: it listens on 127.0.0.1, asks for an email without sending a PIN, and signs
// Access-style tokens with a key it makes at start. The backend accepts its keys only because
// ACCESS_TEAM_DOMAIN points at a loopback address (convex/util/accessJwt.ts refuses plain http
// anywhere else), so a deployment can never trust it.
//
// It does what the tunnel and Access do on staging:
//   /login, /host      behind "Access": asks for an email once (a cookie), then passes the request to
//                      the backend's site port with a signed Cf-Access-Jwt-Assertion header
//   /auth/*            passed through without a login (the CLI's paths)
//   /cdn-cgi/access/certs   the public key, where the backend looks for it
//
// Usage: node tools/fake-access/fake-access.mjs --site http://127.0.0.1:3211 [--port 3212] [--aud local-town]
// Then, on the backend (npx convex env set):
//   ACCESS_TEAM_DOMAIN=http://127.0.0.1:<port>  ACCESS_AUD=<aud>  TOWN_SITE_URL=http://127.0.0.1:<port>
//   HOST_EMAILS=<your test host email>
import http from 'node:http';
import crypto from 'node:crypto';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const site = arg('site', 'http://127.0.0.1:3211').replace(/\/+$/, '');
const port = Number(arg('port', '3212'));
const aud = arg('aud', 'local-town');
const origin = `http://127.0.0.1:${port}`;

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const kid = crypto.randomBytes(8).toString('hex');
const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };

const b64url = (b) => Buffer.from(b).toString('base64url');
function sign(email) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const body = b64url(JSON.stringify({ aud: [aud], email, iss: origin, iat: now, nbf: now, exp: now + 3600, type: 'app', sub: email }));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey);
  return `${head}.${body}.${b64url(sig)}`;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cookieEmail = (req) => /(?:^|;\s*)fake_access_email=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];

function loginPage(res, back) {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><meta charset="utf-8"><title>Local Access stand-in</title>
<body style="font:16px system-ui;max-width:32rem;margin:3rem auto">
<h1>Local stand-in for Cloudflare Access</h1>
<p>On a real town, Cloudflare emails a one-time PIN here. Locally, just say who you are.</p>
<form method="post" action="/cdn-cgi/access/login"><input type="hidden" name="back" value="${esc(back)}">
<input type="email" name="email" required placeholder="you@example.com" autofocus> <button>Sign in</button></form>`);
}

async function pass(req, res, headers) {
  let body = Buffer.alloc(0);
  for await (const c of req) body = Buffer.concat([body, c]);
  const upstream = await fetch(`${site}${req.url}`, {
    method: req.method,
    headers: {
      'content-type': req.headers['content-type'] ?? 'application/octet-stream',
      ...(req.headers.origin ? { origin: req.headers.origin } : {}),
      ...headers,
    },
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    redirect: 'manual',
  });
  const out = {};
  upstream.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(k)) out[k] = v; });
  res.writeHead(upstream.status, out);
  res.end(Buffer.from(await upstream.arrayBuffer()));
}

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, origin);
      if (url.pathname === '/cdn-cgi/access/certs') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ keys: [jwk] }));
      }
      if (url.pathname === '/cdn-cgi/access/login' && req.method === 'POST') {
        let raw = '';
        for await (const c of req) raw += c;
        const form = new URLSearchParams(raw);
        const email = (form.get('email') ?? '').trim().toLowerCase();
        const back = form.get('back')?.startsWith('/') ? form.get('back') : '/login';
        res.writeHead(303, { location: back, 'set-cookie': `fake_access_email=${encodeURIComponent(email)}; Path=/; HttpOnly; SameSite=Lax` });
        return res.end();
      }
      if (url.pathname === '/cdn-cgi/access/logout') {
        res.writeHead(303, { location: '/login', 'set-cookie': 'fake_access_email=; Path=/; Max-Age=0' });
        return res.end();
      }
      if (url.pathname.startsWith('/auth/')) return await pass(req, res, {});
      if (url.pathname === '/login' || url.pathname === '/host') {
        const email = cookieEmail(req) && decodeURIComponent(cookieEmail(req));
        if (!email) return loginPage(res, url.pathname);
        return await pass(req, res, { 'cf-access-jwt-assertion': sign(email) });
      }
      res.writeHead(404).end();
    } catch (e) {
      res.writeHead(502, { 'content-type': 'text/plain' }).end(`fake-access: ${e.message}`);
    }
  })
  .listen(port, '127.0.0.1', () => {
    console.log(`Local Access stand-in on ${origin} (site ${site}, aud ${aud}). Sign out: ${origin}/cdn-cgi/access/logout`);
  });
