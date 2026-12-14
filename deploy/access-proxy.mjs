#!/usr/bin/env node
// Local proxy into the staging town behind Cloudflare Access, for CI and test agents.
//
// Listens on 127.0.0.1 only and forwards every request (and WebSocket upgrade) to the staging
// hostname, adding the Access service token headers. Point the Convex CLI or the town CLI at
// http://127.0.0.1:<port> and they reach staging without knowing about Access.
//
//   CF_ACCESS_CLIENT_ID=... CF_ACCESS_CLIENT_SECRET=... node deploy/access-proxy.mjs
//
// Environment:
//   CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET  the service token (required; never logged)
//   ACCESS_PROXY_TARGET  where to forward (default https://staging.newmans.dev)
//   ACCESS_PROXY_PORT    port on 127.0.0.1 (default 8787; 0 picks a free one)
// Prints one line when ready: "access-proxy listening on http://127.0.0.1:<port> -> <target>".
// No dependencies: plain Node 18+.
import http from 'node:http';
import https from 'node:https';

const target = new URL(process.env.ACCESS_PROXY_TARGET || 'https://staging.newmans.dev');
const port = Number(process.env.ACCESS_PROXY_PORT ?? 8787);
const clientId = process.env.CF_ACCESS_CLIENT_ID;
const clientSecret = process.env.CF_ACCESS_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error('access-proxy: set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET');
  process.exit(1);
}
const transport = target.protocol === 'https:' ? https : http;

// The client's headers, addressed to the target, plus the Access service token.
function forwardHeaders(req) {
  const headers = { ...req.headers, host: target.host };
  delete headers['cf-access-client-id'];
  delete headers['cf-access-client-secret'];
  headers['cf-access-client-id'] = clientId;
  headers['cf-access-client-secret'] = clientSecret;
  return headers;
}

function upstream(req) {
  return transport.request({
    protocol: target.protocol,
    hostname: target.hostname,
    port: target.port || undefined,
    method: req.method,
    path: req.url,
    headers: forwardHeaders(req),
  });
}

// Raw HTTP/1.1 response head, for answering on a socket after an upgrade request.
function head(status, message, rawHeaders) {
  let text = `HTTP/1.1 ${status} ${message}\r\n`;
  for (let i = 0; i < rawHeaders.length; i += 2) text += `${rawHeaders[i]}: ${rawHeaders[i + 1]}\r\n`;
  return text + '\r\n';
}

const server = http.createServer((req, res) => {
  const out = upstream(req);
  out.on('response', (up) => {
    res.writeHead(up.statusCode ?? 502, up.statusMessage, up.rawHeaders);
    up.pipe(res);
  });
  out.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
    res.end(`access-proxy: upstream error (${err.code || err.message})\n`);
  });
  req.pipe(out);
});

// WebSocket (and any other) upgrades: forward the handshake, then splice the two sockets.
server.on('upgrade', (req, socket, firstBytes) => {
  const out = upstream(req);
  out.on('upgrade', (up, upSocket, upFirstBytes) => {
    socket.write(head(up.statusCode, up.statusMessage, up.rawHeaders));
    if (upFirstBytes.length) socket.write(upFirstBytes);
    if (firstBytes.length) upSocket.write(firstBytes);
    upSocket.pipe(socket).pipe(upSocket);
    upSocket.on('error', () => socket.destroy());
    socket.on('error', () => upSocket.destroy());
  });
  // Not upgraded (for example Access refused): pass the status back and close.
  out.on('response', (up) => {
    socket.end(head(up.statusCode, up.statusMessage, ['connection', 'close', 'content-length', '0']));
    up.resume();
  });
  out.on('error', () => socket.destroy());
  out.end();
});

server.listen(port, '127.0.0.1', () => {
  const { port: actual } = server.address();
  console.log(`access-proxy listening on http://127.0.0.1:${actual} -> ${target.origin}`);
});
